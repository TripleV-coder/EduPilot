import { describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";
import { resolveActiveSchoolId } from "@/lib/auth/school-access";
import { canAccessSchool, getAccessibleSchoolIds } from "@/lib/api/tenant-isolation";

describe("school access helpers", () => {
  describe("resolveActiveSchoolId", () => {
    it("prefers a requested school when it is accessible", () => {
      expect(
        resolveActiveSchoolId({
          primarySchoolId: "school-1",
          accessibleSchoolIds: ["school-1", "school-2"],
          requestedSchoolId: "school-2",
        })
      ).toBe("school-2");
    });

    it("falls back to the primary school when the requested school is not accessible", () => {
      expect(
        resolveActiveSchoolId({
          primarySchoolId: "school-1",
          accessibleSchoolIds: ["school-1", "school-2"],
          requestedSchoolId: "school-3",
        })
      ).toBe("school-1");
    });

    it("falls back to the first accessible school when there is no primary school", () => {
      expect(
        resolveActiveSchoolId({
          primarySchoolId: null,
          accessibleSchoolIds: ["school-2", "school-3"],
        })
      ).toBe("school-2");
    });
  });

  describe("getAccessibleSchoolIdsForUser", () => {
    it("returns all child schools for a MAIN site SCHOOL_ADMIN", async () => {
      const { getAccessibleSchoolIdsForUser } = await import("@/lib/auth/school-access");
      const { prisma } = await import("@/lib/prisma");

      // Mock school response
      (prisma.school.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        id: "main-school",
        siteType: "MAIN",
        level: "SECONDARY_COLLEGE",
        offeredLevels: ["SECONDARY_COLLEGE"],
        // Annexes du même couloir (secondaire) : la règle du couloir les garde (décision du 2026-12-15).
        childSchools: [
          { id: "annexe-1", level: "SECONDARY_COLLEGE", offeredLevels: ["SECONDARY_COLLEGE"] },
          { id: "annexe-2", level: "SECONDARY_LYCEE", offeredLevels: ["SECONDARY_LYCEE"] },
        ],
      });

      const result = await getAccessibleSchoolIdsForUser({
        userId: "admin-1",
        role: "SCHOOL_ADMIN",
        primarySchoolId: "main-school",
      });

      expect(result).toContain("main-school");
      expect(result).toContain("annexe-1");
      expect(result).toContain("annexe-2");
      expect(result).toHaveLength(3);
    });

    it("returns only primary school for an ANNEXE site SCHOOL_ADMIN", async () => {
      const { getAccessibleSchoolIdsForUser } = await import("@/lib/auth/school-access");
      const { prisma } = await import("@/lib/prisma");

      (prisma.school.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        id: "annexe-school",
        siteType: "ANNEXE",
        childSchools: [],
      });

      const result = await getAccessibleSchoolIdsForUser({
        userId: "admin-2",
        role: "SCHOOL_ADMIN",
        primarySchoolId: "annexe-school",
      });

      expect(result).toEqual(["annexe-school"]);
    });

    it("returns the primary school and active assignments for a TEACHER — courses alone grant nothing", async () => {
      const { getAccessibleSchoolIdsForUser } = await import("@/lib/auth/school-access");
      const { prisma } = await import("@/lib/prisma");
      const courseQueries = () =>
        (prisma.classSubject.findMany as unknown as ReturnType<typeof vi.fn>).mock.calls.length +
        (prisma.class.findMany as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
      const before = courseQueries();

      (prisma.teacherProfile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        schoolId: "school-primary",
        schoolAssignments: [{ schoolId: "school-a" }],
      });

      const result = await getAccessibleSchoolIdsForUser({
        userId: "teacher-1",
        role: "TEACHER",
        primarySchoolId: "school-primary",
      });

      // Audit MS-01 : un rattachement actif est nécessaire, les cours ne comptent pas
      expect(result).toEqual(["school-primary", "school-a"]);
      expect(courseQueries()).toBe(before);
    });
  });

  describe("tenant isolation helpers", () => {
    const session = {
      user: {
        id: "user-1",
        role: "TEACHER",
        schoolId: "school-1",
        accessibleSchoolIds: ["school-1", "school-2"],
      },
    } as unknown as Session;

    it("returns accessible school ids from session when available", () => {
      expect(getAccessibleSchoolIds(session)).toEqual(["school-1", "school-2"]);
    });

    it("authorizes an explicitly accessible school", () => {
      expect(canAccessSchool(session, "school-2")).toBe(true);
    });

    it("rejects a school outside the accessible scope", () => {
      expect(canAccessSchool(session, "school-3")).toBe(false);
    });
  });
});
