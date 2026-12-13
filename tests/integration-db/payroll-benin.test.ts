import { beforeAll, describe, expect, it } from "vitest";
import ownerDb from "./owner-db";
import { actAs, callRoute, sessionFor } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";
import { ALL_MODULE_IDS } from "@/lib/modules/catalog";
import { POST as savePayroll } from "@/app/api/staff/payroll/route";
import { PATCH as payrollAction } from "@/app/api/staff/payroll/[id]/route";
import { PUT as putRates } from "@/app/api/staff/payroll/rates/route";

/**
 * Paie béninoise sur base réelle : calcul serveur, taux de l'école figés sur la
 * fiche, écriture SYSCOHADA détaillée et équilibrée à la validation.
 */
let G: TenantGraph;
const PERIOD = "2026-06";

beforeAll(async () => {
  G = await seedTenantGraph("PAIE");
  // Module « Ressources humaines et paie » activé pour l'école
  await ownerDb.school.update({ where: { id: G.schoolId }, data: { enabledModules: [...ALL_MODULE_IDS] } });
  await ownerDb.fiscalYear.create({
    data: { schoolId: G.schoolId, label: "2026", startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") },
  });
  actAs(sessionFor("SCHOOL_ADMIN", G.schoolId, G.adminId));
});

describe("Paie béninoise", () => {
  it("calcule, fige les taux et passe une écriture équilibrée à la validation", async () => {
    const saved = await callRoute(savePayroll, {
      method: "POST",
      path: "/api/staff/payroll",
      body: {
        userId: G.teacherUserId,
        period: PERIOD,
        baseSalary: 300_000,
        allowances: [{ label: "Transport", amount: 50_000 }],
        deductions: [{ label: "Avance", amount: 10_000 }],
      },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const { id, netAmount } = saved.body as { id: string; netAmount: number };
    expect(netAmount).toBe(281_400);

    const entry = await ownerDb.payrollEntry.findUniqueOrThrow({ where: { id } });
    expect(entry).toMatchObject({ grossAmount: 350_000, netAmount: 281_400, employerCost: 414_400 });
    expect((entry.ratesSnapshot as { vpsRate: number }).vpsRate).toBe(2);

    const validated = await callRoute(payrollAction, { method: "PATCH", path: `/api/staff/payroll/${id}`, params: { id }, body: { action: "validate" } });
    expect(validated.status).toBe(200);

    const journal = await ownerDb.journalEntry.findFirstOrThrow({
      where: { id: (validated.body as { journalEntryId: string }).journalEntryId },
      include: { lines: { include: { debitAccount: true, creditAccount: true } } },
    });
    const debit = journal.lines.filter((l) => l.debitAccountId).reduce((a, l) => a + Number(l.amountFcfa), 0);
    const credit = journal.lines.filter((l) => l.creditAccountId).reduce((a, l) => a + Number(l.amountFcfa), 0);
    expect(debit).toBe(414_400);
    expect(credit).toBe(debit);
    const byCode = new Map(journal.lines.map((l) => [(l.debitAccount ?? l.creditAccount)!.syscohadaCode, Number(l.amountFcfa)]));
    expect(byCode.get("66100")).toBe(350_000);
    expect(byCode.get("42200")).toBe(281_400);
    expect(byCode.get("43100")).toBe(70_000);
    expect(byCode.get("44700")).toBe(53_000);
  });

  it("des taux réglés par l'école s'appliquent aux fiches suivantes ; un barème invalide est refusé", async () => {
    const bad = await callRoute(putRates, {
      method: "PUT",
      path: "/api/staff/payroll/rates",
      body: { cnssEmployeeRate: 3.6, cnssEmployerPensionRate: 6.4, familyAllowanceRate: 9, occupationalRiskRate: 1, cnssMonthlyCeiling: null, vpsRate: 2, itsBrackets: [{ upTo: 100, rate: 0 }], itsBaseDeductsCnss: false, ortb: [] },
    });
    expect(bad.status).toBe(400);

    const ok = await callRoute(putRates, {
      method: "PUT",
      path: "/api/staff/payroll/rates",
      body: { cnssEmployeeRate: 3.6, cnssEmployerPensionRate: 6.4, familyAllowanceRate: 9, occupationalRiskRate: 4, cnssMonthlyCeiling: null, vpsRate: 2, itsBrackets: [{ upTo: 60_000, rate: 0 }, { upTo: null, rate: 10 }], itsBaseDeductsCnss: false, ortb: [] },
    });
    expect(ok.status).toBe(200);

    const saved = await callRoute(savePayroll, {
      method: "POST",
      path: "/api/staff/payroll",
      body: { userId: G.teacherUserId, period: "2026-07", baseSalary: 160_000, allowances: [], deductions: [] },
    });
    // 160 000 − CNSS 5 760 − ITS (100 000 × 10 %) 10 000
    expect((saved.body as { netAmount: number }).netAmount).toBe(144_240);
  });
});
