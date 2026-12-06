import { describe, it, expect } from "vitest";
import { formatKeptAt, summarizeKept, formatBannerText } from "@/lib/offline/summaries";
import type { RecalledEntry } from "@/lib/offline/vault";

const at = new Date(2026, 11, 6, 8, 5).getTime(); // heure locale : 06/12/2026 08:05

const entry = (url: string, category: RecalledEntry["category"], data: unknown, savedAt = at): RecalledEntry => ({ url, category, data, savedAt });

describe("dates affichées", () => {
    it("formate JJ/MM à HH:MM", () => {
        expect(formatKeptAt(at)).toBe("06/12 à 08:05");
    });
    it("phrase du bandeau", () => {
        expect(formatBannerText(at)).toBe("Données du 06/12 à 08:05 — hors connexion");
    });
});

describe("résumé des données gardées", () => {
    it("emploi du temps : par jour, trié par heure", () => {
        const s = summarizeKept([
            entry("/api/schedules", "schedule", [
                { id: "2", dayOfWeek: 2, startTime: "10:00", endTime: "11:00", room: "B2", class: { name: "CM1" }, classSubject: { subject: { name: "Maths" } } },
                { id: "1", dayOfWeek: 1, startTime: "08:00", endTime: "09:00", room: "A1", class: { name: "CM1" }, classSubject: { subject: { name: "Français" } } },
                { id: "3", dayOfWeek: 1, startTime: "07:00", endTime: "08:00", room: "A1", class: { name: "CM1" }, classSubject: { subject: { name: "Dessin" } } },
            ]),
        ]);
        const schedule = s.find((x) => x.category === "schedule")!;
        expect(schedule.label).toBe("Emploi du temps");
        expect(schedule.blocks).toHaveLength(1);
        const rows = schedule.blocks[0].rows;
        expect(rows.map((r) => r.title)).toEqual(["Lundi 07:00–08:00 · Dessin", "Lundi 08:00–09:00 · Français", "Mardi 10:00–11:00 · Maths"]);
        expect(rows[1].detail).toBe("CM1 · salle A1");
    });

    it("notes : valeur sur barème, absence, plus récentes d'abord", () => {
        const s = summarizeKept([
            entry("/api/grades?studentId=s1", "grades", {
                data: [
                    { id: "a", value: 14, maxValue: 20, date: "2026-11-01T00:00:00.000Z", subject: { name: "Maths" }, evaluationType: { name: "Devoir" } },
                    { id: "b", value: null, maxValue: 20, isAbsent: true, date: "2026-11-10T00:00:00.000Z", subject: { name: "SVT" } },
                ],
            }),
        ]);
        const rows = s[0].blocks[0].rows;
        expect(rows[0].title).toBe("SVT");
        expect(rows[0].detail).toContain("Absent");
        expect(rows[1].title).toBe("Maths");
        expect(rows[1].value).toBe("14 / 20");
    });

    it("devoirs : titre, matière, échéance", () => {
        const s = summarizeKept([
            entry("/api/homework?limit=100", "homework", {
                data: [{ id: "h", title: "Exercices 4 à 8", dueDate: "2026-12-10T00:00:00.000Z", classSubject: { subject: { name: "Maths" } } }],
            }),
        ]);
        expect(s[0].blocks[0].rows[0].title).toBe("Exercices 4 à 8");
        expect(s[0].blocks[0].rows[0].detail).toContain("Maths");
    });

    it("solde par enfant et historique des paiements", () => {
        const s = summarizeKept([
            entry("/api/finance/my-children", "finance", {
                children: [{ studentId: "s1", firstName: "Awa", lastName: "Kora", schoolName: "École A", remaining: 80000, reserved: 0 }],
            }),
            entry("/api/finance/my-payments", "finance", {
                totalPending: 80000,
                totalPaid: 120000,
                payments: [{ id: "p1", feeName: "Scolarité (Awa)", amount: 50000, date: "2026-10-01T00:00:00.000Z", method: "Mobile Money" }],
            }),
        ]);
        const finance = s.find((x) => x.category === "finance")!;
        const text = JSON.stringify(finance);
        expect(text).toContain("Awa Kora");
        expect(text).toContain("Reste à payer");
        expect(text).toContain("Scolarité (Awa)");
        expect(text).toContain("Mobile Money");
    });

    it("bulletin : moyenne, rang et appréciation", () => {
        const s = summarizeKept([
            entry("/api/bulletins?periodId=p1&studentId=s1", "bulletins", {
                student: { firstName: "Awa", lastName: "Kora" },
                period: "Trimestre 1",
                academicYear: "2026-2027",
                generalAverage: 13.45,
                rank: 4,
                classSize: 32,
                appreciation: "Assez bien",
                class: { name: "CM1 — A" },
            }),
        ]);
        const row = s[0].blocks[0].rows[0];
        expect(row.title).toBe("Awa Kora · Trimestre 1");
        expect(row.value).toBe("13,45 / 20");
        expect(row.detail).toContain("4e sur 32");
        expect(row.detail).toContain("Assez bien");
    });

    it("tolère des données inattendues sans lever d'erreur", () => {
        const s = summarizeKept([
            entry("/api/schedules", "schedule", "n'importe quoi"),
            entry("/api/grades?studentId=s1", "grades", null),
            entry("/api/homework", "homework", { data: [null, 3, {}] }),
        ]);
        expect(Array.isArray(s)).toBe(true);
    });

    it("ne produit aucune section pour un coffre vide", () => {
        expect(summarizeKept([])).toEqual([]);
    });
});
