import { beforeAll, describe, expect, it } from "vitest";
import prisma from "./owner-db";
import appDb from "@/lib/prisma";
import { runWithDbContext, tenantContext } from "@/lib/db/db-context";
import { uniqueCode } from "./helpers";
import { seedTenantGraph, type TenantGraph } from "./fixtures/tenant-graph";

/**
 * Numérotation continue des reçus (décision du 2026-12-03), attribuée EN BASE
 * par le trigger payments_receipt_number : par école et par année scolaire,
 * à la validation, série AV à part pour les remboursements, sans trou, jamais
 * modifiée ni fournie par l'application.
 */
let A: TenantGraph;
let B: TenantGraph;
let feeA: string;
let feeB: string;
let yearLabelA: string;

const pay = (studentId: string, feeId: string, status: "VERIFIED" | "PENDING", amount = 1000) =>
  prisma.payment.create({
    data: { studentId, feeId, amount, method: "CASH", status, paidAt: new Date(), reference: uniqueCode("RCPT") },
    select: { id: true, receiptNumber: true },
  });

const seq = (receipt: string | null) => Number(receipt?.split("/").pop());

beforeAll(async () => {
  [A, B] = [await seedTenantGraph("RCPT-A"), await seedTenantGraph("RCPT-B")];
  const year = await prisma.academicYear.findFirstOrThrow({ where: { schoolId: A.schoolId }, select: { id: true, name: true } });
  yearLabelA = year.name;
  feeA = (await prisma.fee.create({ data: { schoolId: A.schoolId, academicYearId: year.id, name: "Scolarité numérotée", amount: 500_000 } })).id;
  feeB = (await prisma.fee.findFirstOrThrow({ where: { schoolId: B.schoolId }, select: { id: true } })).id;
});

