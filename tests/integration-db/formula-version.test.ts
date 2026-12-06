import { beforeAll, describe, expect, it } from "vitest";
import ownerDb from "./owner-db";
import { runAsSystem } from "@/lib/db/db-context";
import { persistStudentAnalyticsSnapshot } from "@/lib/services/analytics-sync";
import { invalidateClassAverages } from "@/lib/academic/class-averages";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";

/**
 * DEF-018 sur base réelle : chaque moyenne enregistrée porte la version de la
 * formule qui l'a produite, et cette version change quand un coefficient change.
 */
let G: TenantGraph;

beforeAll(async () => {
  G = await seedTenantGraph("FV");
});

const persist = () =>
  runAsSystem("test DEF-018", () => persistStudentAnalyticsSnapshot(G.ids.student, G.ids.period, G.ids.year));

const versions = async () => {
  const analytics = await ownerDb.studentAnalytics.findUniqueOrThrow({
    where: { studentId_periodId: { studentId: G.ids.student, periodId: G.ids.period } },
    select: { formulaVersion: true, subjectPerformances: { select: { formulaVersion: true } } },
  });
  const history = await ownerDb.gradeHistory.findMany({
    where: { studentId: G.ids.student, periodId: G.ids.period },
    select: { formulaVersion: true },
  });
  return { analytics, history };
};

describe("Version de formule stockée avec les moyennes", () => {
  it("renseignée partout, identique pour un même calcul", async () => {
    await persist();
    const { analytics, history } = await versions();
    expect(analytics.formulaVersion).toMatch(/^[0-9a-f]{16}$/);
    for (const sp of analytics.subjectPerformances) expect(sp.formulaVersion).toBe(analytics.formulaVersion);
    expect(history.length).toBeGreaterThan(0);
    for (const h of history) expect(h.formulaVersion).toBe(analytics.formulaVersion);
  });

  it("change quand un coefficient de la classe change", async () => {
    const before = (await versions()).analytics.formulaVersion;
    await ownerDb.classSubject.update({ where: { id: G.ids.classSubject }, data: { coefficient: 7 } });
    invalidateClassAverages();
    await persist();
    const after = (await versions()).analytics.formulaVersion;
    expect(after).toMatch(/^[0-9a-f]{16}$/);
    expect(after).not.toBe(before);
  });
});
