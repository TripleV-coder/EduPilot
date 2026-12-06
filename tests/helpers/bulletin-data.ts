import type { PrintableBulletin, PrintableSubject } from "@/lib/bulletins/model/printable";
import type { Cycle } from "@/lib/bulletins/model/scope";

export const MATH: PrintableSubject = { subjectId: "s-math", name: "Mathématiques", coefficient: 4, mi: 13.5, dev1: 12, dev2: 14.25, average: 13.25, devoirCount: 2 };
export const FR: PrintableSubject = { subjectId: "s-fr", name: "Français", coefficient: 4, mi: 11, dev1: 10.5, dev2: 12, average: 11.17, devoirCount: 2 };
export const ANG: PrintableSubject = { subjectId: "s-ang", name: "Anglais", coefficient: 2, mi: 15, dev1: 16, dev2: 14, average: 15, devoirCount: 2 };

export function printable(overrides: Partial<PrintableBulletin> = {}, cycle: Cycle = "SECONDARY_COLLEGE"): PrintableBulletin {
    return {
        student: { firstName: "Marie-Claire", lastName: "Adjovi", matricule: "BJ-2026-00077" },
        className: "5ème B",
        periodName: "2e trimestre",
        yearName: "2026-2027",
        cycle,
        subjects: [MATH, FR, ANG],
        generalAverage: 12.86,
        rank: 3,
        classSize: 41,
        annual: null,
        ...overrides,
    };
}
