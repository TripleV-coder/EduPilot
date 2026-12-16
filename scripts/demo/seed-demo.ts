/**
 * Environnement de démonstration EduPilot (phase 07 de la reprise).
 *
 *   DATABASE_URL=<base jetable marquée edupilot:disposable> node scripts/demo/seed-demo.mjs
 *
 * Reconstruit tout à chaque lancement (relançable, idempotent) sur une base JETABLE seulement :
 * port 5432 refusé, marqueur `edupilot:disposable` et nom de démonstration exigés. Aucune personne
 * réelle : prénoms et noms béninois combinés d'une liste fixe, téléphones dans la plage non
 * attribuée « 00 », e-mails en .invalid. Le produit (src/) n'est jamais modifié.
 *
 * La date du jour est celle du lancement : relancer le script avant un tournage remet les
 * présences du jour et les quatre semaines d'appel à jour.
 */
import { Prisma } from "@prisma/client";
import bcrypt from "bcrypt";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { prisma } from "@/lib/prisma";
import { ALL_MODULE_IDS } from "@/lib/modules/catalog";
import { CONSENT_CHILD_DATA, CONSENT_TERMS, LEGAL_TERMS_VERSION } from "@/lib/security/consent-defaults";
import { createTemplate, updateTemplate, confirmTemplate } from "@/lib/bulletins/model/service";
import { saveAsset } from "@/lib/bulletins/settings";
import { loadBulletinStudent, buildBulletinFrom } from "@/lib/bulletins/build-bulletin";
import { syncAllStudentsForSchool } from "@/lib/services/analytics-sync";
import { buildTemplatePdf } from "../../tests/helpers/bulletin-fixtures";
import { Frac, beninSubjectAverage, generalAverage, competitionRank, type OGrade } from "../../tests/precision/oracle";

const DEMO_PASSWORD = "DemoEduPilot!2026";
const DEMO_DOMAIN = "demo.edupilot.invalid";
/** Nom visible sur chaque écran (règle de la phase 07). */
const DEMO_NAME = "École de démonstration EduPilot";

/** Aujourd'hui à 9 h (UTC), borné au deuxième trimestre pour que T1 reste clos et T2 en cours. */
function demoToday(): Date {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9));
  const min = new Date("2026-12-14T09:00:00.000Z");
  const max = new Date("2027-03-12T09:00:00.000Z");
  return today < min ? min : today > max ? max : today;
}
const DEMO_TODAY = demoToday();
const PASSWORD_CHANGED_AT = new Date("2026-06-01T08:00:00.000Z");
const YEAR_START = new Date("2026-09-14T08:00:00.000Z");
const YEAR_END = new Date("2027-06-30T08:00:00.000Z");
const T1_START = new Date("2026-09-14T08:00:00.000Z");
const T1_END = new Date("2026-12-04T08:00:00.000Z");
const T2_START = new Date("2026-12-07T08:00:00.000Z");
const T2_END = new Date("2027-03-12T08:00:00.000Z");
const T3_START = new Date("2027-03-22T08:00:00.000Z");
const T3_END = new Date("2027-06-30T08:00:00.000Z");

function dateUTC(year: number, month: number, day: number, hour = 8): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, 0, 0, 0));
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(0xed0b12026);
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

function schoolDays(start: Date, end: Date): Date[] {
  const days: Date[] = [];
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const weekDay = d.getUTCDay();
    if (weekDay !== 0 && weekDay !== 6) days.push(new Date(d));
  }
  return days;
}

/** Niveau propre à chaque élève, de 7 à 17 (les enfants du parent de démonstration dans la moyenne). */
function studentLevel(draftIndex: number): number {
  return 7 + ((draftIndex * 37 + 53) % 101) / 10;
}

/** PNG RGBA minimal (zlib de Node), pour dessiner la signature et le cachet sans dépendance. */
function encodePng(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8 bits par canal
  header[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4);
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), row + 1 + x * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Paraphe dessiné (courbe), encre bleu nuit sur fond transparent. */
function signatureImage(): Buffer {
  const width = 360;
  const height = 120;
  const ink: [number, number, number, number] = [23, 37, 84, 255];
  const points: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.0005) {
    const x = 20 + t * 320;
    const y = 62 + 26 * Math.sin(t * Math.PI * 5) * (1 - t * 0.5) - 14 * Math.sin(t * Math.PI * 13) * t;
    points.push([x, y]);
  }
  for (let t = 0; t <= 1; t += 0.001) points.push([60 + t * 260, 98 - 6 * t]);
  const near = new Set<number>();
  for (const [px, py] of points) {
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) near.add(Math.round(py + dy) * width + Math.round(px + dx));
  }
  return encodePng(width, height, (x, y) => (near.has(y * width + x) ? ink : [0, 0, 0, 0]));
}

/** Cachet rond (deux anneaux et une étoile), bleu, sur fond transparent. */
function stampImage(): Buffer {
  const size = 200;
  const c = size / 2;
  const blue: [number, number, number, number] = [29, 78, 216, 230];
  return encodePng(size, size, (x, y) => {
    const r = Math.hypot(x - c, y - c);
    const angle = Math.atan2(y - c, x - c);
    const star = 28 + 14 * Math.cos(5 * angle);
    return (r > 88 && r < 96) || (r > 70 && r < 74) || r < star ? blue : [0, 0, 0, 0];
  });
}

function assertDemoDatabase(url: string | undefined): void {
  if (!url) throw new Error("DATABASE_URL est requis.");
  const parsed = new URL(url);
  if (parsed.port === "5432") throw new Error("Refus : le port 5432 est la base réelle.");
  if (/prod|production|main|master/i.test(parsed.pathname)) throw new Error("Refus : le nom de la base évoque la production.");
}

async function assertDisposableDatabase(): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ database_name: string; comment: string | null }>>`
    SELECT current_database() AS database_name, shobj_description(oid, 'pg_database') AS comment
    FROM pg_database
    WHERE datname = current_database()
  `;
  const row = rows[0];
  if (!row) throw new Error("Base introuvable.");
  if (!row.comment?.includes("edupilot:disposable")) {
    throw new Error(`Refus : la base « ${row.database_name} » n'est pas marquée jetable (edupilot:disposable).`);
  }
  if (!/(demo|test|e2e|quality|recette|fresh)/i.test(row.database_name)) {
    throw new Error(`Refus : la base « ${row.database_name} » ne porte pas un nom de démonstration.`);
  }
}

