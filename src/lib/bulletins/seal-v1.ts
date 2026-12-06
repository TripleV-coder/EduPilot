/**
 * Contenu scellé VERSION 1 (bulletins signés avant le 2026-12-08) : notes, moyennes, rang, appréciations,
 * décision du conseil et vie scolaire. Conservé tel quel pour que les bulletins déjà signés restent
 * « signés » tant que CE contenu ne change pas : la version est stockée avec chaque signature
 * (`DocumentSignature.hashVersion`) et la comparaison se fait avec la version de la signature.
 * Aucune signature n'est effacée ni réécrite.
 */
interface SealGrade {
    title?: string | null;
    value?: number | null;
    maxGrade?: number | null;
    status?: string | null;
    isAbsent?: boolean;
    isExcused?: boolean;
}

interface SealSubject {
    subjectId: string;
    coefficient?: number | null;
    average?: number | null;
    interroAverage?: number | null;
    appreciation?: string | null;
    grades?: SealGrade[];
}

export interface SealableBulletinV1 {
    subjects: SealSubject[];
    generalAverage?: number | null;
    rank?: string | number | null;
    classSize?: number | null;
    appreciation?: string | null;
    councilValidated?: boolean;
    councilDecision?: string | null;
    annual?: { average: number | null; rank: number | null; isProvisional?: boolean } | null;
    promotionRank?: number | null;
    vieScolaire?: { absences: number; lates: number; excused: number; incidents: number } | null;
}

export function bulletinSealPayloadV1(bulletin: SealableBulletinV1) {
    return {
        subjects: [...bulletin.subjects]
            .sort((a, b) => a.subjectId.localeCompare(b.subjectId))
            .map((s) => ({
                subjectId: s.subjectId,
                coefficient: s.coefficient ?? null,
                average: s.average ?? null,
                interroAverage: s.interroAverage ?? null,
                appreciation: s.appreciation ?? null,
                grades: (s.grades ?? []).map((g) => ({
                    title: g.title ?? null,
                    value: g.value ?? null,
                    maxGrade: g.maxGrade ?? null,
                    status: g.status ?? null,
                    isAbsent: g.isAbsent ?? false,
                    isExcused: g.isExcused ?? false,
                })),
            })),
        generalAverage: bulletin.generalAverage ?? null,
        rank: bulletin.rank === undefined || bulletin.rank === null ? null : String(bulletin.rank),
        classSize: bulletin.classSize ?? null,
        appreciation: bulletin.appreciation ?? null,
        councilValidated: bulletin.councilValidated ?? false,
        councilDecision: bulletin.councilDecision ?? null,
        annual: bulletin.annual
            ? { average: bulletin.annual.average ?? null, rank: bulletin.annual.rank ?? null, isProvisional: bulletin.annual.isProvisional ?? false }
            : null,
        promotionRank: bulletin.promotionRank ?? null,
        vieScolaire: bulletin.vieScolaire
            ? {
                  absences: bulletin.vieScolaire.absences,
                  lates: bulletin.vieScolaire.lates,
                  excused: bulletin.vieScolaire.excused,
                  incidents: bulletin.vieScolaire.incidents,
              }
            : null,
    };
}
