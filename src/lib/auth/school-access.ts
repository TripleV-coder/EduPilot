import { sameSubSector } from "@/lib/benin/levels";
import type { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { runAsSystem } from "@/lib/db/db-context";
import { getOrganizationAccessForUser } from "@/lib/auth/organization-access";
import { getTeacherSchoolIdsForUser } from "@/lib/teachers/school-assignments";

function uniqueSchoolIds(...groups: Array<Array<string | null | undefined>>) {
  return Array.from(
    new Set(
      groups
        .flat()
        .filter((schoolId): schoolId is string => typeof schoolId === "string" && schoolId.length > 0)
    )
  );
}

type SchoolAccessInput = {
  userId: string;
  role: UserRole;
  primarySchoolId: string | null;
};

/**
 * Établissements accessibles, calculés à la connexion et au changement
 * d'école. Contexte système déclaré (audit M2) : c'est ce calcul qui fonde le
 * contexte d'établissement des requêtes suivantes ; il lit l'école de l'élève
 * ou des enfants d'un parent, que la RLS masquerait sans contexte.
 */
export function getAccessibleSchoolIdsForUser(input: SchoolAccessInput) {
  return runAsSystem("auth:school-access", () => computeAccessibleSchoolIds(input));
}

/**
 * Périmètre d'établissement par fonction assignée. L'union sert à changer
 * d'école ; chaque permission sensible n'est utilisable que dans les écoles
 * que les rôles qui l'accordent ouvrent (TEACHER+ACCOUNTANT : finance à
 * l'école principale, pas aux rattachements d'enseignement).
 */
export async function getSchoolAccessForAssignedRoles(input: {
  userId: string;
  roles: UserRole[];
  primarySchoolId: string | null;
}): Promise<{ accessibleSchoolIds: string[]; schoolIdsByRole: Partial<Record<UserRole, string[]>> }> {
  const roles = Array.from(new Set(input.roles.filter(Boolean)));
  if (roles.length === 0) {
    return {
      accessibleSchoolIds: uniqueSchoolIds([input.primarySchoolId]),
      schoolIdsByRole: {},
    };
  }

  const entries = await Promise.all(
    roles.map(async (role) => {
      const ids = await getAccessibleSchoolIdsForUser({
        userId: input.userId,
        role,
        primarySchoolId: input.primarySchoolId,
      });
      return [role, ids] as const;
    }),
  );

  const schoolIdsByRole: Partial<Record<UserRole, string[]>> = {};
  for (const [role, ids] of entries) {
    schoolIdsByRole[role] = ids;
  }

  return {
    accessibleSchoolIds: uniqueSchoolIds(...entries.map(([, ids]) => ids)),
    schoolIdsByRole,
  };
}

async function computeAccessibleSchoolIds(input: SchoolAccessInput) {
  const { userId, role, primarySchoolId } = input;

  // Opérateur de la plateforme (SEC-04 tranche B) : aucune école, même s'il reste rattaché à une.
  if (role === "SUPER_ADMIN") {
    return [];
  }

  // Souveraineté des écoles (S5) : l'adhésion à une organisation n'ouvre les
  // données des écoles du réseau qu'au NETWORK_ADMIN, patron du groupe
  // (spécification 2026-07-02). Pour tout autre rôle — y compris un
  // propriétaire ou gestionnaire d'organisation SCHOOL_ADMIN ou DIRECTOR —
  // l'adhésion ne donne que des fonctions organisationnelles, jamais l'accès
  // aux élèves, notes, frais ou paiements d'une école voisine.
  if (role === "NETWORK_ADMIN") {
    const organizationAccess = await getOrganizationAccessForUser(userId);
    return uniqueSchoolIds(organizationAccess.accessibleSchoolIds, [primarySchoolId], await annexesOf(primarySchoolId));
  }

  // Un rattachement actif (ou l'école principale) est NÉCESSAIRE : les cours
  // et classes confiés ne donnent jamais, à eux seuls, accès à une école dont
  // le rattachement a été désactivé (audit MS-01). Ils déterminent ensuite,
  // dans chaque route, les classes accessibles.
  if (role === "TEACHER") {
    const teacherSchoolIds = await getTeacherSchoolIdsForUser({ userId, primarySchoolId });
    return uniqueSchoolIds([primarySchoolId, ...teacherSchoolIds]);
  }

  if (role === "PARENT") {
    const parentProfile = await prisma.parentProfile.findUnique({
      where: { userId },
      select: {
        parentStudents: {
          select: {
            student: {
              select: { schoolId: true },
            },
          },
        },
      },
    });

    return uniqueSchoolIds(
      [primarySchoolId],
      (parentProfile?.parentStudents || []).map((link) => link.student.schoolId)
    );
  }

  if (role === "STUDENT") {
    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId },
      select: { schoolId: true },
    });

    return uniqueSchoolIds([primarySchoolId, studentProfile?.schoolId]);
  }

  // Site principal : ses annexes du MÊME sous-secteur font partie du même établissement.
  // Primaire et secondaire restent chacun dans leur couloir (décision du 2026-12-15) : la
  // direction d'un collège ne voit jamais une annexe primaire, ni l'inverse.
  if (role === "SCHOOL_ADMIN" || role === "DIRECTOR") {
    return uniqueSchoolIds([primarySchoolId], await annexesOf(primarySchoolId, { sameSubSector: true }));
  }

  return uniqueSchoolIds([primarySchoolId]);
}

/**
 * Annexes d'un site principal (même établissement) ; aucune pour une annexe ou une école simple.
 * `sameSubSector` : seulement celles du même couloir (primaire ou secondaire) que le site principal.
 */
async function annexesOf(schoolId: string | null, opts: { sameSubSector?: boolean } = {}): Promise<string[]> {
  if (!schoolId) return [];
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
    select: {
      siteType: true,
      level: true,
      offeredLevels: true,
      childSchools: { select: { id: true, level: true, offeredLevels: true } },
    },
  });
  if (school?.siteType !== "MAIN") return [];
  return school.childSchools.filter((child) => !opts.sameSubSector || sameSubSector(school, child)).map((child) => child.id);
}

export function resolveActiveSchoolId(input: {
  primarySchoolId: string | null;
  accessibleSchoolIds: string[];
  requestedSchoolId?: string | null;
}) {
  const { primarySchoolId, accessibleSchoolIds, requestedSchoolId } = input;

  if (requestedSchoolId && accessibleSchoolIds.includes(requestedSchoolId)) {
    return requestedSchoolId;
  }

  if (primarySchoolId && accessibleSchoolIds.includes(primarySchoolId)) {
    return primarySchoolId;
  }

  return accessibleSchoolIds[0] ?? primarySchoolId ?? null;
}