async function truncatePublicTables(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

const MALE_NAMES = [
  "Koffi", "Arnaud", "Boris", "Cédric", "Désiré", "Éric", "Fabrice", "Gaël", "Hervé", "Ismaël",
  "Joël", "Kevin", "Loïc", "Marius", "Nicolas", "Olivier", "Pascal", "Rodrigue", "Serge", "Thierry",
  "Ulrich", "Victor", "Wilfried", "Yves", "Abel", "Bruno", "Cyrille", "Damien", "Elias", "Franck",
] as const;

const FEMALE_NAMES = [
  "Aïcha", "Bénédicte", "Clarisse", "Dorcas", "Esther", "Fatou", "Grâce", "Hortense", "Irène", "Joséphine",
  "Khadija", "Léonie", "Mireille", "Nadège", "Olga", "Pauline", "Rolande", "Sandrine", "Thérèse", "Ursule",
  "Véronique", "Yasmine", "Zoé", "Adjoa", "Béatrice", "Carine", "Diane", "Edwige", "Félicité", "Gisèle",
] as const;

const LAST_NAMES = [
  "Agbossou", "Dossou", "Hounkpatin", "Zinsou", "Chabi", "Togan", "Sossou", "Gandonou", "Houngbédji", "Ahouandjinou",
  "Kpodo", "Akakpo", "Bocco", "Djossou", "Fassinou", "Hounnou", "Lokossou", "Mensah", "Noudéhouénou", "Sèwanou",
  "Tossou", "Vodounon", "Yéhouénou", "Adjovi", "Bio", "Dansou", "Ezin", "Gbaguidi", "Hounsa", "Idohou",
] as const;

type SchoolSpec = {
  key: "SEC" | "PRI";
  code: string;
  name: string;
  level: "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE";
  offeredLevels: Array<"PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE">;
  levels: Array<{ code: string; name: string; level: "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE"; sequence: number }>;
};

type ClassSpec = {
  key: string;
  schoolKey: "SEC" | "PRI";
  levelCode: string;
  name: string;
  count: number;
  mainTeacherCode: string;
  series: string | null;
};

type SubjectSpec = { code: string; name: string; coefficient: number; category: string };

const SCHOOL_SPECS: SchoolSpec[] = [
  {
    key: "SEC",
    code: "DEMO-SEC",
    name: `${DEMO_NAME} — Collège et lycée`,
    level: "SECONDARY_LYCEE",
    offeredLevels: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"],
    levels: [
      { code: "6EME", name: "6ème", level: "SECONDARY_COLLEGE", sequence: 1 },
      { code: "2NDE", name: "2nde", level: "SECONDARY_LYCEE", sequence: 2 },
      { code: "1ERE", name: "1ère", level: "SECONDARY_LYCEE", sequence: 3 },
      { code: "TLE", name: "Tle", level: "SECONDARY_LYCEE", sequence: 4 },
    ],
  },
  {
    key: "PRI",
    code: "DEMO-PRI",
    name: `${DEMO_NAME} — Primaire`,
    level: "PRIMARY",
    offeredLevels: ["PRIMARY"],
    levels: [
      { code: "CM1", name: "CM1", level: "PRIMARY", sequence: 1 },
      { code: "CM2", name: "CM2", level: "PRIMARY", sequence: 2 },
    ],
  },
];

const CLASS_SPECS: ClassSpec[] = [
  { key: "6EME-A", schoolKey: "SEC", levelCode: "6EME", name: "6ème A", count: 36, mainTeacherCode: "FR", series: null },
  { key: "2NDE-A1", schoolKey: "SEC", levelCode: "2NDE", name: "2nde A1", count: 34, mainTeacherCode: "MATH", series: "A1" },
  { key: "1ERE-C", schoolKey: "SEC", levelCode: "1ERE", name: "1ère C", count: 31, mainTeacherCode: "PC", series: "C" },
  { key: "TLE-D", schoolKey: "SEC", levelCode: "TLE", name: "Tle D", count: 38, mainTeacherCode: "PHILO", series: "D" },
  { key: "CM1-A", schoolKey: "PRI", levelCode: "CM1", name: "CM1 A", count: 40, mainTeacherCode: "CM1", series: null },
  { key: "CM2-A", schoolKey: "PRI", levelCode: "CM2", name: "CM2 A", count: 33, mainTeacherCode: "CM2", series: null },
];

const SECONDARY_SUBJECTS: SubjectSpec[] = [
  { code: "FR", name: "Français", coefficient: 4, category: "Littéraire" },
  { code: "MATH", name: "Mathématiques", coefficient: 4, category: "Scientifique" },
  { code: "PC", name: "Physique-Chimie", coefficient: 3, category: "Scientifique" },
  { code: "SVT", name: "Sciences de la Vie et de la Terre", coefficient: 2, category: "Scientifique" },
  { code: "ANG", name: "Anglais", coefficient: 2, category: "Langues" },
  { code: "HG", name: "Histoire-Géographie", coefficient: 2, category: "Sciences humaines" },
  { code: "ECM", name: "Éducation civique et morale", coefficient: 1, category: "Sciences humaines" },
  { code: "EPS", name: "Éducation physique et sportive", coefficient: 1, category: "Sport" },
  { code: "INFO", name: "Informatique", coefficient: 1, category: "Scientifique" },
  { code: "PHILO", name: "Philosophie", coefficient: 2, category: "Littéraire" },
];

const PRIMARY_SUBJECTS: SubjectSpec[] = [
  { code: "FR", name: "Français", coefficient: 3, category: "Littéraire" },
  { code: "MATH", name: "Mathématiques", coefficient: 3, category: "Scientifique" },
  { code: "EM", name: "Étude du milieu", coefficient: 2, category: "Sciences humaines" },
  { code: "HG", name: "Histoire-Géographie", coefficient: 2, category: "Sciences humaines" },
  { code: "ANG", name: "Anglais", coefficient: 2, category: "Langues" },
  { code: "EPS", name: "Éducation physique et sportive", coefficient: 1, category: "Sport" },
  { code: "ART", name: "Arts plastiques", coefficient: 1, category: "Arts" },
];

const COEFFICIENTS: Record<string, Record<string, number>> = {
  "6EME": { FR: 4, MATH: 4, PC: 2, SVT: 2, ANG: 3, HG: 2, ECM: 1, EPS: 2, INFO: 1 },
  "2NDE": { FR: 4, MATH: 4, PC: 3, SVT: 3, ANG: 3, HG: 2, ECM: 1, EPS: 2, INFO: 1 },
  "1ERE": { FR: 4, MATH: 4, PC: 3, SVT: 3, ANG: 3, HG: 2, PHILO: 2, ECM: 1, EPS: 2, INFO: 1 },
  "TLE": { FR: 4, MATH: 4, PC: 3, SVT: 3, ANG: 3, HG: 2, PHILO: 2, ECM: 1, EPS: 2, INFO: 1 },
  "CM1": { FR: 3, MATH: 3, EM: 2, HG: 2, ANG: 2, EPS: 1, ART: 1 },
  "CM2": { FR: 3, MATH: 3, EM: 2, HG: 2, ANG: 2, EPS: 1, ART: 1 },
};

type TeacherSpec = { code: string; email: string; firstName: string; lastName: string; specialization: string; schoolKey: "SEC" | "PRI" };

const TEACHERS: TeacherSpec[] = [
  { code: "FR", email: "prof.demo", firstName: "Pierre", lastName: "Hounkpatin", specialization: "Français", schoolKey: "SEC" },
  { code: "MATH", email: "prof.math", firstName: "Clarisse", lastName: "Zinsou", specialization: "Mathématiques", schoolKey: "SEC" },
  { code: "PC", email: "prof.pc", firstName: "Boris", lastName: "Sossou", specialization: "Physique-Chimie", schoolKey: "SEC" },
  { code: "SVT", email: "prof.svt", firstName: "Esther", lastName: "Gandonou", specialization: "Sciences de la Vie et de la Terre", schoolKey: "SEC" },
  { code: "ANG", email: "prof.ang", firstName: "Loïc", lastName: "Mensah", specialization: "Anglais", schoolKey: "SEC" },
  { code: "HG", email: "prof.hg", firstName: "Nadège", lastName: "Houngbédji", specialization: "Histoire-Géographie", schoolKey: "SEC" },
  { code: "ECM", email: "prof.ecm", firstName: "Serge", lastName: "Tossou", specialization: "Éducation civique et morale", schoolKey: "SEC" },
  { code: "EPS", email: "prof.eps", firstName: "Marius", lastName: "Kpodo", specialization: "Éducation physique et sportive", schoolKey: "SEC" },
  { code: "INFO", email: "prof.info", firstName: "Yasmine", lastName: "Bio", specialization: "Informatique", schoolKey: "SEC" },
  { code: "PHILO", email: "prof.philo", firstName: "Pascal", lastName: "Vodounon", specialization: "Philosophie", schoolKey: "SEC" },
  { code: "CM1", email: "prof.cm1", firstName: "Odile", lastName: "Kpodo", specialization: "Polyvalent", schoolKey: "PRI" },
  { code: "CM2", email: "prof.cm2", firstName: "Marcel", lastName: "Dossou", specialization: "Polyvalent", schoolKey: "PRI" },
];

type StudentRecord = {
  draftIndex: number;
  email: string;
  firstName: string;
  lastName: string;
  gender: "MALE" | "FEMALE";
  schoolKey: "SEC" | "PRI";
  schoolId: string;
  classId: string;
  classKey: string;
  levelCode: string;
  indexInClass: number;
  isDemoChild: boolean;
  isDemoStudentAccount: boolean;
  userIndexInCreateMany: number;
  profileId: string;
  userId: string;
  parentUserId: string | null;
};

async function main(): Promise<void> {
  const startedAt = Date.now();
  assertDemoDatabase(process.env.DATABASE_URL);
  await assertDisposableDatabase();

  console.log("1/18 Nettoyage des tables");
  await truncatePublicTables();

  const password = await bcrypt.hash(DEMO_PASSWORD, 4);

  console.log("2/18 Abonnement, organisation et écoles");
  const plan = await prisma.subscriptionPlan.create({
    data: {
      name: "Groupe",
      code: "GROUPE",
      description: "Offre réseau multi-écoles pour la démonstration.",
      maxStudents: 2500,
      maxTeachers: 150,
      maxStorageGB: 100,
      features: ["Multi-écoles", "Bulletins officiels", "Finance", "Communication"],
      priceMonthly: 0,
      priceYearly: 0,
      isFeatured: true,
      priceOnRequest: true,
    },
  });

  const organization = await prisma.organization.create({
    data: {
      name: "Réseau de démonstration EduPilot",
      code: "DEMO-EDUPILOT",
      description: "Réseau de démonstration composé d'un collège-lycée et d'une école primaire.",
    },
  });

  const schoolByKey = new Map<"SEC" | "PRI", Awaited<ReturnType<typeof prisma.school.create>>>();
  for (const spec of SCHOOL_SPECS) {
    const school = await prisma.school.create({
      data: {
        organizationId: organization.id,
        name: spec.name,
        code: spec.code,
        type: "PRIVATE",
        level: spec.level,
        offeredLevels: spec.offeredLevels,
        enabledModules: [...ALL_MODULE_IDS],
        // Deux écoles distinctes du même réseau (pas une annexe : la direction d'un site principal
        // voit ses annexes). Seul le responsable du réseau voit les deux.
        siteType: "MAIN",
        address: spec.key === "SEC" ? "Quartier Fidjrossè, Cotonou" : "Quartier Fidjrossè, Cotonou",
        city: "Cotonou",
        region: "Littoral",
        phone: spec.key === "SEC" ? "+229 00 00 00 01" : "+229 00 00 00 02",
        email: spec.key === "SEC" ? "contact@demo.edupilot.invalid" : "primaire@demo.edupilot.invalid",
        emailDomain: DEMO_DOMAIN,
        motto: spec.key === "SEC" ? "Travail, discipline, réussite" : "Apprendre avec confiance",
        mempCode: spec.code,
        primaryColor: spec.key === "SEC" ? "#1D4ED8" : "#0F766E",
        isPublic: true,
        publicDescription:
          spec.key === "SEC"
            ? "Collège et lycée de démonstration : sixième à terminale, séries A1, C et D."
            : "École primaire de démonstration : CM1 et CM2.",
        publicPhone: spec.key === "SEC" ? "+229 00 00 00 01" : "+229 00 00 00 02",
        planId: plan.id,
        subscriptionStatus: "ACTIVE",
        trialEndsAt: addDays(DEMO_TODAY, 365),
        subscriptionPeriodEndsAt: addDays(DEMO_TODAY, 365),
      },
    });
    schoolByKey.set(spec.key, school);
    await prisma.academicConfig.create({
      data: { schoolId: school.id, periodType: "TRIMESTER", periodsCount: 3, maxGrade: 20, passingGrade: 10 },
    });
  }

  const secondary = schoolByKey.get("SEC")!;
  const primary = schoolByKey.get("PRI")!;

  console.log("3/18 Année scolaire et périodes");
  const yearBySchool = new Map<string, Awaited<ReturnType<typeof prisma.academicYear.create>>>();
  const periodsBySchool = new Map<string, Map<number, Awaited<ReturnType<typeof prisma.period.create>>>>();
  for (const school of [secondary, primary]) {
    const year = await prisma.academicYear.create({
      data: {
        schoolId: school.id,
        name: "2026-2027",
        startDate: YEAR_START,
        endDate: YEAR_END,
        isCurrent: true,
        status: "ACTIVE",
      },
    });
    yearBySchool.set(school.id, year);
    const periodMap = new Map<number, Awaited<ReturnType<typeof prisma.period.create>>>();
    for (const periodSpec of [
      { name: "Trimestre 1", sequence: 1, startDate: T1_START, endDate: T1_END },
      { name: "Trimestre 2", sequence: 2, startDate: T2_START, endDate: T2_END },
      { name: "Trimestre 3", sequence: 3, startDate: T3_START, endDate: T3_END },
    ]) {
      const period = await prisma.period.create({ data: { academicYearId: year.id, type: "TRIMESTER", ...periodSpec } });
      periodMap.set(periodSpec.sequence, period);
    }
    periodsBySchool.set(school.id, periodMap);
  }

  console.log("4/18 Comptes de démonstration");
  const account = async (
    email: string,
    firstName: string,
    lastName: string,
    role: Prisma.UserCreateManyInput["role"],
    schoolId: string | null,
    roles: Prisma.UserCreateManyInput["role"][] = [role],
  ) => prisma.user.create({
    data: {
      email: `${email}@${DEMO_DOMAIN}`,
      password,
      firstName,
      lastName,
      phone: "+229 00 00 00 00",
      role,
      roles,
      schoolId,
      emailVerified: DEMO_TODAY,
      passwordChangedAt: PASSWORD_CHANGED_AT,
      mustChangePassword: false,
    },
  });

  const superAdmin = await account("super.demo", "Sylvie", "Kora", "SUPER_ADMIN", null);
  const networkAdmin = await account("reseau.demo", "Rachid", "Bello", "NETWORK_ADMIN", secondary.id, ["NETWORK_ADMIN", "SCHOOL_ADMIN"]);
  const schoolAdmin = await account("direction.demo", "Aline", "Adjovi", "SCHOOL_ADMIN", secondary.id);
  const director = await account("directeur.demo", "Gaston", "Ahouandjinou", "DIRECTOR", secondary.id);
  const accountant = await account("comptable.demo", "Félicité", "Dansou", "ACCOUNTANT", secondary.id);
  const staff = await account("vie-scolaire.demo", "Rodrigue", "Akakpo", "STAFF", secondary.id);

  await prisma.organizationMembership.create({
    data: { organizationId: organization.id, userId: networkAdmin.id, title: "Directeur du réseau", isOwner: true, canManageSites: true },
  });

  console.log("5/18 Niveaux et classes");
  const levelByKey = new Map<string, string>();
  const classByKey = new Map<string, Awaited<ReturnType<typeof prisma.class.create>>>();
  for (const schoolSpec of SCHOOL_SPECS) {
    const school = schoolByKey.get(schoolSpec.key)!;
    const rows: Prisma.ClassLevelCreateManyInput[] = schoolSpec.levels.map((level) => ({
      schoolId: school.id,
      name: level.name,
      code: level.code,
      level: level.level,
      sequence: level.sequence,
    }));
    const created = await prisma.classLevel.createManyAndReturn({ data: rows });
    for (const level of created) levelByKey.set(`${schoolSpec.key}:${level.code}`, level.id);
  }

  for (const spec of CLASS_SPECS) {
    const school = schoolByKey.get(spec.schoolKey)!;
    const levelId = levelByKey.get(`${spec.schoolKey}:${spec.levelCode}`)!;
    const created = await prisma.class.create({
      data: { schoolId: school.id, classLevelId: levelId, name: spec.name, capacity: spec.count + 5 },
    });
    classByKey.set(spec.key, created);
  }

  console.log("6/18 Enseignants et affectations");
  const teacherUserRows: Prisma.UserCreateManyInput[] = TEACHERS.map((t) => ({
    email: `${t.email}@${DEMO_DOMAIN}`,
    password,
    firstName: t.firstName,
    lastName: t.lastName,
    phone: "+229 00 00 00 10",
    role: "TEACHER",
    roles: ["TEACHER"],
    schoolId: schoolByKey.get(t.schoolKey)!.id,
    emailVerified: DEMO_TODAY,
    passwordChangedAt: PASSWORD_CHANGED_AT,
    mustChangePassword: false,
  }));
  const teacherUsers = await prisma.user.createManyAndReturn({ data: teacherUserRows });
  const teacherUserByEmail = new Map(teacherUsers.map((u) => [u.email, u]));

  const teacherProfileRows: Prisma.TeacherProfileCreateManyInput[] = TEACHERS.map((t, i) => ({
    userId: teacherUserByEmail.get(`${t.email}@${DEMO_DOMAIN}`)!.id,
    schoolId: schoolByKey.get(t.schoolKey)!.id,
    matricule: `ENS-${t.schoolKey}-${String(i + 1).padStart(2, "0")}`,
    specialization: t.specialization,
    hireDate: dateUTC(2020, 9, 1),
  }));
  const teacherProfiles = await prisma.teacherProfile.createManyAndReturn({ data: teacherProfileRows });
  const profileByUserId = new Map(teacherProfiles.map((p) => [p.userId, p]));
  const teacherByCode = new Map<string, { userId: string; profileId: string; schoolId: string; firstName: string; lastName: string }>();
  for (const t of TEACHERS) {
    const user = teacherUserByEmail.get(`${t.email}@${DEMO_DOMAIN}`)!;
    const profile = profileByUserId.get(user.id)!;
    teacherByCode.set(t.code, {
      userId: user.id,
      profileId: profile.id,
      schoolId: profile.schoolId,
      firstName: user.firstName,
      lastName: user.lastName,
    });
  }

  const assignmentRows: Prisma.TeacherSchoolAssignmentCreateManyInput[] = TEACHERS.map((t) => {
    const teacher = teacherByCode.get(t.code)!;
    return {
      teacherId: teacher.profileId,
      userId: teacher.userId,
      schoolId: teacher.schoolId,
      status: "ACTIVE",
      isPrimary: true,
      startDate: dateUTC(2020, 9, 1),
    };
  });
  await prisma.teacherSchoolAssignment.createMany({ data: assignmentRows });

  console.log("7/18 Matières et coefficients");
  const subjectsBySchool = new Map<string, SubjectSpec[]>();
  const subjectByKey = new Map<string, { id: string; name: string; code: string }>();
  for (const schoolSpec of SCHOOL_SPECS) {
    const school = schoolByKey.get(schoolSpec.key)!;
    const specs = schoolSpec.key === "SEC" ? SECONDARY_SUBJECTS : PRIMARY_SUBJECTS;
    subjectsBySchool.set(school.id, specs);
    const rows: Prisma.SubjectCreateManyInput[] = specs.map((subject) => ({
      schoolId: school.id,
      name: subject.name,
      code: subject.code,
      category: subject.category,
      coefficient: subject.coefficient,
    }));
    const created = await prisma.subject.createManyAndReturn({ data: rows });
    for (const subject of created) subjectByKey.set(`${schoolSpec.key}:${subject.code}`, subject);
  }

  const classSubjectByKey = new Map<string, { id: string; subjectId: string; coefficient: number }>();
  const classSubjectsByClass = new Map<string, Array<{ id: string; subjectId: string; subjectName: string; coefficient: number }>>();
  for (const spec of CLASS_SPECS) {
    const cls = classByKey.get(spec.key)!;
    const schoolSpec = spec.schoolKey === "SEC" ? secondary : primary;
    const schoolSubjectsKey = spec.schoolKey === "SEC" ? "SEC" : "PRI";
    const allSubjects = subjectsBySchool.get(schoolSpec.id)!;
    const allowed = allSubjects.filter((s) => (spec.levelCode === "1ERE" || spec.levelCode === "TLE" ? true : s.code !== "PHILO"));
    const coefMap = COEFFICIENTS[spec.levelCode]!;
    const rows: Prisma.ClassSubjectCreateManyInput[] = allowed.map((subject) => {
      const teacherCode = spec.schoolKey === "PRI" ? spec.mainTeacherCode : subject.code;
      const teacher = teacherByCode.get(teacherCode)!;
      return {
        classId: cls.id,
        subjectId: subjectByKey.get(`${schoolSubjectsKey}:${subject.code}`)!.id,
        teacherId: teacher.profileId,
        coefficient: coefMap[subject.code] ?? 1,
        weeklyHours: spec.schoolKey === "PRI" ? 2 : Math.max(2, Math.min(5, coefMap[subject.code] ?? 2)),
      };
    });
    const created = await prisma.classSubject.createManyAndReturn({ data: rows });
    const list = created.map((cs) => {
      const subject = allSubjects.find((s) => subjectByKey.get(`${schoolSubjectsKey}:${s.code}`)!.id === cs.subjectId)!;
      classSubjectByKey.set(`${spec.key}:${subject.code}`, { id: cs.id, subjectId: cs.subjectId, coefficient: Number(cs.coefficient) });
      return { id: cs.id, subjectId: cs.subjectId, subjectName: subject.name, coefficient: Number(cs.coefficient) };
    });
    classSubjectsByClass.set(spec.key, list);
    await prisma.class.update({
      where: { id: cls.id },
      data: { mainTeacherId: teacherByCode.get(spec.mainTeacherCode)!.profileId },
    });
  }

  console.log("8/18 Emplois du temps et disponibilités");
  const scheduleRows: Prisma.ScheduleCreateManyInput[] = [];
  const slots = [
    { start: "08:00", end: "10:05" },
    { start: "10:15", end: "12:15" },
    { start: "15:00", end: "17:00" },
  ];
  for (const spec of CLASS_SPECS) {
    const cls = classByKey.get(spec.key)!;
    const subjects = classSubjectsByClass.get(spec.key)!;
    for (let day = 1; day <= 5; day++) {
      for (let slot = 0; slot < slots.length; slot++) {
        const cs = subjects[(day * 3 + slot) % subjects.length];
        scheduleRows.push({
          classId: cls.id,
          classSubjectId: cs.id,
          dayOfWeek: day,
          startTime: slots[slot].start,
          endTime: slots[slot].end,
          room: `Salle ${CLASS_SPECS.findIndex((c) => c.key === spec.key) + 1}`,
        });
      }
    }
  }
  await prisma.schedule.createMany({ data: scheduleRows });

  const availabilityRows: Prisma.TeacherAvailabilityCreateManyInput[] = [];
  for (const teacher of teacherByCode.values()) {
    for (let day = 1; day <= 5; day++) {
      availabilityRows.push({ teacherId: teacher.profileId, dayOfWeek: day, startTime: "07:30", endTime: "17:00", isActive: true });
    }
  }
  await prisma.teacherAvailability.createMany({ data: availabilityRows });

  console.log("9/18 Élèves, profils et inscriptions");
  const schoolCodeByKey = new Map<"SEC" | "PRI", string>([["SEC", secondary.code], ["PRI", primary.code]]);
  const drafts: Array<{
    draftIndex: number;
    email: string;
    firstName: string;
    lastName: string;
    gender: "MALE" | "FEMALE";
    schoolKey: "SEC" | "PRI";
    schoolId: string;
    classId: string;
    classKey: string;
    levelCode: string;
    indexInClass: number;
    isDemoChild: boolean;
    isDemoStudentAccount: boolean;
    birthDate: Date;
    birthPlace: string;
    address: string;
  }> = [];

  let globalIndex = 0;
  for (const [classIndex, spec] of CLASS_SPECS.entries()) {
    const cls = classByKey.get(spec.key)!;
    const school = schoolByKey.get(spec.schoolKey)!;
    for (let j = 0; j < spec.count; j++) {
      const isSixthDemo = spec.key === "6EME-A" && j === 0;
      const isSecondDemo = spec.key === "2NDE-A1" && j === 0;
      const isDemoChild = isSixthDemo || isSecondDemo;
      const isDemoStudentAccount = isSixthDemo;
      const gender: "MALE" | "FEMALE" = isSixthDemo ? "FEMALE" : isSecondDemo ? "MALE" : (classIndex + j) % 2 === 0 ? "FEMALE" : "MALE";
      const firstName = isSixthDemo ? "Aïcha" : isSecondDemo ? "Koffi" : gender === "FEMALE" ? FEMALE_NAMES[(classIndex * 7 + j * 3) % FEMALE_NAMES.length] : MALE_NAMES[(classIndex * 5 + j * 7) % MALE_NAMES.length];
      const lastName = isDemoChild ? "Dossou" : LAST_NAMES[(classIndex * 11 + j * 5) % LAST_NAMES.length];
      const email = isSixthDemo ? `eleve.demo@${DEMO_DOMAIN}` : isSecondDemo ? `eleve.demo2@${DEMO_DOMAIN}` : `eleve.${String(globalIndex + 1).padStart(3, "0")}@${DEMO_DOMAIN}`;
      const birthYear = spec.levelCode === "6EME" ? 2015 : spec.levelCode === "2NDE" ? 2011 : spec.levelCode === "1ERE" ? 2010 : spec.levelCode === "TLE" ? 2009 : spec.levelCode === "CM1" ? 2016 : 2015;
      drafts.push({
        draftIndex: globalIndex,
        email,
        firstName,
        lastName,
        gender,
        schoolKey: spec.schoolKey,
        schoolId: school.id,
        classId: cls.id,
        classKey: spec.key,
        levelCode: spec.levelCode,
        indexInClass: j,
        isDemoChild,
        isDemoStudentAccount,
        birthDate: dateUTC(birthYear, (j % 12) + 1, (j % 27) + 1),
        birthPlace: pick(["Cotonou", "Porto-Novo", "Abomey-Calavi", "Parakou", "Bohicon"]),
        address: `Quartier ${pick(["Fidjrossè", "Akpakpa", "Sainte-Rita", "Zogbo", "Agla"])}, Cotonou`,
      });
      globalIndex++;
    }
  }

  const studentUserRows: Prisma.UserCreateManyInput[] = drafts.map((d) => ({
    email: d.email,
    password,
    firstName: d.firstName,
    lastName: d.lastName,
    phone: `+229 00 00 ${String(d.draftIndex % 100).padStart(2, "0")} ${String((d.draftIndex * 7) % 100).padStart(2, "0")}`,
    role: "STUDENT",
    roles: ["STUDENT"],
    schoolId: d.schoolId,
    emailVerified: DEMO_TODAY,
    passwordChangedAt: PASSWORD_CHANGED_AT,
    mustChangePassword: false,
  }));
  const studentUsers = await prisma.user.createManyAndReturn({ data: studentUserRows });
  const studentUserByEmail = new Map(studentUsers.map((u) => [u.email, u]));

  const studentProfileRows: Prisma.StudentProfileCreateManyInput[] = drafts.map((d) => ({
    userId: studentUserByEmail.get(d.email)!.id,
    matricule: `${schoolCodeByKey.get(d.schoolKey)}-${String(d.draftIndex + 1).padStart(3, "0")}`,
    schoolId: d.schoolId,
    dateOfBirth: d.birthDate,
    gender: d.gender,
    birthPlace: d.birthPlace,
    nationality: "Béninoise",
    address: d.address,
  }));
  const studentProfiles = await prisma.studentProfile.createManyAndReturn({ data: studentProfileRows });
  const studentProfileByUserId = new Map(studentProfiles.map((p) => [p.userId, p]));

  const studentRecords: StudentRecord[] = drafts.map((d) => {
    const user = studentUserByEmail.get(d.email)!;
    return {
      draftIndex: d.draftIndex,
      email: d.email,
      firstName: d.firstName,
      lastName: d.lastName,
      gender: d.gender,
      schoolKey: d.schoolKey,
      schoolId: d.schoolId,
      classId: d.classId,
      classKey: d.classKey,
      levelCode: d.levelCode,
      indexInClass: d.indexInClass,
      isDemoChild: d.isDemoChild,
      isDemoStudentAccount: d.isDemoStudentAccount,
      userIndexInCreateMany: 0,
      profileId: studentProfileByUserId.get(user.id)!.id,
      userId: user.id,
      parentUserId: null,
    };
  });

  const enrollmentRows: Prisma.EnrollmentCreateManyInput[] = studentRecords.map((student) => ({
    studentId: student.profileId,
    classId: student.classId,
    academicYearId: yearBySchool.get(student.schoolId)!.id,
    status: "ACTIVE",
    enrolledAt: YEAR_START,
  }));
  await prisma.enrollment.createMany({ data: enrollmentRows });

  console.log("10/18 Parents et liens de famille");
  const demoParent = await prisma.user.create({
    data: {
      email: `parent.demo@${DEMO_DOMAIN}`,
      password,
      firstName: "Mireille",
      lastName: "Dossou",
      phone: "+229 00 00 00 20",
      role: "PARENT",
      roles: ["PARENT"],
      schoolId: secondary.id,
      emailVerified: DEMO_TODAY,
      passwordChangedAt: PASSWORD_CHANGED_AT,
      mustChangePassword: false,
    },
  });
  const demoParentProfile = await prisma.parentProfile.create({ data: { userId: demoParent.id, profession: "Commerçante" } });

  const parentDrafts = studentRecords.filter((s) => !s.isDemoChild);
  const parentUserRows: Prisma.UserCreateManyInput[] = parentDrafts.map((student) => ({
    email: `parent.${String(student.draftIndex + 1).padStart(3, "0")}@${DEMO_DOMAIN}`,
    password,
    firstName: FEMALE_NAMES[(student.draftIndex * 3) % FEMALE_NAMES.length],
    lastName: student.lastName,
    phone: `+229 00 00 ${String((student.draftIndex + 30) % 100).padStart(2, "0")} ${String((student.draftIndex * 3) % 100).padStart(2, "0")}`,
    role: "PARENT",
    roles: ["PARENT"],
    schoolId: student.schoolId,
    emailVerified: DEMO_TODAY,
    passwordChangedAt: PASSWORD_CHANGED_AT,
    mustChangePassword: false,
  }));
  const parentUsers = await prisma.user.createManyAndReturn({ data: parentUserRows });
  const parentUserByEmail = new Map(parentUsers.map((u) => [u.email, u]));
  const parentProfileRows: Prisma.ParentProfileCreateManyInput[] = parentDrafts.map((student) => ({
    userId: parentUserByEmail.get(`parent.${String(student.draftIndex + 1).padStart(3, "0")}@${DEMO_DOMAIN}`)!.id,
    profession: pick(["Commerçante", "Institutrice", "Infirmière", "Fonctionnaire", "Artisane", "Comptable"]),
  }));
  const parentProfiles = await prisma.parentProfile.createManyAndReturn({ data: parentProfileRows });
  const parentProfileByUserId = new Map(parentProfiles.map((p) => [p.userId, p]));

  const parentLinkRows: Prisma.ParentStudentCreateManyInput[] = [];
  for (const student of studentRecords) {
    if (student.isDemoChild) {
      parentLinkRows.push({ parentId: demoParentProfile.id, studentId: student.profileId, relationship: "Mère", isPrimary: true });
      continue;
    }
    const parentUser = parentUserByEmail.get(`parent.${String(student.draftIndex + 1).padStart(3, "0")}@${DEMO_DOMAIN}`)!;
    student.parentUserId = parentUser.id;
    parentLinkRows.push({
      parentId: parentProfileByUserId.get(parentUser.id)!.id,
      studentId: student.profileId,
      relationship: "Mère",
      isPrimary: true,
    });
  }
  await prisma.parentStudent.createMany({ data: parentLinkRows });

  const allUserIds = [
    superAdmin.id, networkAdmin.id, schoolAdmin.id, director.id, accountant.id, staff.id,
    demoParent.id,
    ...teacherUsers.map((u) => u.id),
    ...studentUsers.map((u) => u.id),
    ...parentUsers.map((u) => u.id),
  ];
  // Conditions acceptées dans la version en vigueur (sinon l'écran « Avant de continuer » bloque
  // chaque compte), et accord de chaque parent pour les données de chacun de ses enfants.
  const consentBase = { version: LEGAL_TERMS_VERSION, isGranted: true, grantedAt: YEAR_START, ipAddress: "127.0.0.1", userAgent: "Seed de démonstration EduPilot" };
  const consentRows: Prisma.DataConsentCreateManyInput[] = allUserIds.map((userId) => ({
    userId,
    subjectUserId: userId,
    consentType: CONSENT_TERMS,
    ...consentBase,
  }));
  for (const student of studentRecords) {
    const parentUserId = student.isDemoChild ? demoParent.id : student.parentUserId;
    if (!parentUserId) continue;
    consentRows.push({ userId: parentUserId, subjectUserId: student.userId, consentType: CONSENT_CHILD_DATA, ...consentBase });
  }
  await prisma.dataConsent.createMany({ data: consentRows });

  console.log("11/18 Appels sur quatre semaines");
  // Quatre semaines d'école (20 jours) jusqu'à aujourd'hui compris. La 6ème A n'a pas encore fait
  // l'appel du jour : l'enseignant le fait devant la caméra (film F0, F2).
  const today = new Date(Date.UTC(DEMO_TODAY.getUTCFullYear(), DEMO_TODAY.getUTCMonth(), DEMO_TODAY.getUTCDate(), 8));
  const attendanceDays = schoolDays(addDays(today, -40), today).slice(-20);
  const liveCallClassId = classByKey.get("6EME-A")!.id;
  const classTeacherUserByClass = new Map<string, string>();
  for (const spec of CLASS_SPECS) {
    classTeacherUserByClass.set(classByKey.get(spec.key)!.id, teacherByCode.get(spec.mainTeacherCode)!.userId);
  }
  const attendanceRows: Prisma.AttendanceCreateManyInput[] = [];
  for (const student of studentRecords) {
    const recordedById = classTeacherUserByClass.get(student.classId) ?? null;
    for (const [dayIndex, date] of attendanceDays.entries()) {
      if (student.classId === liveCallClassId && date.getTime() === today.getTime()) continue;
      let status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED" = "PRESENT";
      // Les élèves en difficulté s'absentent davantage : ils ressortent parmi les élèves à suivre.
      const struggling = studentLevel(student.draftIndex) < 9;
      if (student.indexInClass === 0 && dayIndex === 2) status = "ABSENT";
      else if (student.indexInClass === 0 && dayIndex === 7) status = "EXCUSED";
      else {
        const draw = random();
        if (draw < (struggling ? 0.16 : 0.03)) status = "ABSENT";
        else if (draw < (struggling ? 0.22 : 0.06)) status = "LATE";
      }
      const excused = status === "EXCUSED";
      attendanceRows.push({
        studentId: student.profileId,
        classId: student.classId,
        date,
        timeSlot: null,
        status,
        reason: excused ? "Maladie" : null,
        justificationSubmittedAt: excused ? addDays(date, 1) : null,
        justificationSubmittedById: excused ? student.parentUserId ?? demoParent.id : null,
        recordedById,
      });
    }
  }
  await prisma.attendance.createMany({ data: attendanceRows });

  console.log("12/18 Évaluations et notes (T1 et début T2)");
  // Les quatre types que l'application crée à l'ouverture d'une école (provisioning.ts) :
  // arrêté MESTFP, deux devoirs surveillés par période, interrogations écrites, composition.
  const evaluationTypes = new Map<string, Record<"IE" | "DS1" | "DS2", string>>();
  for (const school of [secondary, primary]) {
    const rows = await prisma.evaluationType.createManyAndReturn({
      data: [
        { schoolId: school.id, name: "Devoir surveillé 1", code: "DS1", category: "DEVOIR", weight: 1, maxCount: 1 },
        { schoolId: school.id, name: "Devoir surveillé 2", code: "DS2", category: "DEVOIR", weight: 1, maxCount: 1 },
        { schoolId: school.id, name: "Composition", code: "COMP", category: "COMPOSITION", weight: 3, maxCount: 1 },
        { schoolId: school.id, name: "Interrogation écrite", code: "IE", category: "INTERROGATION", weight: 0.5, maxCount: 8 },
      ],
    });
    evaluationTypes.set(school.id, {
      IE: rows.find((r) => r.code === "IE")!.id,
      DS1: rows.find((r) => r.code === "DS1")!.id,
      DS2: rows.find((r) => r.code === "DS2")!.id,
    });
  }

  const gradesByClass = new Map<string, Map<string, StudentRecord[]>>();
  for (const student of studentRecords) {
    const existing = gradesByClass.get(student.classId) ?? new Map<string, StudentRecord[]>();
    const list = existing.get(student.levelCode) ?? [];
    list.push(student);
    existing.set(student.levelCode, list);
    gradesByClass.set(student.classId, existing);
  }

  let gradeCount = 0;
  let evaluationCount = 0;
  const evaluationSpecs: Array<{ periodSequence: number; kind: "IE" | "DS1" | "DS2"; label: string; date: Date }> = [
    { periodSequence: 1, kind: "IE", label: "Interrogation 1", date: dateUTC(2026, 10, 5) },
    { periodSequence: 1, kind: "IE", label: "Interrogation 2", date: dateUTC(2026, 10, 26) },
    { periodSequence: 1, kind: "DS1", label: "Devoir 1", date: dateUTC(2026, 11, 2) },
    { periodSequence: 1, kind: "DS2", label: "Devoir 2", date: dateUTC(2026, 11, 23) },
    { periodSequence: 2, kind: "IE", label: "Interrogation 1", date: dateUTC(2026, 12, 10) },
    { periodSequence: 2, kind: "DS1", label: "Devoir 1", date: dateUTC(2026, 12, 11) },
  ];
  for (const spec of CLASS_SPECS) {
    const classSubjects = classSubjectsByClass.get(spec.key)!;
    const students = studentRecords.filter((s) => s.classId === classByKey.get(spec.key)!.id);
    const schoolId = schoolByKey.get(spec.schoolKey)!.id;
    const periods = periodsBySchool.get(schoolId)!;
    const types = evaluationTypes.get(schoolId)!;
    for (const [subjectIndex, classSubject] of classSubjects.entries()) {
      for (const [evaluationIndex, evaluationSpec] of evaluationSpecs.entries()) {
        const evaluation = await prisma.evaluation.create({
          data: {
            classSubjectId: classSubject.id,
            periodId: periods.get(evaluationSpec.periodSequence)!.id,
            typeId: types[evaluationSpec.kind],
            title: `${evaluationSpec.label} — ${classSubject.subjectName}`,
            date: evaluationSpec.date,
            maxGrade: 20,
            coefficient: 1,
          },
        });
        evaluationCount++;
        const gradeRows: Prisma.GradeCreateManyInput[] = students.map((student) => {
          // Niveau propre à l'élève (7 à 17) et forces ou faiblesses selon la matière (± 2) :
          // une classe réaliste, avec quelques élèves en difficulté à suivre (film F5).
          const level = studentLevel(student.draftIndex);
          const aptitude = level + ((student.draftIndex * 7 + subjectIndex * 5) % 9) / 2 - 2;
          const jitter = [0, -1, 0.5, 1, -0.5][(student.draftIndex + evaluationSpec.periodSequence + evaluationIndex) % 5];
          const value = Math.max(0, Math.min(20, Math.round((aptitude + jitter) * 2) / 2));
          // Quelques absences au T1 : non justifiée à une interrogation (comptée 0), justifiée à un
          // devoir 2 (exclue du calcul ; le devoir 1 reste, la matière garde une moyenne).
          const t1 = evaluationSpec.periodSequence === 1;
          const unexcused = t1 && evaluationIndex === 0 && subjectIndex === 0 && student.draftIndex % 23 === 5;
          const excused = t1 && evaluationSpec.kind === "DS2" && subjectIndex === 1 && student.draftIndex % 29 === 7;
          if (unexcused || excused) {
            return {
              evaluationId: evaluation.id,
              studentId: student.profileId,
              value: null,
              isAbsent: true,
              isExcused: excused,
              excuseReason: excused ? "Certificat médical" : null,
              comment: null,
            };
          }
          return {
            evaluationId: evaluation.id,
            studentId: student.profileId,
            value,
            isAbsent: false,
            isExcused: false,
            comment: student.draftIndex % 17 === 0 ? "Peut mieux faire avec plus de régularité." : null,
          };
        });
        await prisma.grade.createMany({ data: gradeRows });
        gradeCount += gradeRows.length;
      }
    }
  }

  console.log("13/18 Conseils de classe du trimestre 1");
  // Le conseil de la 1ère C reste à tenir : la direction le valide devant la caméra (film F0).
  const councilRows: Prisma.ClassCouncilCreateManyInput[] = [];
  for (const spec of CLASS_SPECS) {
    if (spec.key === "1ERE-C") continue;
    const classSubjects = classSubjectsByClass.get(spec.key)!;
    const coefficients = Object.fromEntries(classSubjects.map((cs) => [cs.id, cs.coefficient.toFixed(2)]));
    councilRows.push({
      classId: classByKey.get(spec.key)!.id,
      periodId: periodsBySchool.get(schoolByKey.get(spec.schoolKey)!.id)!.get(1)!.id,
      validatedAt: dateUTC(2026, 12, 8, 10),
      validatedById: director.id,
      coefficients,
    });
  }
  await prisma.classCouncil.createMany({ data: councilRows });

  console.log("14/18 Frais, échéanciers et paiements");
  const feeByKey = new Map<string, { id: string; amount: number }>();
  for (const schoolSpec of SCHOOL_SPECS) {
    const school = schoolByKey.get(schoolSpec.key)!;
    const year = yearBySchool.get(school.id)!;
    const definitions = schoolSpec.key === "SEC"
      ? [
          { code: "INSCRIPTION", name: "Frais d'inscription", amount: 25000, dueDate: dateUTC(2026, 9, 15) },
          { code: "SCOLARITE", name: "Scolarité annuelle", amount: 180000, dueDate: dateUTC(2026, 10, 15) },
          { code: "CANTINE", name: "Cantine du premier trimestre", amount: 45000, dueDate: dateUTC(2026, 10, 20) },
          { code: "TENUE", name: "Tenue scolaire", amount: 15000, dueDate: dateUTC(2026, 9, 30) },
        ]
      : [
          { code: "INSCRIPTION", name: "Frais d'inscription", amount: 15000, dueDate: dateUTC(2026, 9, 15) },
          { code: "SCOLARITE", name: "Scolarité annuelle", amount: 120000, dueDate: dateUTC(2026, 10, 15) },
          { code: "CANTINE", name: "Cantine du premier trimestre", amount: 40000, dueDate: dateUTC(2026, 10, 20) },
          { code: "FOURNITURES", name: "Fournitures scolaires", amount: 10000, dueDate: dateUTC(2026, 9, 30) },
        ];
    for (const definition of definitions) {
      const fee = await prisma.fee.create({
        data: {
          schoolId: school.id,
          academicYearId: year.id,
          name: definition.name,
          amount: definition.amount,
          dueDate: definition.dueDate,
          isRequired: true,
        },
      });
      feeByKey.set(`${schoolSpec.key}:${definition.code}`, { id: fee.id, amount: definition.amount });
    }
  }

  const tuitionInstallments = [dateUTC(2026, 10, 15), dateUTC(2027, 1, 15), dateUTC(2027, 4, 15)];
  const paymentRows: Prisma.PaymentCreateManyInput[] = [];
  for (const [index, student] of studentRecords.entries()) {
    const tuition = feeByKey.get(`${student.schoolKey}:SCOLARITE`)!;
    const installmentAmount = tuition.amount / 3;
    const paidCount = [3, 2, 1, 0, 2, 1][index % 6];
    const paidAmount = paidCount * installmentAmount;
    const planStatus: Prisma.PaymentPlanCreateManyInput["status"] = paidCount === 3 ? "COMPLETED" : paidCount === 0 ? "OVERDUE" : "ACTIVE";
    const plan = await prisma.paymentPlan.create({
      data: {
        studentId: student.profileId,
        feeId: tuition.id,
        totalAmount: tuition.amount,
        installments: 3,
        paidAmount,
        status: planStatus,
      },
    });
    const installmentRows: Prisma.InstallmentPaymentCreateManyInput[] = tuitionInstallments.map((dueDate, installmentIndex) => {
      const paid = installmentIndex < paidCount;
      return {
        paymentPlanId: plan.id,
        amount: installmentAmount,
        dueDate,
        paidAt: paid ? addDays(dueDate, -3) : null,
        status: paid ? "PAID" : dueDate < DEMO_TODAY ? "OVERDUE" : "PENDING",
      };
    });
    await prisma.installmentPayment.createMany({ data: installmentRows });

    for (let installmentIndex = 0; installmentIndex < paidCount; installmentIndex++) {
      const method = index % 3 === 0 ? "CASH" : index % 3 === 1 ? "MOBILE_MONEY_MTN" : "MOBILE_MONEY_MOOV";
      const status = (index + installmentIndex) % 3 === 0 ? "RECONCILED" : "VERIFIED";
      const paidAt = addDays(tuitionInstallments[installmentIndex], -3);
      paymentRows.push({
        studentId: student.profileId,
        feeId: tuition.id,
        amount: installmentAmount,
        method,
        reference: `DEMO-PAY-${schoolCodeByKey.get(student.schoolKey)}-${String(index + 1).padStart(3, "0")}-${installmentIndex + 1}`,
        paidAt,
        receivedBy: method === "CASH" ? accountant.id : null,
        status,
        reconciledAt: status === "RECONCILED" ? addDays(paidAt, 1) : null,
        reconciledBy: status === "RECONCILED" ? accountant.id : null,
        provider: method === "CASH" ? null : "FEDAPAY",
        providerTransactionId: method === "CASH" ? null : `DEMO-TX-${String(index + 1).padStart(4, "0")}-${installmentIndex + 1}`,
        notes: "Paiement de démonstration",
      });
    }

    // Paiement mobile en attente : seulement pour une scolarité qui n'est pas encore soldée.
    if (index % 10 === 0 && paidCount < 3) {
      paymentRows.push({
        studentId: student.profileId,
        feeId: tuition.id,
        amount: installmentAmount,
        method: "MOBILE_MONEY_MTN",
        reference: `DEMO-PENDING-${String(index + 1).padStart(3, "0")}`,
        paidAt: null,
        status: "PENDING",
        provider: "FEDAPAY",
        providerTransactionId: `DEMO-PENDING-TX-${String(index + 1).padStart(4, "0")}`,
        notes: "Paiement mobile en attente de confirmation",
      });
    }
    if (index % 14 === 0) {
      paymentRows.push({
        studentId: student.profileId,
        feeId: feeByKey.get(`${student.schoolKey}:INSCRIPTION`)!.id,
        amount: feeByKey.get(`${student.schoolKey}:INSCRIPTION`)!.amount,
        method: "MOBILE_MONEY_MOOV",
        reference: `DEMO-CANCELLED-${String(index + 1).padStart(3, "0")}`,
        paidAt: null,
        status: "CANCELLED",
        provider: "FEDAPAY",
        providerTransactionId: `DEMO-CANCELLED-TX-${String(index + 1).padStart(4, "0")}`,
        cancellationSource: "PROVIDER",
        notes: "Transaction annulée par le fournisseur",
      });
    }
  }

  await prisma.payment.createMany({ data: paymentRows });

  const scholarshipStudents = studentRecords.filter((s) => s.levelCode === "TLE").slice(0, 3);
  await prisma.scholarship.createMany({
    data: scholarshipStudents.map((student, index) => ({
      studentId: student.profileId,
      name: `Bourse d'excellence ${2026 + index}`,
      type: "MERIT",
      amount: 54000,
      percentage: 30,
      startDate: T1_START,
      endDate: YEAR_END,
      isActive: true,
      notes: "Bourse de démonstration attribuée au titre du mérite.",
      feeIds: [feeByKey.get("SEC:SCOLARITE")!.id],
    })),
  });

  const refundStudent = studentRecords.find((s) => s.schoolKey === "SEC")!;
  const tenueFee = feeByKey.get("SEC:TENUE")!;
  const originalPayment = await prisma.payment.create({
    data: {
      studentId: refundStudent.profileId,
      feeId: tenueFee.id,
      amount: tenueFee.amount,
      method: "CASH",
      reference: "DEMO-REFUND-ORIGINAL-001",
      paidAt: dateUTC(2026, 11, 28),
      receivedBy: accountant.id,
      status: "VERIFIED",
      notes: "Achat de tenue scolaire",
    },
  });
  await prisma.payment.create({
    data: {
      studentId: refundStudent.profileId,
      feeId: tenueFee.id,
      amount: -tenueFee.amount,
      method: "OTHER",
      reference: "DEMO-REFUND-001",
      paidAt: dateUTC(2026, 12, 2),
      status: "VERIFIED",
      refundOfId: originalPayment.id,
      notes: "Remboursement de la tenue scolaire",
    },
  });

  console.log("15/18 Vie scolaire : annonces, messages, rendez-vous et infirmerie");
  await prisma.announcement.createMany({
    data: [
      {
        schoolId: secondary.id,
        title: "Réunion parents-enseignants du premier trimestre",
        content: "La réunion de remise des bulletins du premier trimestre se tiendra le samedi 12 décembre 2026 à 9 h dans la cour du collège. Les parents sont invités à venir nombreux.",
        type: "ACADEMIC",
        priority: "HIGH",
        targetRoles: ["PARENT", "TEACHER"],
        isPublished: true,
        publishedAt: dateUTC(2026, 12, 1, 10),
        expiresAt: dateUTC(2026, 12, 15),
        authorId: director.id,
      },
      {
        schoolId: secondary.id,
        title: "Campagne de vaccination scolaire",
        content: "L'infirmerie organise une campagne de vaccination le jeudi 17 décembre 2026. Les élèves concernés recevront une autorisation à faire signer par leurs parents.",
        type: "GENERAL",
        priority: "NORMAL",
        targetRoles: ["PARENT", "STUDENT"],
        isPublished: true,
        publishedAt: dateUTC(2026, 12, 5, 8),
        expiresAt: dateUTC(2026, 12, 18),
        authorId: director.id,
      },
      {
        schoolId: primary.id,
        title: "Sortie pédagogique au musée",
        content: "Les classes de CM1 et CM2 participeront à une sortie pédagogique au musée de Cotonou le vendredi 18 décembre 2026. Départ à 8 h, retour prévu à 15 h.",
        type: "EVENT",
        priority: "NORMAL",
        targetRoles: ["PARENT", "STUDENT", "TEACHER"],
        isPublished: true,
        publishedAt: dateUTC(2026, 12, 6, 9),
        expiresAt: dateUTC(2026, 12, 19),
        authorId: director.id,
      },
    ],
  });

  const firstMessage = await prisma.message.create({
    data: {
      senderId: demoParent.id,
      recipientId: director.id,
      subject: "Suivi de la scolarité d'Aïcha",
      content: "Bonjour Monsieur le Directeur, je souhaite faire le point sur les résultats d'Aïcha et sur ses absences du mois de novembre. Je suis disponible vendredi après-midi.",
      isRead: true,
      readAt: dateUTC(2026, 12, 9, 11),
    },
  });
  await prisma.message.createMany({
    data: [
      {
        senderId: director.id,
        recipientId: demoParent.id,
        subject: `Re: ${firstMessage.subject}`,
        content: "Bonjour Madame Dossou, les résultats d'Aïcha sont satisfaisants. Nous pouvons nous rencontrer vendredi à 16 h. Merci de confirmer ce créneau.",
        parentId: firstMessage.id,
        isRead: true,
        readAt: dateUTC(2026, 12, 10, 8),
      },
      {
        senderId: teacherByCode.get("MATH")!.userId,
        recipientId: demoParent.id,
        subject: "Progrès en mathématiques",
        content: "Madame, Koffi a nettement progressé en mathématiques ce trimestre. Continuez à l'encourager dans ses efforts.",
        isRead: false,
      },
    ],
  });

  const demoChildSixth = studentRecords.find((s) => s.email.startsWith("eleve.demo@"))!;
  const demoChildSecond = studentRecords.find((s) => s.email.startsWith("eleve.demo2@"))!;
  await prisma.appointment.createMany({
    data: [
      {
        teacherId: teacherByCode.get("FR")!.profileId,
        parentId: demoParentProfile.id,
        studentId: demoChildSixth.profileId,
        scheduledAt: dateUTC(2026, 12, 18, 16),
        duration: 30,
        type: "IN_PERSON",
        status: "CONFIRMED",
        location: "Bureau des enseignants",
        notes: "Rencontre parents-enseignants.",
        createdById: demoParent.id,
        confirmedAt: dateUTC(2026, 12, 10, 10),
      },
      {
        teacherId: teacherByCode.get("MATH")!.profileId,
        parentId: demoParentProfile.id,
        studentId: demoChildSecond.profileId,
        scheduledAt: dateUTC(2026, 12, 19, 10),
        duration: 30,
        type: "PHONE_CALL",
        status: "PENDING",
        notes: "Appel demandé par la famille.",
        createdById: demoParent.id,
      },
    ],
  });

  await prisma.notification.createMany({
    data: [
      { userId: demoParent.id, type: "BULLETIN", title: "Bulletin du premier trimestre disponible", message: "Le bulletin d'Aïcha est disponible dans l'espace parent.", link: "/dashboard/grades/bulletins", isRead: false },
      { userId: demoParent.id, type: "PAYMENT", title: "Échéance du 15 janvier 2027", message: "La prochaine échéance de scolarité de Koffi arrive à échéance le 15 janvier 2027.", link: "/dashboard/finance", isRead: false },
      { userId: demoParent.id, type: "ATTENDANCE", title: "Absence justifiée", message: `L'absence d'Aïcha du ${attendanceDays[7].toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" })} a bien été justifiée.`, link: "/dashboard/attendance", isRead: true },
      { userId: demoChildSixth.userId, type: "GRADE", title: "Nouvelle note en français", message: "Une note de français a été publiée pour le deuxième trimestre.", link: "/dashboard/grades", isRead: false },
      { userId: demoChildSecond.userId, type: "PAYMENT", title: "Paiement enregistré", message: "Un paiement de scolarité a été enregistré.", link: "/dashboard", isRead: true },
      { userId: director.id, type: "MESSAGE", title: "Nouveau message d'un parent", message: "Mme Mireille Dossou vous a adressé un message.", link: "/dashboard/messages", isRead: false },
    ],
  });

  const medicalStudents = studentRecords.slice(0, 28);
  const medicalRecords = await prisma.medicalRecord.createManyAndReturn({
    data: medicalStudents.map((student, index) => ({
      studentId: student.profileId,
      bloodType: ["O+", "A+", "B+", "AB+", "O-"][index % 5],
      medicalHistory: index % 7 === 0 ? "Asthme léger suivi par le médecin de famille." : null,
      medications: index % 9 === 0 ? ["Ventoline en cas de crise"] : [],
      conditions: index % 11 === 0 ? ["Asthme"] : [],
      notes: "Dossier médical de démonstration.",
    })),
  });
  const allergyRows: Prisma.AllergyCreateManyInput[] = [];
  const vaccinationRows: Prisma.VaccinationCreateManyInput[] = [];
  const emergencyRows: Prisma.EmergencyContactCreateManyInput[] = [];
  for (const [index, record] of medicalRecords.entries()) {
    if (index % 5 === 0) {
      allergyRows.push({
        medicalRecordId: record.id,
        allergen: ["Arachide", "Poussière", "Lactose", "Pollen"][index % 4],
        severity: index % 10 === 0 ? "ÉLEVÉE" : "MODÉRÉE",
        reaction: "Rougeurs et démangeaisons",
        treatment: "Antihistaminique",
      });
    }
    vaccinationRows.push({
      medicalRecordId: record.id,
      vaccineName: index % 2 === 0 ? "DTC-HepB-Hib" : "Rougeole-Oreillons-Rubéole",
      dateGiven: dateUTC(2018, 3, 12),
      nextDueDate: dateUTC(2028, 3, 12),
      administeredBy: "Centre de santé de Cotonou",
    });
    if (index < 8) {
      const student = medicalStudents[index];
      const parent = parentUserByEmail.get(`parent.${String(student.draftIndex + 1).padStart(3, "0")}@${DEMO_DOMAIN}`);
      emergencyRows.push({
        medicalRecordId: record.id,
        name: parent ? `${parent.firstName} ${parent.lastName}` : "Mireille Dossou",
        relationship: "Mère",
        phone: parent?.phone ?? "+229 00 00 00 20",
        isPrimary: true,
      });
    }
  }
  await prisma.allergy.createMany({ data: allergyRows });
  await prisma.vaccination.createMany({ data: vaccinationRows });
  await prisma.emergencyContact.createMany({ data: emergencyRows });

  console.log("16/18 Paramètres de bulletin et modèle prouvé");
  await prisma.reportCardSettings.createMany({
    data: [secondary, primary].map((school) => ({
      schoolId: school.id,
      template: "OFFICIAL",
      showLogo: true,
      primaryColor: school.primaryColor ?? "#1D4ED8",
      accentColor: "#F59E0B",
      footerText: "École de démonstration EduPilot — document sans valeur administrative.",
      showStamp: false,
      updatedById: director.id,
    })),
  });

  // Signature du chef d'établissement et cachet, déposés une fois (décision 2026-12-03), pour que
  // « Signer les bulletins de la classe » fonctionne. Images dessinées ici : aucune vraie signature.
  for (const school of [secondary, primary]) {
    for (const [kind, image] of [["signature", signatureImage()], ["stamp", stampImage()]] as const) {
      const saved = await saveAsset({ schoolId: school.id, userId: director.id, kind, data: image, originalName: `${kind}-demo.png` });
      if (!saved.ok) throw new Error(`Dépôt de l'image « ${kind} » impossible : ${saved.error}`);
    }
  }

  const secondarySubjectNames = SECONDARY_SUBJECTS.map((s) => s.name);
  const templatePdf = await buildTemplatePdf({
    printedSubjects: secondarySubjectNames,
    rowCount: 12,
    headers: "abbr",
    schoolName: secondary.name,
  });
  const templateCreated = await createTemplate({
    schoolId: secondary.id,
    userId: director.id,
    name: "Modèle de bulletin — collège et lycée",
    data: templatePdf.bytes,
    originalName: "bulletin-modele-demo.pdf",
    scope: { cycles: ["SECONDARY_COLLEGE", "SECONDARY_LYCEE"], classLevelIds: [], series: [], allowBothSecondary: true },
  });
  if (!templateCreated.ok) {
    throw new Error(`Création du modèle de bulletin impossible : ${templateCreated.error}`);
  }
  const review = templateCreated.value.layout.textReview;
  if (review && review.items.length > 0) {
    const updated = await updateTemplate(secondary.id, templateCreated.value.id, director.id, {
      texts: review.items.map((item) => ({ id: item.id, choice: item.suggested })),
      validateTexts: true,
    });
    if (!updated.ok) throw new Error(`Validation des textes du modèle impossible : ${updated.error}`);
  }
  const templateConfirmed = await confirmTemplate(secondary.id, templateCreated.value.id, director.id);
  if (!templateConfirmed.ok) {
    throw new Error(`Confirmation du modèle impossible : ${templateConfirmed.error} ${JSON.stringify(templateConfirmed.details ?? [])}`);
  }

  // Chaque bulletin du T1 est recalculé par l'oracle du banc de précision (tests/precision/oracle.ts :
  // fractions exactes, aucun import de src/) à partir des notes en base, puis comparé à ce que
  // l'application produit. Écart exigé : 0 sur chaque moyenne de matière, la moyenne générale,
  // le rang et l'effectif. Le moindre écart arrête le script.
  console.log("17/18 Vérification par l'oracle du banc de précision (moyennes, rangs, effectifs)");
  const t1BySchool = new Map<string, string>();
  for (const school of [secondary, primary]) t1BySchool.set(school.id, periodsBySchool.get(school.id)!.get(1)!.id);
  const sameAsOracle = (app: number | null | undefined, expected: Frac | null) =>
    expected === null ? app === null || app === undefined : app !== null && app !== undefined && Frac.dec(app).cmp(expected.round2()) === 0;
  const gaps: string[] = [];
  let bulletinChecked = 0;
  let subjectsChecked = 0;
  for (const spec of CLASS_SPECS) {
    const cls = classByKey.get(spec.key)!;
    const periodId = t1BySchool.get(cls.schoolId)!;
    const students = studentRecords.filter((s) => s.classId === cls.id);
    const classSubjects = classSubjectsByClass.get(spec.key)!;
    const grades = await prisma.grade.findMany({
      where: { evaluation: { periodId, classSubject: { classId: cls.id } } },
      select: {
        studentId: true, value: true, isAbsent: true, isExcused: true, deletedAt: true,
        evaluation: { select: { classSubjectId: true, maxGrade: true, coefficient: true, type: { select: { category: true } } } },
      },
    });
    const oracle = new Map<string, { subjects: Map<string, Frac | null>; general: Frac | null }>();
    for (const student of students) {
      const subjects = new Map<string, Frac | null>();
      const parts: Array<{ avg: Frac | null; coef: number }> = [];
      for (const cs of classSubjects) {
        const own: OGrade[] = grades
          .filter((g) => g.studentId === student.profileId && g.evaluation.classSubjectId === cs.id)
          .map((g) => ({
            value: g.value === null ? null : Number(g.value),
            maxGrade: Number(g.evaluation.maxGrade),
            coef: Number(g.evaluation.coefficient),
            kind: g.evaluation.type.category === "DEVOIR" ? "D" : g.evaluation.type.category === "COMPOSITION" ? "C" : "I",
            isAbsent: g.isAbsent,
            isExcused: g.isExcused,
            deleted: g.deletedAt !== null,
          }));
        const avg = beninSubjectAverage(own);
        subjects.set(cs.subjectId, avg);
        parts.push({ avg, coef: cs.coefficient });
      }
      oracle.set(student.profileId, { subjects, general: generalAverage(parts) });
    }
    const roundedGenerals = students.map((s) => oracle.get(s.profileId)!.general?.round2() ?? null);
    for (const [i, student] of students.entries()) {
      const loaded = await loadBulletinStudent(student.profileId, periodId);
      if (!loaded) throw new Error(`Élève introuvable pour le bulletin : ${student.email}`);
      const bulletin = await buildBulletinFrom(loaded, student.profileId, periodId);
      if (!bulletin) throw new Error(`Bulletin impossible pour ${student.email}.`);
      const expected = oracle.get(student.profileId)!;
      const who = `${student.firstName} ${student.lastName} (${spec.name})`;
      if (bulletin.subjects.length !== classSubjects.length) gaps.push(`${who} : ${bulletin.subjects.length} matières au lieu de ${classSubjects.length}`);
      for (const subject of bulletin.subjects) {
        const exp = expected.subjects.get(subject.subjectId) ?? null;
        subjectsChecked++;
        if (!sameAsOracle(subject.average, exp)) gaps.push(`${who}, ${subject.subjectName} : application ${subject.average} / oracle ${exp?.round2().toNumber() ?? "NC"}`);
      }
      if (expected.general === null) gaps.push(`${who} : moyenne générale vide`);
      if (!sameAsOracle(bulletin.generalAverage, expected.general)) gaps.push(`${who}, moyenne générale : application ${bulletin.generalAverage} / oracle ${expected.general?.round2().toNumber()}`);
      const expectedRank = competitionRank(roundedGenerals[i], roundedGenerals);
      if (bulletin.rank !== expectedRank) gaps.push(`${who}, rang : application ${bulletin.rank} / oracle ${expectedRank}`);
      if (bulletin.classSize !== students.length) gaps.push(`${who}, effectif : application ${bulletin.classSize} / attendu ${students.length}`);
      bulletinChecked++;
    }
  }
  if (gaps.length > 0) {
    throw new Error(`${gaps.length} écart(s) entre l'application et l'oracle :\n  ${gaps.slice(0, 20).join("\n  ")}`);
  }

  // Statistiques des tableaux de bord (moyennes de classe, élèves à suivre, alertes) : le calcul
  // de l'application, celui que lance la route sync-all après un import ou une migration.
  let analyticsProcessed = 0;
  for (const school of [secondary, primary]) {
    const sync = await syncAllStudentsForSchool(school.id, yearBySchool.get(school.id)!.id);
    if (sync.errors > 0) throw new Error(`Calcul des statistiques : ${sync.errors} erreur(s) pour ${school.name}.`);
    analyticsProcessed += sync.processed;
  }

  const proven = await prisma.bulletinTemplate.findUnique({ where: { id: templateCreated.value.id }, select: { status: true } });
  if (proven?.status !== "PROVEN") throw new Error("Le modèle de bulletin n'est pas marqué PROVEN après confirmation.");

  console.log("18/18 Fiche des comptes");
  const accounts = [
    { role: "Super administrateur", email: `super.demo@${DEMO_DOMAIN}`, school: "Réseau" },
    { role: "Administrateur réseau", email: `reseau.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Administrateur d'école", email: `direction.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Directeur", email: `directeur.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Enseignant", email: `prof.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Comptable", email: `comptable.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Vie scolaire", email: `vie-scolaire.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Parent (2 enfants)", email: `parent.demo@${DEMO_DOMAIN}`, school: secondary.name },
    { role: "Élève", email: `eleve.demo@${DEMO_DOMAIN}`, school: secondary.name },
  ];
  const comptes = [
    "# Comptes de démonstration EduPilot",
    "",
    "> Fichier local, ignoré par Git. À ne pas joindre au dépôt.",
    "",
    `Établissements : **${secondary.name}** (${secondary.code}) et **${primary.name}** (${primary.code}).`,
    `Année active : 2026-2027. Mot de passe commun : \`${DEMO_PASSWORD}\`.`,
    "",
    "| Rôle | Identifiant | École |",
    "| --- | --- | --- |",
    ...accounts.map((a) => `| ${a.role} | \`${a.email}\` | ${a.school} |`),
    "",
    "Le compte parent ouvre les dossiers d'Aïcha (6ème A) et de Koffi (2nde A1).",
    `Pour l'installation initiale, définir \`ROOT_USER_EMAILS=super.demo@${DEMO_DOMAIN}\` ou utiliser ce compte racine.`,
  ].join("\n");
  mkdirSync(path.join(process.cwd(), "scripts/demo"), { recursive: true });
  writeFileSync(path.join(process.cwd(), "scripts/demo/COMPTES.md"), `${comptes}\n`, "utf8");

  const durationSeconds = Math.round((Date.now() - startedAt) / 1000);
  console.log("");
  console.log("Démonstration prête :");
  console.log(`  écoles            : 2`);
  console.log(`  classes           : ${CLASS_SPECS.length}`);
  console.log(`  élèves            : ${studentRecords.length}`);
  console.log(`  enseignants       : ${TEACHERS.length}`);
  console.log(`  évaluations       : ${evaluationCount}`);
  console.log(`  notes             : ${gradeCount}`);
  console.log(`  appels            : ${attendanceRows.length}`);
  console.log(`  paiements         : ${paymentRows.length + 2}`);
  console.log(`  bulletins vérifiés: ${bulletinChecked} (${subjectsChecked} moyennes de matière, 0 écart avec l'oracle)`);
  console.log(`  statistiques      : ${analyticsProcessed} élèves recalculés`);
  console.log(`  modèle de bulletin: PROVEN`);
  console.log(`  durée             : ${durationSeconds}s`);
}

main()
  .catch((error) => {
    console.error("");
    console.error("Échec du seed de démonstration :");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
