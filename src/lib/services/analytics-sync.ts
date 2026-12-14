import prisma from "@/lib/prisma";
import { generateStudentAnalytics } from "@/lib/services/student-analytics";
import { forEachWithConcurrency } from "@/lib/utils/concurrency";
import { invalidateClassAverages } from "@/lib/academic/class-averages";

const analyticsInclude = {
  student: {
    include: {
      user: {
        select: { firstName: true, lastName: true },
      },
    },
  },
  period: {
    select: { name: true, sequence: true },
  },
  academicYear: {
    select: { name: true },
  },
  subjectPerformances: {
    include: {
      subject: {
        select: { name: true, code: true },
      },
    },
  },
} as const;

type StudentAnalyticsSnapshot = Awaited<
  ReturnType<typeof generateStudentAnalytics>
>;

function uniqueIds(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

async function syncGradeHistory(
  analyticsData: StudentAnalyticsSnapshot
): Promise<void> {
  const { studentId, periodId, academicYearId, generalAverage, classRank, classSize } =
    analyticsData;

  await prisma.gradeHistory.deleteMany({
    where: {
      studentId,
      periodId,
      subjectId: null,
    },
  });

  if (generalAverage !== null) {
    await prisma.gradeHistory.create({
      data: {
        studentId,
        subjectId: null,
        periodId,
        academicYearId,
        average: generalAverage,
        rank: classRank,
        classSize,
        formulaVersion: analyticsData.formulaVersion,
      },
    });
  }

  const activeSubjectPerformances = analyticsData.subjectPerformances.filter(
    (performance) => performance.average !== null
  );
  const activeSubjectIds = activeSubjectPerformances.map(
    (performance) => performance.subjectId
  );

  if (activeSubjectIds.length === 0) {
    await prisma.gradeHistory.deleteMany({
      where: {
        studentId,
        periodId,
        subjectId: { not: null },
      },
    });
    return;
  }

  await prisma.gradeHistory.deleteMany({
    where: {
      studentId,
      periodId,
      AND: [
        {
          subjectId: {
            notIn: activeSubjectIds,
          },
        },
        {
          subjectId: {
            not: null,
          },
        },
      ],
    },
  });

  for (const performance of activeSubjectPerformances) {
    await prisma.gradeHistory.upsert({
      where: {
        studentId_subjectId_periodId: {
          studentId,
          subjectId: performance.subjectId,
          periodId,
        },
      },
      create: {
        studentId,
        subjectId: performance.subjectId,
        periodId,
        academicYearId,
        average: performance.average!,
        formulaVersion: analyticsData.formulaVersion,
      },
      update: {
        academicYearId,
        average: performance.average!,
        formulaVersion: analyticsData.formulaVersion,
      },
    });
  }
}

async function syncSubjectPerformances(
  analyticsId: string,
  analyticsData: StudentAnalyticsSnapshot
): Promise<void> {
  const activeSubjectIds = analyticsData.subjectPerformances.map(
    (performance) => performance.subjectId
  );

  if (activeSubjectIds.length === 0) {
    await prisma.subjectPerformance.deleteMany({
      where: { analyticsId },
    });
    return;
  }

  await prisma.subjectPerformance.deleteMany({
    where: {
      analyticsId,
      subjectId: {
        notIn: activeSubjectIds,
      },
    },
  });

  for (const performance of analyticsData.subjectPerformances) {
    await prisma.subjectPerformance.upsert({
      where: {
        analyticsId_subjectId: {
          analyticsId,
          subjectId: performance.subjectId,
        },
      },
      create: {
        analyticsId,
        subjectId: performance.subjectId,
        average: performance.average,
        gradesCount: performance.gradesCount,
        minGrade: performance.min,
        maxGrade: performance.max,
        standardDev: performance.standardDev,
        isStrength: performance.isStrength,
        isWeakness: performance.isWeakness,
        trend: performance.trend,
        progressionRate: performance.progressionRate,
        formulaVersion: analyticsData.formulaVersion,
      },
      update: {
        average: performance.average,
        gradesCount: performance.gradesCount,
        minGrade: performance.min,
        maxGrade: performance.max,
        standardDev: performance.standardDev,
        isStrength: performance.isStrength,
        isWeakness: performance.isWeakness,
        trend: performance.trend,
        progressionRate: performance.progressionRate,
        formulaVersion: analyticsData.formulaVersion,
      },
    });
  }
}

export async function persistStudentAnalyticsSnapshot(
  studentId: string,
  periodId: string,
  academicYearId: string
) {
  const analyticsData = await generateStudentAnalytics(
    studentId,
    periodId,
    academicYearId
  );

  const analytics = await prisma.studentAnalytics.upsert({
    where: {
      studentId_periodId: {
        studentId,
        periodId,
      },
    },
    create: {
      studentId,
      periodId,
      academicYearId,
      generalAverage: analyticsData.generalAverage,
      classRank: analyticsData.classRank,
      classSize: analyticsData.classSize,
      performanceLevel: analyticsData.performanceLevel,
      progressionRate: analyticsData.progressionRate,
      consistencyRate: analyticsData.consistencyRate,
      riskLevel: analyticsData.riskLevel,
      riskFactors: analyticsData.riskFactors,
      formulaVersion: analyticsData.formulaVersion,
    },
    update: {
      academicYearId,
      generalAverage: analyticsData.generalAverage,
      classRank: analyticsData.classRank,
      classSize: analyticsData.classSize,
      performanceLevel: analyticsData.performanceLevel,
      progressionRate: analyticsData.progressionRate,
      consistencyRate: analyticsData.consistencyRate,
      riskLevel: analyticsData.riskLevel,
      riskFactors: analyticsData.riskFactors,
      formulaVersion: analyticsData.formulaVersion,
      analyzedAt: new Date(),
    },
  });

  await syncSubjectPerformances(analytics.id, analyticsData);
  await syncGradeHistory(analyticsData);

  return prisma.studentAnalytics.findUnique({
    where: { id: analytics.id },
    include: analyticsInclude,
  });
}

async function getStudentPeriodsToSync(
  studentId: string,
  academicYearId: string
): Promise<string[]> {
  const [analyticsRows, grades] = await Promise.all([
    prisma.studentAnalytics.findMany({
      where: { studentId, academicYearId },
      select: { periodId: true },
    }),
    prisma.grade.findMany({
      where: {
        studentId,
        deletedAt: null,
        evaluation: {
          period: {
            academicYearId,
          },
        },
      },
      select: {
        evaluation: {
          select: { periodId: true },
        },
      },
    }),
  ]);

  return uniqueIds([
    ...analyticsRows.map((row) => row.periodId),
    ...grades.map((grade) => grade.evaluation.periodId),
  ]);
}

export async function syncFutureAnalyticsForStudents(
  studentIds: string[],
  academicYearId: string,
  afterSequence: number
): Promise<void> {
  // Avant toute lecture : les moyennes de classe partagées ne doivent pas
  // précéder l'écriture qui déclenche ce recalcul.
  invalidateClassAverages();
  const uniqueStudentIds = uniqueIds(studentIds);
  if (uniqueStudentIds.length === 0) return;

  const existingFutureAnalytics = await prisma.studentAnalytics.findMany({
    where: {
      studentId: { in: uniqueStudentIds },
      academicYearId,
      period: {
        sequence: { gt: afterSequence },
      },
    },
    select: {
      studentId: true,
      periodId: true,
    },
  });

  for (const analytics of existingFutureAnalytics) {
    await persistStudentAnalyticsSnapshot(
      analytics.studentId,
      analytics.periodId,
      academicYearId
    );
  }
}

export async function syncAnalyticsForClassPeriod(
  classId: string,
  periodId: string,
  academicYearId: string
): Promise<void> {
  // Avant toute lecture : les moyennes de classe partagées ne doivent pas
  // précéder l'écriture qui déclenche ce recalcul.
  invalidateClassAverages();
  const enrollments = await prisma.enrollment.findMany({
    where: {
      classId,
      academicYearId,
      status: "ACTIVE",
    },
    select: { studentId: true },
  });

  for (const enrollment of enrollments) {
    await persistStudentAnalyticsSnapshot(
      enrollment.studentId,
      periodId,
      academicYearId
    );
  }
}

export async function syncAnalyticsAfterGradeChange(
  evaluationId: string,
  changedStudentIds: string[]
): Promise<void> {
  // Avant toute lecture : les moyennes de classe partagées ne doivent pas
  // précéder l'écriture qui déclenche ce recalcul.
  invalidateClassAverages();
  const evaluation = await prisma.evaluation.findUnique({
    where: { id: evaluationId },
    select: {
      periodId: true,
      period: {
        select: {
          academicYearId: true,
          sequence: true,
        },
      },
    },
  });

  if (!evaluation || changedStudentIds.length === 0) return;

  const uniqueStudentIds = uniqueIds(changedStudentIds);

  // Sync affected students for the current period
  await Promise.all(uniqueStudentIds.map(studentId =>
    persistStudentAnalyticsSnapshot(
      studentId,
      evaluation.periodId,
      evaluation.period.academicYearId
    )
  ));

  // Sync affected students for future periods (to update progression/ranks)
  await syncFutureAnalyticsForStudents(
    uniqueStudentIds,
    evaluation.period.academicYearId,
    evaluation.period.sequence
  );
}

async function resolveAcademicYearsForStudentEvent(
  studentId: string,
  occurredAt: Date
): Promise<string[]> {
  const academicYears = await prisma.academicYear.findMany({
    where: {
      enrollments: {
        some: {
          studentId,
        },
      },
      startDate: { lte: occurredAt },
      endDate: { gte: occurredAt },
    },
    select: { id: true },
  });

  return academicYears.map((year) => year.id);
}

export async function syncAnalyticsAfterStudentActivityChange(
  studentIds: string[],
  occurredAt: Date
): Promise<void> {
  const uniqueStudentIds = uniqueIds(studentIds);
  if (uniqueStudentIds.length === 0) return;

  // Process students in parallel batches to avoid N*P*S sequential bottle-neck
  await Promise.all(uniqueStudentIds.map(async (studentId) => {
    const academicYearIds = await resolveAcademicYearsForStudentEvent(
      studentId,
      occurredAt
    );

    for (const academicYearId of academicYearIds) {
      const [periodIds, matchingPeriods] = await Promise.all([
        getStudentPeriodsToSync(studentId, academicYearId),
        prisma.period.findMany({
          where: {
            academicYearId,
            startDate: { lte: occurredAt },
            endDate: { gte: occurredAt },
          },
          select: { id: true },
        }),
      ]);

      const periodIdsToSync = uniqueIds([
        ...periodIds,
        ...matchingPeriods.map((period) => period.id),
      ]);

      // Batch analytics persistence for this student
      await Promise.all(periodIdsToSync.map(periodId =>
        persistStudentAnalyticsSnapshot(studentId, periodId, academicYearId)
      ));
    }
  }));
}
/** Élèves recalculés simultanément par la synchronisation d'un établissement. */
const SCHOOL_SYNC_CONCURRENCY = 4;

type SchoolSyncResult = { processed: number; errors: number };

/**
 * Recalculs d'établissement en cours (par processus) : plusieurs changements
 * de règles rapprochés empilaient autant de recalculs complets en parallèle
 * (audit 2026-10-14 : 3 enregistrements → > 20 min de CPU). Une demande
 * pendant un recalcul ne lance rien de plus : elle demande UN nouveau passage
 * à la fin de celui en cours, qui relit alors les derniers réglages.
 */
const runningSchoolSyncs = new Map<string, { run: Promise<SchoolSyncResult>; again: boolean }>();

export function syncAllStudentsForSchool(schoolId: string, academicYearId: string): Promise<SchoolSyncResult> {
  const key = `${schoolId}|${academicYearId}`;
  const running = runningSchoolSyncs.get(key);
  if (running) {
    running.again = true;
    return running.run;
  }
  const entry = { again: false, run: Promise.resolve<SchoolSyncResult>({ processed: 0, errors: 0 }) };
  entry.run = (async () => {
    try {
      let result: SchoolSyncResult;
      do {
        entry.again = false;
        // Nouvelle demande pendant le calcul : le tour en cours s'arrête au
        // prochain élève (ses résultats seraient de toute façon remplacés)
        // et le suivant repart avec les règles à jour.
        result = await syncAllStudentsForSchoolNow(schoolId, academicYearId, () => entry.again);
      } while (entry.again);
      return result;
    } finally {
      runningSchoolSyncs.delete(key);
    }
  })();
  runningSchoolSyncs.set(key, entry);
  return entry.run;
}

async function syncAllStudentsForSchoolNow(
  schoolId: string,
  academicYearId: string,
  superseded: () => boolean = () => false,
): Promise<SchoolSyncResult> {
  // Avant toute lecture : les moyennes de classe partagées ne doivent pas
  // précéder l'écriture qui déclenche ce recalcul.
  invalidateClassAverages();
  // Élèves regroupés par classe : le calcul d'une classe (partagé) sert à
  // tous ses élèves traités à la suite, au lieu d'être refait pour chacun.
  const enrollments = await prisma.enrollment.findMany({
    where: {
      class: { schoolId },
      academicYearId,
      status: "ACTIVE",
    },
    select: { studentId: true, classId: true },
    orderBy: [{ classId: "asc" }, { studentId: "asc" }],
  });

  // Périodes déjà commencées seulement. Un trimestre à venir n'a aucune note :
  // son instantané (moyenne vide, risque « aucun ») devenait le « dernier » de
  // chaque élève pour les tableaux de bord, qui affichaient alors « Moyenne — »
  // sur toutes les classes et 0 alerte (contrôle de la démonstration, phase 07).
  const periods = await prisma.period.findMany({
    where: { academicYearId, startDate: { lte: new Date() } },
    select: { id: true },
    orderBy: { sequence: "asc" },
  });

  let processed = 0;
  let errors = 0;

  // Audit N8 : 2 982 instantanés recalculés un par un (733 s mesurées). Les
  // élèves sont désormais traités par lots de SCHOOL_SYNC_CONCURRENCY en
  // parallèle (en deçà du pool de connexions, partagé avec l'application),
  // leurs périodes restant séquentielles et dans l'ordre. Un élève inscrit
  // deux fois n'est plus recalculé deux fois (même instantané).
  const studentIds = [...new Set(enrollments.map((enrollment) => enrollment.studentId))];
  await forEachWithConcurrency(studentIds, SCHOOL_SYNC_CONCURRENCY, async (studentId) => {
    if (superseded()) return;
    for (const period of periods) {
      try {
        await persistStudentAnalyticsSnapshot(studentId, period.id, academicYearId);
        processed++;
      } catch (err) {
        errors++;
        console.error(`Failed to sync student ${studentId} for period ${period.id}:`, err as Error);
      }
    }
  });

  return { processed, errors };
}
