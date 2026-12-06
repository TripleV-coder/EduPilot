/**
 * Contenu imprimé d'un bulletin (DECISIONS §9quinquies) : rien d'autre.
 *
 * Par matière : coefficient, MI, devoir 1, devoir 2, moyenne (primaire :
 * coefficient et moyenne seulement). En bas : moyenne générale, rang et effectif,
 * moyenne annuelle (dernier bulletin de l'année). Jamais d'absences, retards,
 * incidents, décision du conseil, appréciations, moyennes de classe, plus faible
 * ou plus forte moyenne, ni période précédente.
 */
import type { Cycle } from "./scope";

export interface PrintableSubject {
    subjectId: string;
    name: string;
    coefficient: number;
    mi: number | null;
    dev1: number | null;
    dev2: number | null;
    average: number | null;
    /** Nombre de devoirs et compositions comptés (le bulletin n'a que deux colonnes). */
    devoirCount: number;
}

export interface PrintableBulletin {
    student: { firstName: string; lastName: string; matricule: string };
    className: string;
    periodName: string;
    /** Numéro de la période dans l'année (1, 2, 3), pour comparer « 1er trimestre » à « T1 ». */
    periodSequence?: number | null;
    yearName: string;
    cycle: Cycle;
    subjects: PrintableSubject[];
    generalAverage: number | null;
    rank: number | null;
    classSize: number | null;
    /** Présent sur le dernier bulletin de l'année seulement. */
    annual: { average: number | null; isProvisional: boolean } | null;
}

/** Sous-ensemble du bulletin calculé par `buildBulletinFrom` nécessaire à l'impression. */
export interface BulletinSource {
    student: { firstName: string; lastName: string; matricule: string };
    class: { name: string; cycle: Cycle; classLevelId?: string };
    academicYear: string;
    period: string;
    periodSequence?: number | null;
    subjects: Array<{
        subjectId: string;
        subjectName: string;
        coefficient: number;
        average: number | null;
        interroAverage: number | null;
        devoir1: number | null;
        devoir2: number | null;
        devoirCount: number;
    }>;
    generalAverage: number | null;
    rank: number | string | null;
    classSize: number | null;
    annual: { average: number | null; isProvisional: boolean } | null;
}

export function toPrintable(b: BulletinSource): PrintableBulletin {
    const rank = b.rank === null || b.rank === undefined ? null : Number(b.rank);
    return {
        student: { firstName: b.student.firstName, lastName: b.student.lastName, matricule: b.student.matricule },
        className: b.class.name,
        periodName: b.period,
        periodSequence: b.periodSequence ?? null,
        yearName: b.academicYear,
        cycle: b.class.cycle,
        subjects: b.subjects.map((s) => ({
            subjectId: s.subjectId,
            name: s.subjectName,
            coefficient: s.coefficient,
            mi: s.interroAverage,
            dev1: s.devoir1,
            dev2: s.devoir2,
            average: s.average,
            devoirCount: s.devoirCount,
        })),
        generalAverage: b.generalAverage,
        rank: rank !== null && Number.isFinite(rank) ? rank : null,
        classSize: b.classSize,
        annual: b.annual ? { average: b.annual.average, isProvisional: b.annual.isProvisional } : null,
    };
}

/**
 * Tout ce que le bulletin imprime, et rien d'autre (l'empreinte scellée = ce qui est imprimé) : identité de
 * l'élève, classe, période, année, matières (noms compris), nombres, rang, effectif, moyenne annuelle.
 */
export function printedContent(p: PrintableBulletin) {
    const secondary = p.cycle !== "PRIMARY";
    return {
        cycle: p.cycle,
        student: { lastName: p.student.lastName, firstName: p.student.firstName, matricule: p.student.matricule },
        className: p.className,
        period: p.periodName,
        year: p.yearName,
        subjects: [...p.subjects]
            .sort((a, b) => a.subjectId.localeCompare(b.subjectId))
            .map((s) => ({
                subjectId: s.subjectId,
                name: s.name,
                coefficient: s.coefficient,
                ...(secondary ? { mi: s.mi, dev1: s.dev1, dev2: s.dev2 } : {}),
                average: s.average,
            })),
        generalAverage: p.generalAverage,
        rank: p.rank,
        classSize: p.classSize,
        annualAverage: p.annual ? p.annual.average : null,
    };
}
