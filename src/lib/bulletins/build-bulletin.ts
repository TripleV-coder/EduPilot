/**
 * Construction du bulletin d'un élève pour une période (source unique).
 *
 * Utilisé par la route de consultation (/api/bulletins) et par la signature
 * des bulletins : l'empreinte scellée est calculée sur exactement ce que
 * l'élève et sa famille consultent.
 */
import prisma from "@/lib/prisma";
import { countsInAverage, evaluationKind, gradeStatus, toDisplay } from "@/lib/academic/average-engine";
import { Rational } from "@/lib/academic/rational";
import { levelForGrade } from "@/lib/benin/levels";
import { computeClassAnnual, computeClassPeriod, computePromotionRanks } from "@/lib/academic/class-averages";
import { getGradingSettings, mentionFor } from "@/lib/academic/grading-settings";
import { getCouncilRules, pickDecision } from "@/lib/academic/council-rules";

/**
 * Élève avec ses inscriptions de l'ANNÉE DE LA PÉRIODE (et non son inscription
 * active du moment) : après un passage en classe supérieure, un transfert ou un
 * départ, le bulletin d'une période passée reste le même document — même
 * classe, mêmes notes, même empreinte signée.
 */
export async function loadBulletinStudent(studentId: string, periodId: string) {
  const period = await prisma.period.findUnique({ where: { id: periodId }, select: { academicYearId: true } });
  return prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      user: {
        select: { firstName: true, lastName: true },
      },
      enrollments: {
        where: period ? { academicYearId: period.academicYearId, deletedAt: null } : { status: "ACTIVE" },
        orderBy: { enrolledAt: "desc" },
        include: {
          class: {
            include: {
              classLevel: true,
              classSubjects: {
                include: {
                  subject: true,
                  evaluations: {
                    where: { periodId },
                    include: {
                      grades: {
                        where: { studentId, deletedAt: null },
                      },
                      type: true,
                    },
                  },
                },
              },
            },
          },
          academicYear: true,
        },
      },
    },
  });
}

type BulletinEnrollment = BulletinStudent["enrollments"][number];

/**
 * Inscription en place à la fin de la période (la plus récente commencée avant
 * la fin et non terminée avant elle) ; à défaut, une inscription de l'année
 * qui a mené l'année à son terme, sinon la plus récente.
 */
export function enrollmentForPeriod(enrollments: BulletinEnrollment[], periodEnd: Date | null): BulletinEnrollment | null {
  if (enrollments.length === 0) return null;
  if (periodEnd) {
    const inPlace = enrollments.filter((e) => e.enrolledAt <= periodEnd && (e.endedAt === null || e.endedAt >= periodEnd));
    if (inPlace.length > 0) return inPlace[0];
  }
  return enrollments.find((e) => ["ACTIVE", "COMPLETED", "GRADUATED"].includes(e.status)) ?? enrollments[0];
}

/** Cycle réel d'un niveau de classe (primaire, collège, lycée). */
export function cycleOfLevel(level: { level: string; code: string }): "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE" {
  if (level.level === "PRIMARY" || level.level === "SECONDARY_COLLEGE" || level.level === "SECONDARY_LYCEE") return level.level;
  return levelForGrade(level.code ?? "") ?? "SECONDARY_COLLEGE";
}

export type BulletinStudent = NonNullable<Awaited<ReturnType<typeof loadBulletinStudent>>>;

