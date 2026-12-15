import { NextResponse } from "next/server";
import bcrypt from "@/lib/auth/password";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { studentCreateSchema } from "@/lib/validations/user";
import { issueProvisionalPassword } from "@/lib/auth/provisional-password";
import { isZodError } from "@/lib/is-zod-error";
import { z } from "zod";
import { logger } from "@/lib/utils/logger";
import { sanitizePlainText } from "@/lib/sanitize";
import { createApiHandler, translateError } from "@/lib/api/api-helpers";
import { buildCursorPage, getCursorParams, keysetOrderBy, keysetWhere } from "@/lib/api/pagination";
import { Permission } from "@/lib/rbac/permissions";
import { checkStudentQuota } from "@/lib/saas/quotas";

import { API_ERRORS } from "@/lib/constants/api-messages";
import { canAccessSchool, getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { resolveSchoolScope } from "@/lib/api/school-scope";
import { taughtClassIds } from "@/lib/teachers/taught-classes";

/** GET /api/students — contrat décrit par docs/openapi.json (npm run docs:openapi). */
/** Plafond de sécurité d'un effectif de classe (?classId=) : aucune classe réelle ne l'atteint. */
const CLASS_ROSTER_MAX = 1000;
const STUDENTS_AUDIT = { action: "SCHOOL_SCOPE_ACCESS", entity: "STUDENTS" };

export const GET = createApiHandler(
  async (request, { session }) => {
    const { searchParams } = new URL(request.url);
    const classId = searchParams.get("classId");
    let academicYearId = searchParams.get("academicYearId");
    const search = searchParams.get("search");
    const status = searchParams.get("status");

    // N19 : l'effectif d'une classe est borné par nature et ne doit jamais être
    // tronqué (appel, saisie de notes, bulletins, promotion) : plafond de sécurité
    // CLASS_ROSTER_MAX avec ?classId=, 100 pour les listes de l'établissement.
    const rosterScope = Boolean(classId) || session.user.role === "TEACHER";
    const listLimits = { defaultLimit: 20, maxLimit: rosterScope ? CLASS_ROSTER_MAX : 100 };
    // Lot 3 : curseur (keyset), total sur la première page seulement.
    // L'ancien mode ?page= a été retiré au Lot 8.
    const cursorPage = getCursorParams(searchParams, listLimits);
    const emptyList = () =>
      NextResponse.json({
        data: [],
        pagination: { limit: cursorPage.limit, nextCursor: null, hasNextPage: false, ...(cursorPage.withTotal ? { total: 0 } : {}) },
      });

    // École de la liste (S6, 2026-10-18). La liste ne mélange jamais deux
    // écoles : le super-admin sans école sélectionnée recevait les élèves de
    // TOUS les établissements, et un ?schoolId= était ignoré (super-admin :
    // tout ; autres rôles : école active à la place de l'école demandée).
    // Parent et élève : leurs propres fiches, dans l'école active (inchangé).
    const familyRole = session.user.role === "PARENT" || session.user.role === "STUDENT";
    let listSchoolId = getActiveSchoolId(session) ?? null;
    if (!familyRole) {
      const scope = await resolveSchoolScope(
        session,
        searchParams.get("schoolId"),
        "students:list",
        STUDENTS_AUDIT,
        "Sélectionnez un établissement : les élèves sont propres à chaque école.",
      );
      if (!scope.ok) return scope.response;
      listSchoolId = scope.schoolId;
    }

    if (!academicYearId && listSchoolId) {
      const currentYear = await prisma.academicYear.findFirst({
        where: { schoolId: listSchoolId, isCurrent: true },
        select: { id: true }
      });
      if (currentYear) {
        academicYearId = currentYear.id;
      }
    }

    const where: Prisma.StudentProfileWhereInput = {};
    const userFilter: Prisma.UserWhereInput = {};

    if (session.user.role === "PARENT") {
      const parentProfile = await prisma.parentProfile.findUnique({
        where: { userId: session.user.id },
        select: {
          parentStudents: {
            select: { studentId: true },
          },
        },
      });

      const childrenIds = parentProfile?.parentStudents.map((child) => child.studentId) ?? [];
      if (childrenIds.length === 0) {
        return emptyList();
      }

      where.id = { in: childrenIds };
    } else if (session.user.role === "STUDENT") {
      const studentProfile = await prisma.studentProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true }
      });
      
      if (!studentProfile) {
        return emptyList();
      }
      
      where.id = studentProfile.id;
    }

    if (listSchoolId) {
      userFilter.schoolId = listSchoolId;
    }

    if (status) {
      userFilter.isActive = status === "ACTIVE";
    }

    if (Object.keys(userFilter).length > 0) {
      where.user = userFilter;
    }

    if (classId || academicYearId) {
      where.enrollments = {
        some: {
          ...(classId && { classId }),
          ...(academicYearId && { academicYearId }),
          status: "ACTIVE",
        },
      };
    }

    if (session.user.role === "TEACHER") {
      const classIds = await taughtClassIds(session.user.id);
      if (classIds.length === 0 || (classId && !classIds.includes(classId))) {
        return emptyList();
      }
      const enrollmentSome = (where.enrollments as Prisma.EnrollmentListRelationFilter | undefined)?.some ?? {};
      where.enrollments = {
        some: {
          ...enrollmentSome,
          classId: classId ?? { in: classIds },
          status: "ACTIVE",
        },
      };
    }

    // Search logic (text search)
    if (search) {
      const sanitizedSearch = sanitizePlainText(search);
      where.OR = [
        { matricule: { contains: sanitizedSearch, mode: "insensitive" } },
        { user: { firstName: { contains: sanitizedSearch, mode: "insensitive" } } },
        { user: { lastName: { contains: sanitizedSearch, mode: "insensitive" } } },
      ];
    }

    const [students, total] = await Promise.all([
      prisma.studentProfile.findMany({
        where: cursorPage.cursor ? { AND: [where, keysetWhere("user.lastName", "asc", cursorPage.cursor)] } : where,
        select: {
          id: true,
          matricule: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
              schoolId: true,
            },
          },
          enrollments: {
            where: { status: "ACTIVE" },
            select: {
              id: true,
              class: {
                select: {
                  id: true,
                  name: true,
                  classLevel: {
                    select: {
                      id: true,
                      name: true,
                      level: true,
                      code: true,
                    }
                  }
                },
              },
              academicYear: {
                select: {
                  id: true,
                  name: true,
                  isCurrent: true,
                }
              }
            },
            take: 1, // Only need first active enrollment
          }
        },
        orderBy: keysetOrderBy("user.lastName", "asc"),
        take: cursorPage.limit + 1,
      }),
      cursorPage.withTotal ? prisma.studentProfile.count({ where }) : Promise.resolve(undefined),
    ]);

    interface StudentRowWithUser {
      id: string;
      matricule: string;
      user: { id: string; email: string; firstName: string; lastName: string; isActive: boolean; schoolId: string | null };
      enrollments: Array<{
        id: string;
        class: {
          id: string;
          name: string;
          classLevel: { id: string; name: string; level: string; code: string; }
        };
        academicYear: { id: string; name: string; isCurrent: boolean; }
      }>;
    }
    const cursorResult = buildCursorPage(students, cursorPage.limit, (student) => student.user.lastName);
    const formattedStudents = cursorResult.data.map((student) => {
      const row = student as unknown as StudentRowWithUser;
      return {
        ...row,
        user: {
          id: row.user.id,
          email: row.user.email,
          firstName: row.user.firstName,
          lastName: row.user.lastName,
          isActive: row.user.isActive,
          schoolId: row.user.schoolId,
        },
      };
    });

    return NextResponse.json({
      data: formattedStudents,
      pagination: { ...cursorResult.pagination, ...(total !== undefined ? { total } : {}) },
    });
  },
  {
    allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "ACCOUNTANT", "STAFF", "PARENT"],
  }
);

