import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler, translateError } from "@/lib/api/api-helpers";
import { getListWindow } from "@/lib/api/list-window";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { getAccessibleSchoolIdsForUser } from "@/lib/auth/school-access";

// La création d'un établissement se fait dans la console de la plateforme (/api/root/schools).

export const GET = createApiHandler(
  async (request, { session }, t) => {
    // Pagination — Lot 3 : curseur sur la date de création par défaut, ?page= toléré (ancien format).
    const list = getListWindow(request, { sortField: "createdAt", direction: "desc", defaultLimit: 20, maxLimit: 100 });

    // Role-based filtering
    let whereClause = {};
    const declaredSchoolIds = Array.isArray(session.user.accessibleSchoolIds)
      ? session.user.accessibleSchoolIds.filter((schoolId: unknown): schoolId is string => typeof schoolId === "string" && schoolId.length > 0)
      : [];
    const accessibleSchoolIds = declaredSchoolIds.length > 0
      ? declaredSchoolIds
      : await getAccessibleSchoolIdsForUser({
          userId: session.user.id,
          role: session.user.role,
          primarySchoolId: session.user.primarySchoolId ?? getActiveSchoolId(session) ?? null,
        });

    if (accessibleSchoolIds.length === 0) {
      return NextResponse.json(translateError({ error: "Aucun établissement associé", key: "api.issues.no_school_associated" }, t), { status: 403 });
    }

    whereClause = { id: { in: accessibleSchoolIds } };
  

    const [schools, total] = await Promise.all([
      prisma.school.findMany({
        where: list.where(whereClause),
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          city: true,
          level: true,
          type: true,
          organizationId: true,
          organization: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
          siteType: true,
          parentSchoolId: true,
          parentSchool: { select: { name: true } },
          isActive: true,
          // Clé du curseur (Lot 3)
          createdAt: true,
          _count: {
            select: { users: true, classes: true, childSchools: true },
          },
        },
        orderBy: list.orderBy,
        skip: list.skip,
        take: list.take,
      }),
      list.needsTotal ? prisma.school.count({ where: whereClause }) : Promise.resolve(undefined),
    ]);

    return NextResponse.json(list.page(schools, (school) => school.createdAt, total));
  },
  {
    requireAuth: true,
  }
);
