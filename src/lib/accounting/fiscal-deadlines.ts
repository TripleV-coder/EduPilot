import { z } from "zod";

/**
 * Échéances fiscales et sociales propres à chaque école (décision du
 * 2026-12-06). Aucune échéance par défaut : les dates dépendent du régime de
 * l'école (DGI, CNSS) et ne doivent jamais être inventées.
 *
 * Rangées dans ConfigOption (catégorie réservée, modifiable seulement par
 * l'API dédiée). Une règle = un libellé, un jour du mois et, soit un mois
 * précis (échéance annuelle), soit aucun (échéance mensuelle).
 */
export const FISCAL_DEADLINE_CATEGORY = "FISCAL_DEADLINE";

export const fiscalDeadlineInputSchema = z.object({
    label: z.string().trim().min(1, "Libellé requis").max(120),
    day: z.number().int().min(1, "Jour entre 1 et 31").max(31, "Jour entre 1 et 31"),
    /** 1 à 12 ; null = chaque mois. */
    month: z.number().int().min(1).max(12).nullable(),
});
export type FiscalDeadlineInput = z.infer<typeof fiscalDeadlineInputSchema>;

const metadataSchema = z.object({
    day: z.number().int().min(1).max(31),
    month: z.number().int().min(1).max(12).nullable(),
});

export type FiscalDeadlineRule = { id: string; label: string; day: number; month: number | null };
export type UpcomingDeadline = FiscalDeadlineRule & { dueDate: string; daysLeft: number };

/** Lecture d'une option stockée ; une métadonnée invalide est ignorée (jamais devinée). */
export function ruleFromOption(option: { id: string; label: string; metadata: unknown }): FiscalDeadlineRule | null {
    const parsed = metadataSchema.safeParse(option.metadata);
    if (!parsed.success) return null;
    return { id: option.id, label: option.label, day: parsed.data.day, month: parsed.data.month };
}

/** Jour borné au dernier jour du mois (31 → 30 avril, 28/29 février). */
function dateIn(year: number, monthIndex: number, day: number): Date {
    const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, monthIndex, Math.min(day, last)));
}

/** Prochaine occurrence, aujourd'hui compris (dates en UTC, au jour près). */
export function nextOccurrence(rule: Pick<FiscalDeadlineRule, "day" | "month">, today: Date): Date {
    const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const year = today.getUTCFullYear();
    if (rule.month === null) {
        const thisMonth = dateIn(year, today.getUTCMonth(), rule.day);
        return thisMonth.getTime() >= start ? thisMonth : dateIn(year, today.getUTCMonth() + 1, rule.day);
    }
    const thisYear = dateIn(year, rule.month - 1, rule.day);
    return thisYear.getTime() >= start ? thisYear : dateIn(year + 1, rule.month - 1, rule.day);
}

/** Échéances triées de la plus proche à la plus lointaine. */
export function upcomingDeadlines(rules: FiscalDeadlineRule[], today: Date): UpcomingDeadline[] {
    const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    return rules
        .map((rule) => {
            const due = nextOccurrence(rule, today);
            return { ...rule, dueDate: due.toISOString().slice(0, 10), daysLeft: Math.round((due.getTime() - start) / 86_400_000) };
        })
        .sort((a, b) => a.daysLeft - b.daysLeft || a.label.localeCompare(b.label, "fr"));
}
