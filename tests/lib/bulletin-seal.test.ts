import { describe, it, expect } from "vitest";
import {
  bulletinSealPayload,
  computeBulletinHash,
  bulletinDocId,
  signVerificationToken,
  parseVerificationToken,
} from "@/lib/bulletins/seal";

const ENV = { NEXTAUTH_SECRET: "a".repeat(40) } as Record<string, string | undefined>;

const bulletin = (overrides: Record<string, unknown> = {}) => ({
  student: { id: "stu1", firstName: "Awa", lastName: "Dossou" },
  period: "Trimestre 1",
  generatedAt: "2026-12-01T10:00:00.000Z",
  subjects: [
    { subjectId: "m", subjectName: "Maths", coefficient: 3, average: 14.5, interroAverage: 13, appreciation: "Bien", grades: [{ title: "DV1", value: 14, maxGrade: 20, status: "VALID" }] },
  ],
  generalAverage: 14.5,
  rank: "2",
  classSize: 30,
  appreciation: "Bien",
  councilValidated: true,
  annual: null,
  vieScolaire: { absences: 1, lates: 0, excused: 1, incidents: 0 },
  ...overrides,
});

describe("bulletinDocId", () => {
  it("compose élève et période", () => {
    expect(bulletinDocId("stu1", "per1")).toBe("stu1:per1");
  });
});

describe("computeBulletinHash", () => {
  it("est stable quand seules les données volatiles changent", () => {
    const a = computeBulletinHash("stu1", "per1", bulletinSealPayload(bulletin() as never));
    const b = computeBulletinHash("stu1", "per1", bulletinSealPayload(bulletin({ generatedAt: "2027-01-01T00:00:00.000Z" }) as never));
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("change quand une note change", () => {
    const base = computeBulletinHash("stu1", "per1", bulletinSealPayload(bulletin() as never));
    const changed = bulletin();
    (changed.subjects[0].grades[0] as { value: number }).value = 15;
    expect(computeBulletinHash("stu1", "per1", bulletinSealPayload(changed as never))).not.toBe(base);
  });

  it("change quand la moyenne, le rang ou l'appréciation change", () => {
    const base = computeBulletinHash("stu1", "per1", bulletinSealPayload(bulletin() as never));
    for (const o of [{ generalAverage: 14.6 }, { rank: "3" }, { appreciation: "Passable" }]) {
      expect(computeBulletinHash("stu1", "per1", bulletinSealPayload(bulletin(o) as never))).not.toBe(base);
    }
  });

  it("dépend de l'élève et de la période", () => {
    const p = bulletinSealPayload(bulletin() as never);
    expect(computeBulletinHash("stu1", "per1", p)).not.toBe(computeBulletinHash("stu2", "per1", p));
    expect(computeBulletinHash("stu1", "per1", p)).not.toBe(computeBulletinHash("stu1", "per2", p));
  });
});

describe("jeton de vérification", () => {
  it("fait l'aller-retour", () => {
    const token = signVerificationToken("sig123", ENV);
    expect(parseVerificationToken(token, ENV)).toBe("sig123");
  });

  it("refuse un jeton falsifié ou tronqué", () => {
    const token = signVerificationToken("sig123", ENV);
    const [id, mac] = token.split(".");
    expect(parseVerificationToken(`sig124.${mac}`, ENV)).toBeNull();
    expect(parseVerificationToken(`${id}.${mac.slice(0, -2)}`, ENV)).toBeNull();
    expect(parseVerificationToken("", ENV)).toBeNull();
    expect(parseVerificationToken("pas-un-jeton", ENV)).toBeNull();
    expect(parseVerificationToken("sig123.", ENV)).toBeNull();
  });

  it("refuse un jeton signé avec une autre clé", () => {
    const token = signVerificationToken("sig123", ENV);
    expect(parseVerificationToken(token, { NEXTAUTH_SECRET: "b".repeat(40) })).toBeNull();
  });

  it("ne contient que l'identifiant de signature et sa marque", () => {
    expect(signVerificationToken("sig123", ENV)).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });
});