describe("Numéro de reçu attribué en base", () => {
  it("suit l'ordre de validation, au format année/000001, par école", async () => {
    const first = await pay(A.ids.student, feeA, "VERIFIED");
    const second = await pay(A.ids.student, feeA, "VERIFIED");
    expect(first.receiptNumber).toMatch(new RegExp(`^${yearLabelA}/\\d{6}$`));
    expect(seq(second.receiptNumber)).toBe(seq(first.receiptNumber) + 1);

    const other = await pay(B.ids.student, feeB, "VERIFIED");
    expect(other.receiptNumber).toMatch(/\/\d{6}$/);
    const otherSchool = await prisma.payment.findUniqueOrThrow({ where: { id: other.id }, select: { receiptSchoolId: true } });
    expect(otherSchool.receiptSchoolId).toBe(B.schoolId);
  });

  it("un paiement en attente n'a pas de numéro ; il le reçoit à sa validation", async () => {
    const pending = await pay(A.ids.student, feeA, "PENDING");
    expect(pending.receiptNumber).toBeNull();
    const before = await pay(A.ids.student, feeA, "VERIFIED");
    const validated = await prisma.payment.update({ where: { id: pending.id }, data: { status: "VERIFIED" }, select: { receiptNumber: true } });
    expect(seq(validated.receiptNumber)).toBe(seq(before.receiptNumber) + 1);
  });

  it("un remboursement prend la série AV, sans toucher à celle des reçus", async () => {
    const original = await pay(A.ids.student, feeA, "VERIFIED", 5000);
    const refund = await prisma.payment.create({
      data: { studentId: A.ids.student, feeId: feeA, amount: -2000, method: "CASH", status: "VERIFIED", paidAt: new Date(), refundOfId: original.id },
      select: { receiptNumber: true },
    });
    expect(refund.receiptNumber).toMatch(new RegExp(`^AV-${yearLabelA}/\\d{6}$`));
    const next = await pay(A.ids.student, feeA, "VERIFIED");
    expect(seq(next.receiptNumber)).toBe(seq(original.receiptNumber) + 1);
  });

  it("une transaction annulée n'use aucun numéro (pas de trou)", async () => {
    const before = await pay(A.ids.student, feeA, "VERIFIED");
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.payment.create({
          data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "CASH", status: "VERIFIED", paidAt: new Date() },
        });
        throw new Error("annulation volontaire");
      }),
    ).rejects.toThrow("annulation volontaire");
    const after = await pay(A.ids.student, feeA, "VERIFIED");
    expect(seq(after.receiptNumber)).toBe(seq(before.receiptNumber) + 1);
  });

  it("un paiement annulé puis revalidé garde son numéro, sans en consommer un autre", async () => {
    const paid = await pay(A.ids.student, feeA, "VERIFIED");
    await prisma.payment.update({ where: { id: paid.id }, data: { status: "CANCELLED" } });
    const revalidated = await prisma.payment.update({ where: { id: paid.id }, data: { status: "VERIFIED" }, select: { receiptNumber: true } });
    expect(revalidated.receiptNumber).toBe(paid.receiptNumber);
    const next = await pay(A.ids.student, feeA, "VERIFIED");
    expect(seq(next.receiptNumber)).toBe(seq(paid.receiptNumber) + 1);
  });

  it("plusieurs paiements validés dans une même transaction ont des numéros consécutifs", async () => {
    const [x, y] = await prisma.$transaction([
      prisma.payment.create({ data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "MOBILE_MONEY_MTN", status: "VERIFIED", paidAt: new Date() }, select: { receiptNumber: true } }),
      prisma.payment.create({ data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "MOBILE_MONEY_MTN", status: "VERIFIED", paidAt: new Date() }, select: { receiptNumber: true } }),
    ]);
    expect(seq(y.receiptNumber)).toBe(seq(x.receiptNumber) + 1);
  });

  it("rôle applicatif : numérote dans son école, ne voit que les compteurs de son école", async () => {
    const created = await runWithDbContext(tenantContext([A.schoolId]), () =>
      appDb.payment.create({
        data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "CASH", status: "VERIFIED", paidAt: new Date() },
        select: { receiptNumber: true },
      }),
    );
    expect(created.receiptNumber).toMatch(new RegExp(`^${yearLabelA}/\\d{6}$`));

    const seenByA = await runWithDbContext(tenantContext([A.schoolId]), () =>
      appDb.receiptSequence.findMany({ where: { schoolId: { in: [A.schoolId, B.schoolId] } }, select: { schoolId: true } }),
    );
    expect(seenByA.length).toBeGreaterThan(0);
    expect(seenByA.every((row) => row.schoolId === A.schoolId)).toBe(true);

    const seenWithoutContext = await appDb.receiptSequence.findMany({ where: { schoolId: { in: [A.schoolId, B.schoolId] } } });
    expect(seenWithoutContext).toHaveLength(0);

    // Lecture seule pour l'application : ni l'autre école, ni la sienne.
    for (const schoolId of [B.schoolId, A.schoolId]) {
      await expect(
        runWithDbContext(tenantContext([A.schoolId]), () =>
          appDb.receiptSequence.updateMany({ where: { schoolId }, data: { lastNumber: 0 } }),
        ),
      ).resolves.toEqual({ count: 0 });
    }
    await expect(
      runWithDbContext(tenantContext([A.schoolId]), () =>
        appDb.receiptSequence.create({ data: { schoolId: A.schoolId, series: "RECU", yearLabel: "1999-2000", lastNumber: 0 } }),
      ),
    ).rejects.toThrow();
  });

  it("un paiement numéroté ne peut pas être supprimé ; un paiement sans numéro, si", async () => {
    const paid = await pay(A.ids.student, feeA, "VERIFIED");
    await expect(prisma.payment.delete({ where: { id: paid.id } })).rejects.toThrow(/ne peut pas être supprimé/);
    const pending = await pay(A.ids.student, feeA, "PENDING");
    await expect(prisma.payment.delete({ where: { id: pending.id } })).resolves.toMatchObject({ id: pending.id });
  });

  it("l'école de la série n'est jamais fournie par l'application", async () => {
    const pending = await prisma.payment.create({
      data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "CASH", status: "PENDING", receiptSchoolId: B.schoolId },
      select: { receiptSchoolId: true },
    });
    expect(pending.receiptSchoolId).toBeNull();
  });

  it("frais sans année : série de l'année scolaire qui contient la date du paiement", async () => {
    const years = await prisma.academicYear.findMany({ where: { schoolId: A.schoolId }, select: { name: true, startDate: true } });
    const target = years[0];
    const feeNoYear = await prisma.fee.create({ data: { schoolId: A.schoolId, name: "Frais sans année", amount: 10_000 } });
    const paidAt = new Date(target.startDate.getTime() + 24 * 3600 * 1000);
    const paid = await prisma.payment.create({
      data: { studentId: A.ids.student, feeId: feeNoYear.id, amount: 1000, method: "CASH", status: "VERIFIED", paidAt },
      select: { receiptNumber: true },
    });
    expect(paid.receiptNumber?.startsWith(`${target.name}/`)).toBe(true);
  });

  it("un numéro attribué est définitif et l'application ne peut pas en fournir un", async () => {
    const paid = await pay(A.ids.student, feeA, "VERIFIED");
    await expect(
      prisma.payment.update({ where: { id: paid.id }, data: { receiptNumber: "9999-9999/000001" } }),
    ).rejects.toThrow(/définitif/);
    await expect(
      prisma.payment.create({
        data: { studentId: A.ids.student, feeId: feeA, amount: 1000, method: "CASH", status: "VERIFIED", receiptNumber: "X/1" },
      }),
    ).rejects.toThrow(/attribué par la base/);
  });
});