export const POST = createApiHandler(
  async (request, { session }, t) => {
    if (!getActiveSchoolId(session)) {
      return NextResponse.json(translateError({ error: "Aucun établissement associé", key: "api.issues.no_school_associated" }, t), { status: 403 });
    }

    const activeSchoolId = getActiveSchoolId(session);

    const body = await request.json();
    let validatedData: z.infer<typeof studentCreateSchema>;
    try {
      validatedData = studentCreateSchema.parse(body);
    } catch (error) {
      if (isZodError(error)) {
        return NextResponse.json(
          { error: "Données invalides", details: error.issues },
          { status: 400 }
        );
      }
      throw error;
    }
    let targetSchoolId = activeSchoolId;

    // Validate Class ID if provided
    if (validatedData.classId) {
      const classExists = await prisma.class.findUnique({
        where: { id: validatedData.classId },
      });

      if (!classExists) {
        return NextResponse.json(translateError(API_ERRORS.NOT_FOUND("Classe"), t), { status: 404 });
      }

      if (!canAccessSchool(session, classExists.schoolId)) {
        return NextResponse.json({
          ...translateError(API_ERRORS.INVALID_DATA, t),
          error: t("api.issues.invalid_class_ownership")
        }, { status: 400 });
      }

      targetSchoolId = classExists.schoolId;
    }

    if (targetSchoolId) {
      const quota = await checkStudentQuota(targetSchoolId);
      if (!quota.allowed) {
        return NextResponse.json(translateError({
          error: `Quota d'élèves atteint (${quota.limit}). Veuillez passer à un plan supérieur.`,
          code: "QUOTA_EXCEEDED"
        }, t), { status: 403 });
      }
    }

    if (!targetSchoolId) {
      return NextResponse.json(translateError(API_ERRORS.INVALID_DATA, t), { status: 400 });
    }
    // Inscription : année de l'école de la classe (lot S2, doublé en base)
    if (
      validatedData.classId &&
      validatedData.academicYearId &&
      !(await prisma.academicYear.findFirst({ where: { id: validatedData.academicYearId, schoolId: targetSchoolId }, select: { id: true } }))
    ) {
      return NextResponse.json({ error: "Cette année scolaire n'appartient pas à l'établissement concerné." }, { status: 400 });
    }

    // Check email uniqueness explicitly to match previous behavior/tests
    if (validatedData.email) {
      const existingUser = await prisma.user.findUnique({
        where: { email: validatedData.email }
      });
      if (existingUser) {
        return NextResponse.json(translateError(API_ERRORS.ALREADY_EXISTS("Un utilisateur avec cet email"), t), { status: 400 });
      }
    }

    // Matricule unique dans l'établissement parmi les élèves non supprimés
    // (l'index n'est pas unique pour libérer le matricule d'un élève supprimé).
    const matriculeTaken = await prisma.studentProfile.findFirst({
      where: { schoolId: targetSchoolId, matricule: validatedData.matricule, deletedAt: null },
      select: { id: true },
    });
    if (matriculeTaken) {
      return NextResponse.json(
        { error: `Le matricule ${validatedData.matricule} est déjà attribué à un élève de l'établissement.`, code: "MATRICULE_TAKEN" },
        { status: 409 }
      );
    }

    // N31 : jamais de mot de passe partagé. Sans mot de passe choisi par
    // l'auteur, un mot de passe provisoire unique est généré et renvoyé une fois.
    const provisional = validatedData.password ? null : await issueProvisionalPassword();
    const hashedPassword = provisional?.hash ?? (await bcrypt.hash(validatedData.password as string, 10));

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: validatedData.email,
          firstName: validatedData.firstName,
          lastName: validatedData.lastName,
          password: hashedPassword,
          role: "STUDENT",
          schoolId: targetSchoolId,
          phone: validatedData.phone,
          // Mot de passe connu de l'auteur de la création : à changer (M1).
          mustChangePassword: true,
        },
      });

      const studentProfile = await tx.studentProfile.create({
        data: {
          userId: user.id,
          matricule: validatedData.matricule,
          dateOfBirth: validatedData.dateOfBirth,
          gender: validatedData.gender,
          birthPlace: validatedData.birthPlace,
          nationality: validatedData.nationality,
          address: validatedData.address,
          schoolId: targetSchoolId,
        },
      });

      // Responsable légal : enregistré avec l'élève (l'inscription le perdait).
      if (validatedData.guardian) {
        await tx.studentGuardian.create({
          data: {
            studentId: studentProfile.id,
            firstName: sanitizePlainText(validatedData.guardian.firstName),
            lastName: sanitizePlainText(validatedData.guardian.lastName),
            relationship: sanitizePlainText(validatedData.guardian.relationship),
            phone: validatedData.guardian.phone.replace(/\s/g, ""),
            isPrimary: true,
          },
        });
      }

      if (validatedData.classId && validatedData.academicYearId) {
        await tx.enrollment.create({
          data: {
            studentId: studentProfile.id,
            classId: validatedData.classId,
            academicYearId: validatedData.academicYearId,
            status: "ACTIVE",
            ...(validatedData.enrolledAt ? { enrolledAt: validatedData.enrolledAt } : {}),
          },
        });
      }

      return {
        ...studentProfile,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
        },
      };
    });

    logger.info("Student created", { studentId: result.id, createdBy: session.user.id });
    return NextResponse.json(
      provisional ? { ...result, provisionalPassword: provisional.plain } : result,
      { status: 201 },
    );
  },
  {
    requireAuth: true,
    requiredPermissions: [Permission.STUDENT_CREATE],
  }
);