/** Bulletin complet, ou null si l'élève n'a pas d'inscription active. */
export async function buildBulletinFrom(student: BulletinStudent, studentId: string, periodId: string) {
  // Get period info + previous period (same year, sequence - 1)
  const period = await prisma.period.findUnique({
    where: { id: periodId },
  });
  const enrollment = enrollmentForPeriod(student.enrollments, period?.endDate ?? null);
  if (!enrollment) return null;
  const previousPeriod = period
    ? await prisma.period.findFirst({
        where: {
          academicYearId: period.academicYearId,
          sequence: { lt: period.sequence },
        },
        orderBy: { sequence: "desc" },
      })
    : null;

  // École de la classe de CETTE période (après un transfert, un ancien bulletin
  // garde l'en-tête de l'école qui l'a établi)
  const school = await prisma.school.findUnique({
    where: { id: enrollment.class.schoolId },
    select: {
      name: true,
      address: true,
      city: true,
      phone: true,
      email: true,
      logo: true,
      motto: true,
      mempCode: true,
      code: true,
    },
  });

  // Moyennes de la classe : module unique (formule officielle, calcul exact,
  // coefficients figés par le conseil, notes « NC » exclues sans rien bloquer)
  const classSubjectRefs = enrollment.class.classSubjects.map((cs) => ({
    id: cs.id,
    subjectId: cs.subjectId,
    coefficient: cs.coefficient,
  }));
  const [current, previous, nextPeriod, gradingSettings] = await Promise.all([
    computeClassPeriod({
      classId: enrollment.classId,
      periodId,
      academicYearId: enrollment.academicYearId,
      classSubjects: classSubjectRefs,
    }),
    previousPeriod
      ? computeClassPeriod({
          classId: enrollment.classId,
          periodId: previousPeriod.id,
          academicYearId: enrollment.academicYearId,
          classSubjects: classSubjectRefs,
        })
      : Promise.resolve(null),
    period
      ? prisma.period.findFirst({
          where: { academicYearId: period.academicYearId, sequence: { gt: period.sequence } },
          select: { id: true },
        })
      : Promise.resolve(null),
    getGradingSettings(enrollment.class.schoolId),
  ]);
  const mine = current.students.get(studentId);
  // Calculs adaptés par l'enseignant pour cet élève (signalés sur le bulletin)
  const adaptedRows = await prisma.studentFormula.findMany({
    where: { studentId, periodId },
    select: { classSubjectId: true, formula: true, reason: true },
  });
  const adaptedBySubject = new Map(adaptedRows.map((r) => [r.classSubjectId, r]));
  const previousMine = previous?.students.get(studentId);

  const rules = current.rules;
  /** Note d'un devoir ramenée sur 20 telle que le moteur la compte (null = ne compte pas). */
  const devoirOn20 = (evaluation: (typeof enrollment.class.classSubjects)[number]["evaluations"][number]): number | null => {
    const g = evaluation.grades[0];
    if (!g) return null;
    const status = gradeStatus(g);
    if (status === "ABSENT_UNJUSTIFIED") return rules.unjustifiedAbsence === "ZERO" ? 0 : null;
    if (status !== "GRADED" || g.value === null) return null;
    const max = Rational.from(evaluation.maxGrade);
    return max.isPositive() ? toDisplay(Rational.from(g.value).div(max).mul(Rational.int(20)), rules.rounding) : null;
  };

  const subjectResults = enrollment.class.classSubjects.map((cs) => {
    // Devoirs 1 et 2 du bulletin : devoirs comptés, dans l'ordre des dates (comme le moteur les nomme D1, D2)
    const counted = cs.evaluations.filter((evaluation) => countsInAverage(evaluation.type));
    const devoirs = counted
      .filter((evaluation) => evaluationKind(evaluation.type) === "DEVOIR")
      .sort((a, b) => `${a.date.toISOString()}|${a.id}`.localeCompare(`${b.date.toISOString()}|${b.id}`));
    const devoirCount = counted.filter((evaluation) => evaluationKind(evaluation.type) !== "INTERROGATION").length;
    // Arrondi selon les règles de la période (gelées par le conseil, sinon celles de l'école)
    const average = toDisplay(mine?.averages.subjects.get(cs.id) ?? null, current.rules.rounding);
    const stats = current.subjectStats.get(cs.id);
    const teacherNotes = [
      ...new Set(
        cs.evaluations
          .flatMap((evaluation) => evaluation.grades.map((grade) => grade.comment?.trim() || ""))
          .filter((note) => note.length > 0),
      ),
    ];

    return {
      subjectId: cs.subject.id,
      subjectName: cs.subject.name,
      coefficient: Number(current.coefficients.get(cs.id) ?? cs.coefficient),
      // null = « NC » (non classé dans la matière)
      average,
      // Moyenne des interrogations (colonne MI du bulletin)
      interroAverage: toDisplay(mine?.averages.interrogations.get(cs.id) ?? null, current.rules.rounding),
      // Colonnes « devoir 1 » et « devoir 2 » du bulletin ; devoirCount = devoirs et compositions comptés
      devoir1: devoirs[0] ? devoirOn20(devoirs[0]) : null,
      devoir2: devoirs[1] ? devoirOn20(devoirs[1]) : null,
      devoirCount,
      previousAverage: previous ? toDisplay(previousMine?.averages.subjects.get(cs.id) ?? null, previous.rules.rounding) : null,
      classAverage: stats?.average ?? null,
      classMin: stats?.min ?? null,
      classMax: stats?.max ?? null,
      appreciation: teacherNotes.length > 0 ? teacherNotes.join(" · ") : mentionFor(average, gradingSettings.mentions) ?? "Non évalué",
      evaluationsCount: cs.evaluations.length,
      // Calcul adapté pour cet élève : formule particulière et/ou notes non comptées
      adaptedFormula: adaptedBySubject.get(cs.id)?.formula ?? null,
      adaptationReason: adaptedBySubject.get(cs.id)?.reason ?? null,
      excludedGrades: cs.evaluations.filter((evaluation) => (evaluation.grades[0]?.excludedReason ?? "").trim()).length,
      grades: cs.evaluations.map((eval_) => {
        const g = eval_.grades[0];
        const status = g ? gradeStatus(g) : "EMPTY";
        return {
          title: eval_.title || eval_.type.name,
          date: eval_.date,
          maxGrade: Number(eval_.maxGrade),
          value: g && g.value !== null ? Number(g.value) : null,
          isAbsent: g?.isAbsent || false,
          isExcused: g?.isExcused || false,
          // « NC » : note pas encore tranchée par le professeur (exclue du calcul)
          status: status === "EMPTY" || status === "DELETED" ? "NC" : status,
        };
      }),
    };
  });

  const generalAverage = mine?.general ?? null;
  const previousGeneralAverage = previousMine?.general ?? null;
  const rank = mine?.rank ?? null;
  // Effectif : inscrits actifs (un élève qui abandonne n'est plus compté)
  const classSize = current.classSize;
  const classGeneralAverage = current.classGeneralAverage;
  const ncGrades = (mine?.averages.missing ?? []).length;

  // Dernière période de l'année : moyenne et rang annuels
  const annualResult = !nextPeriod
    ? await computeClassAnnual({
        classId: enrollment.classId,
        academicYearId: enrollment.academicYearId,
        classSubjects: classSubjectRefs,
      })
    : null;
  const annualMine = annualResult?.students.get(studentId) ?? null;

  // Rang par promotion (option de l'établissement)
  const promotion = gradingSettings.promotionRank
    ? await computePromotionRanks({
        schoolId: enrollment.class.schoolId,
        classLevelId: enrollment.class.classLevelId,
        academicYearId: enrollment.academicYearId,
        periodId,
      })
    : null;

  // ── Vie scolaire: attendance + incidents during the period
  const periodRange =
    period && {
      gte: period.startDate,
      lte: period.endDate,
    };

  const [absences, lates, excused, incidents] = periodRange
    ? await Promise.all([
        prisma.attendance.count({
          where: {
            studentId,
            date: periodRange,
            status: "ABSENT",
          },
        }),
        prisma.attendance.count({
          where: {
            studentId,
            date: periodRange,
            status: "LATE",
          },
        }),
        prisma.attendance.count({
          where: {
            studentId,
            date: periodRange,
            status: "EXCUSED",
          },
        }),
        prisma.behaviorIncident.count({
          where: {
            studentId,
            date: periodRange,
          },
        }),
      ])
    : [0, 0, 0, 0];

  // Décision du conseil : MÊME calcul que l'écran du conseil de classe
  // (moyenne + incidents de la période, seuils de l'école), jamais recalculée
  // autrement dans le navigateur. Elle fait partie du contenu signé.
  const councilDecision = pickDecision(generalAverage, incidents, await getCouncilRules(enrollment.class.schoolId)).decision;

  // Reference number: BJ-{year}-T{seq}-{matricule-suffix}
  const yearLabel = enrollment.academicYear.name.split("-")[0]?.trim() || "2026";
  const matriculeSuffix = student.matricule.slice(-5).toUpperCase();
  const referenceNumber = period
    ? `BJ-${yearLabel}-T${period.sequence}-${matriculeSuffix}`
    : `BJ-${yearLabel}-${matriculeSuffix}`;

  const bulletin = {
    school: school
      ? {
          name: school.name,
          address: [school.address, school.city].filter(Boolean).join(" · "),
          phone: school.phone,
          email: school.email,
          mempCode: school.mempCode || school.code,
          motto: school.motto,
          logo: school.logo,
        }
      : null,
    student: {
      id: student.id,
      matricule: student.matricule,
      // INT-01 : identifiant national, imprimé à côté du matricule interne
      educmasterMatricule: student.educmasterMatricule ?? null,
      firstName: student.user.firstName,
      lastName: student.user.lastName,
      dateOfBirth: student.dateOfBirth ? student.dateOfBirth.toISOString() : null,
    },
    class: {
      id: enrollment.class.id,
      schoolId: enrollment.class.schoolId,
      name: enrollment.class.name,
      level: enrollment.class.classLevel.name,
      classLevelId: enrollment.class.classLevelId,
      // Cycle de la classe : un modèle ne sert jamais à une classe d'un autre cycle
      cycle: cycleOfLevel(enrollment.class.classLevel),
    },
    academicYear: enrollment.academicYear.name,
    period: period?.name || "Période",
    periodSequence: period?.sequence ?? null,
    previousPeriod: previousPeriod
      ? { id: previousPeriod.id, name: previousPeriod.name }
      : null,
    subjects: subjectResults,
    generalAverage,
    // Notes « NC » (non tranchées par le professeur) : exclues du calcul, rien n'est bloqué
    ncGrades,
    previousGeneralAverage,
    classGeneralAverage,
    rank,
    classSize,
    promotionRank: promotion ? promotion.ranks.get(studentId) ?? null : null,
    promotionSize: promotion ? promotion.size : null,
    annual: annualMine
      ? {
          // Officielle quand toutes les périodes ont une moyenne, sinon provisoire
          average: annualMine.general ?? annualMine.provisional,
          isProvisional: annualMine.general === null,
          rank: annualMine.rank,
        }
      : null,
    councilValidated: current.councilValidated,
    councilDecision,
    appreciation: mentionFor(generalAverage, gradingSettings.mentions) ?? "Non évalué",
    vieScolaire: {
      absences,
      lates,
      excused,
      incidents,
    },
    referenceNumber,
    generatedAt: new Date().toISOString(),
  };

  return bulletin;
}

export type Bulletin = NonNullable<Awaited<ReturnType<typeof buildBulletinFrom>>>;
