import { describe, it, expect } from "vitest";
import {
  bulletinSealPayload,
  computeBulletinHash,
  bulletinDocId,
  signVerificationToken,
  parseVerificationToken,
} from "@/lib/bulletins/seal";
import { bulletinSealPayloadV1 } from "@/lib/bulletins/seal-v1";
import { hashForVersion } from "@/lib/bulletins/seal-hashes";

const ENV = { NEXTAUTH_SECRET: "a".repeat(40) } as Record<string, string | undefined>;

const bulletin = (overrides: Record<string, unknown> = {}) => ({
  student: { firstName: "Awa", lastName: "Dossou", matricule: "BJ-1" },
  class: { name: "5ème A", cycle: "SECONDARY_COLLEGE" },
  academicYear: "2026-2027",
  period: "Trimestre 1",
  generatedAt: "2026-12-01T10:00:00.000Z",
  subjects: [
    { subjectId: "m", subjectName: "Maths", coefficient: 3, average: 14.5, interroAverage: 13, devoir1: 14, devoir2: 15, devoirCount: 2, appreciation: "Bien", classAverage: 11 },
  ],
  generalAverage: 14.5,
  rank: "2",
  classSize: 30,
  appreciation: "Bien",
  councilValidated: true,
  councilDecision: "Passage",
  annual: null,
  vieScolaire: { absences: 1, lates: 0, excused: 1, incidents: 0 },
  ...overrides,
});

describe("bulletinDocId", () => {
  it("compose élève et période", () => {
    expect(bulletinDocId("stu1", "per1")).toBe("stu1:per1");
  });
});

const hashOf = (b: ReturnType<typeof bulletin>) => computeBulletinHash("stu1", "per1", bulletinSealPayload(b as never));

describe("computeBulletinHash", () => {
  it("est stable quand seules les données volatiles changent", () => {
    const a = hashOf(bulletin());
    expect(hashOf(bulletin({ generatedAt: "2027-01-01T00:00:00.000Z" }))).toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("change quand un nombre imprimé change (devoir, MI, moyenne, rang, effectif, annuelle)", () => {
    const base = hashOf(bulletin());
    const subject = (patch: Record<string, unknown>) => ({ subjects: [{ ...bulletin().subjects[0], ...patch }] });
    for (const o of [
      subject({ devoir2: 16 }),
      subject({ devoir1: 13 }),
      subject({ interroAverage: 12 }),
      subject({ average: 14.6 }),
      subject({ coefficient: 4 }),
      { generalAverage: 14.6 },
      { rank: "3" },
      { classSize: 31 },
      { annual: { average: 13, isProvisional: false, rank: 1 } },
    ]) {
      expect(hashOf(bulletin(o)), JSON.stringify(o)).not.toBe(base);
    }
  });

  it("ne change PAS pour ce qui n'est plus imprimé (appréciations, décision du conseil, vie scolaire, moyenne de classe)", () => {
    const base = hashOf(bulletin());
    const subject = (patch: Record<string, unknown>) => ({ subjects: [{ ...bulletin().subjects[0], ...patch }] });
    for (const o of [
      { appreciation: "Passable" },
      { councilDecision: "Redoublement" },
      { vieScolaire: { absences: 9, lates: 4, excused: 0, incidents: 3 } },
      subject({ appreciation: "Faible", classAverage: 8 }),
    ]) {
      expect(hashOf(bulletin(o)), JSON.stringify(o)).toBe(base);
    }
  });

  it("change quand un texte imprimé change : nom, prénoms, matricule, classe, période, année, nom d'une matière", () => {
    const base = hashOf(bulletin());
    const subject = (patch: Record<string, unknown>) => ({ subjects: [{ ...bulletin().subjects[0], ...patch }] });
    for (const o of [
      { student: { ...bulletin().student, lastName: "Dossou-Yovo" } },
      { student: { ...bulletin().student, firstName: "Awa-Marie" } },
      { student: { ...bulletin().student, matricule: "BJ-2" } },
      { class: { name: "5ème B", cycle: "SECONDARY_COLLEGE" } },
      { period: "Trimestre 2" },
      { academicYear: "2027-2028" },
      subject({ subjectName: "Mathématiques" }),
    ]) {
      expect(hashOf(bulletin(o)), JSON.stringify(o)).not.toBe(base);
    }
  });

  it("le modèle utilisé est scellé : un autre modèle (ou une mise en page modifiée) change l'empreinte v2, pas la v1", () => {
    const b = bulletin();
    const standard = computeBulletinHash("stu1", "per1", bulletinSealPayload(b as never, "standard"));
    const model = computeBulletinHash("stu1", "per1", bulletinSealPayload(b as never, "tpl1:aaaa"));
    const moved = computeBulletinHash("stu1", "per1", bulletinSealPayload(b as never, "tpl1:bbbb"));
    expect(new Set([standard, model, moved]).size).toBe(3);
    // v1 : ancien contenu (appréciations, vie scolaire…), indépendant du modèle
    const v1 = computeBulletinHash("stu1", "per1", bulletinSealPayloadV1(b as never) as never);
    expect(v1).toBe(computeBulletinHash("stu1", "per1", bulletinSealPayloadV1(bulletin() as never) as never));
    expect(computeBulletinHash("stu1", "per1", bulletinSealPayloadV1(bulletin({ appreciation: "Autre" }) as never) as never)).not.toBe(v1);
    expect(hashForVersion({ v1: "un", v2: "deux" }, 1)).toBe("un");
    expect(hashForVersion({ v1: "un", v2: "deux" }, 2)).toBe("deux");
    expect(hashForVersion({ v1: "un", v2: "deux" }, undefined)).toBe("un");
  });

  it("au primaire, MI et devoirs ne sont pas imprimés donc pas scellés", () => {
    const primary = (patch: Record<string, unknown>) => bulletin({ class: { name: "CM2", cycle: "PRIMARY" }, subjects: [{ ...bulletin().subjects[0], ...patch }] });
    expect(hashOf(primary({ interroAverage: 1, devoir1: 2, devoir2: 3 }))).toBe(hashOf(primary({})));
    expect(hashOf(primary({ average: 9 }))).not.toBe(hashOf(primary({})));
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
