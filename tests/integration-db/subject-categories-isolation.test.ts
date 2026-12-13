import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import { DELETE, GET, PATCH } from "@/app/api/subject-categories/[id]/route";
import { actAs, callRoute, createSchool, sessionFor, uniqueCode } from "./helpers";

/**
 * Isolation inter-établissement de `subject-categories/[id]` (route unique après
 * le retrait du doublon `subjects/categories` en phase 05) : une catégorie
 * d'école n'est visible et modifiable que par cette école.
 */
const REFUSED = [403, 404];

let schoolA: { id: string };
let schoolB: { id: string };
let categoryOfB: { id: string; name: string };
let globalCategory: { id: string; name: string };

beforeAll(async () => {
  schoolA = await createSchool("IT-H5-A");
  schoolB = await createSchool("IT-H5-B");
  categoryOfB = await prisma.subjectCategory.create({
    data: { schoolId: schoolB.id, name: "Sciences (école B)", code: uniqueCode("SCI") },
  });
  globalCategory = await prisma.subjectCategory.create({
    data: { schoolId: null, name: "Tronc commun", code: uniqueCode("GLOBAL") },
  });
});

function pathOf(id: string) {
  return `/api/subject-categories/${id}`;
}

describe("isolation inter-établissement de subject-categories/[id]", () => {
  it("refuse la lecture d'une catégorie d'une autre école", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolA.id));
    const res = await callRoute(GET, { path: pathOf(categoryOfB.id), params: { id: categoryOfB.id } });

    expect(REFUSED).toContain(res.status);
  });

  it("refuse la modification d'une catégorie d'une autre école et ne persiste rien", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolA.id));
    const res = await callRoute(PATCH, {
      method: "PATCH",
      path: pathOf(categoryOfB.id),
      params: { id: categoryOfB.id },
      body: { name: "Piratée" },
    });

    expect(REFUSED).toContain(res.status);
    const stored = await prisma.subjectCategory.findUniqueOrThrow({ where: { id: categoryOfB.id } });
    expect(stored.name).toBe(categoryOfB.name);
  });

  it("refuse la suppression d'une catégorie d'une autre école", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolA.id));
    const res = await callRoute(DELETE, {
      method: "DELETE",
      path: pathOf(categoryOfB.id),
      params: { id: categoryOfB.id },
    });

    expect(REFUSED).toContain(res.status);
    const stored = await prisma.subjectCategory.findUniqueOrThrow({ where: { id: categoryOfB.id } });
    expect(stored).not.toBeNull();
  });

  it("laisse l'admin de l'école propriétaire modifier sa catégorie", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolB.id));
    const res = await callRoute(PATCH, {
      method: "PATCH",
      path: pathOf(categoryOfB.id),
      params: { id: categoryOfB.id },
      body: { description: "Mise à jour légitime" },
    });

    expect(res.status).toBe(200);
    const stored = await prisma.subjectCategory.findUniqueOrThrow({ where: { id: categoryOfB.id } });
    expect(stored.description).toBe("Mise à jour légitime");
  });

  it("une école ne voit pas une catégorie commune (référentiel global) par cette route", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolA.id));
    const res = await callRoute(GET, { path: pathOf(globalCategory.id), params: { id: globalCategory.id } });

    expect(res.status).toBe(404);
  });

  it("le super-administrateur n'entre pas dans les catégories d'une école", async () => {
    actAs(sessionFor("SUPER_ADMIN", null));
    const res = await callRoute(PATCH, {
      method: "PATCH",
      path: pathOf(categoryOfB.id),
      params: { id: categoryOfB.id },
      body: { name: "Modifiée par la plateforme" },
    });

    expect(res.status).toBe(403);
    const stored = await prisma.subjectCategory.findUniqueOrThrow({ where: { id: categoryOfB.id } });
    expect(stored.name).toBe(categoryOfB.name);
  });

  it("répond 404 pour une catégorie inexistante", async () => {
    actAs(sessionFor("SCHOOL_ADMIN", schoolA.id));
    const res = await callRoute(GET, { path: pathOf("c000000000000000000000000"), params: { id: "c000000000000000000000000" } });

    expect(res.status).toBe(404);
  });
});
