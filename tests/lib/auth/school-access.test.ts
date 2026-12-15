import { describe, it, expect, vi, beforeEach } from "vitest";

const findUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({
  default: { school: { findUnique: (...a: unknown[]) => findUnique(...a) } },
}));
vi.mock("@/lib/auth/organization-access", () => ({
  getOrganizationAccessForUser: async () => ({ accessibleSchoolIds: [] }),
}));
vi.mock("@/lib/teachers/school-assignments", () => ({
  getTeacherSchoolIdsForUser: async () => [],
}));

import { getAccessibleSchoolIdsForUser } from "@/lib/auth/school-access";

describe("getAccessibleSchoolIdsForUser — NETWORK_ADMIN", () => {
  beforeEach(() => findUnique.mockReset());

  it("site MAIN avec annexes → toutes ses écoles", async () => {
    findUnique.mockResolvedValue({
      siteType: "MAIN",
      childSchools: [{ id: "annex-1" }, { id: "annex-2" }],
    });
    const ids = await getAccessibleSchoolIdsForUser({
      userId: "u1",
      role: "NETWORK_ADMIN",
      primarySchoolId: "main-1",
    });
    expect(new Set(ids)).toEqual(new Set(["main-1", "annex-1", "annex-2"]));
  });

  it("réseau : garde les annexes des deux couloirs (le chef du réseau voit tous les sites)", async () => {
    findUnique.mockResolvedValue({
      siteType: "MAIN",
      level: "SECONDARY_LYCEE",
      offeredLevels: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"],
      childSchools: [
        { id: "annexe-primaire", level: "PRIMARY", offeredLevels: ["PRIMARY"] },
        { id: "annexe-college", level: "SECONDARY_COLLEGE", offeredLevels: ["SECONDARY_COLLEGE"] },
      ],
    });
    const ids = await getAccessibleSchoolIdsForUser({ userId: "u1", role: "NETWORK_ADMIN", primarySchoolId: "main-1" });
    expect(new Set(ids)).toEqual(new Set(["main-1", "annexe-primaire", "annexe-college"]));
  });

  it("mono-école (pas d'annexe) → sa seule école", async () => {
    findUnique.mockResolvedValue({ siteType: "MAIN", childSchools: [] });
    const ids = await getAccessibleSchoolIdsForUser({
      userId: "u1",
      role: "NETWORK_ADMIN",
      primarySchoolId: "solo-1",
    });
    expect(ids).toEqual(["solo-1"]);
  });
});

/**
 * Chacun dans son couloir (décision du 2026-12-15) : primaire et secondaire sont deux modèles
 * différents qui ne se croisent jamais, même entre un site principal et son annexe.
 */
describe("getAccessibleSchoolIdsForUser — direction d'un site principal", () => {
  beforeEach(() => findUnique.mockReset());

  const collegeLycee = {
    siteType: "MAIN",
    level: "SECONDARY_LYCEE",
    offeredLevels: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"],
    childSchools: [
      { id: "annexe-primaire", level: "PRIMARY", offeredLevels: ["PRIMARY"] },
      { id: "annexe-college", level: "SECONDARY_COLLEGE", offeredLevels: ["SECONDARY_COLLEGE"] },
    ],
  };

  it.each(["DIRECTOR", "SCHOOL_ADMIN"] as const)("%s d'un collège-lycée : son annexe secondaire, jamais l'annexe primaire", async (role) => {
    findUnique.mockResolvedValue(collegeLycee);
    const ids = await getAccessibleSchoolIdsForUser({ userId: "u1", role, primarySchoolId: "main-1" });
    expect(new Set(ids)).toEqual(new Set(["main-1", "annexe-college"]));
  });

  it("direction d'une école primaire : jamais une annexe secondaire", async () => {
    findUnique.mockResolvedValue({
      siteType: "MAIN",
      level: "PRIMARY",
      offeredLevels: ["PRIMARY"],
      childSchools: [
        { id: "annexe-primaire", level: "PRIMARY", offeredLevels: [] },
        { id: "annexe-lycee", level: "SECONDARY_LYCEE", offeredLevels: ["SECONDARY_LYCEE"] },
      ],
    });
    const ids = await getAccessibleSchoolIdsForUser({ userId: "u1", role: "DIRECTOR", primarySchoolId: "main-1" });
    expect(new Set(ids)).toEqual(new Set(["main-1", "annexe-primaire"]));
  });
});
