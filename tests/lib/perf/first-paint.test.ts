import { describe, expect, it } from "vitest";

import {
    asList,
    buildRollCall,
    chosenClassId,
    classesListKey,
    cursorPageKey,
    defaultPeriodId,
    financeDashboardKey,
} from "@/lib/perf/first-paint";

describe("premier affichage (PERF-01)", () => {
    it("construit la clé de la première page élèves telle que le hook de pagination", () => {
        expect(cursorPageKey("/api/students?", 30)).toBe("/api/students?limit=30");
        expect(cursorPageKey("/api/students?", 30, "abc")).toBe("/api/students?limit=30&cursor=abc");
    });

    it("omet l'année et la période tant qu'elles valent « toutes »", () => {
        expect(financeDashboardKey("ecole-1")).toBe("/api/finance/dashboard?schoolId=ecole-1");
        expect(financeDashboardKey("ecole-1", "annee-2", "ALL")).toBe(
            "/api/finance/dashboard?schoolId=ecole-1&academicYearId=annee-2",
        );
    });

    it("limite l'enseignant à ses classes", () => {
        expect(classesListKey("TEACHER")).toBe("/api/classes?mine=1");
        expect(classesListKey("DIRECTOR")).toBe("/api/classes");
    });

    it("lit un tableau ou une page { data }", () => {
        expect(asList([{ id: "a" }, { id: 1 }, null])).toEqual([{ id: "a" }]);
        expect(asList({ data: [{ id: "b", name: "6e A" }] })).toEqual([{ id: "b", name: "6e A" }]);
        expect(asList({ error: "non" })).toEqual([]);
    });

    it("ouvre la classe demandée, sinon la seule classe", () => {
        const classes = [{ id: "c1" }, { id: "c2" }];
        expect(chosenClassId(classes, "c2")).toBe("c2");
        expect(chosenClassId(classes, "absente")).toBe("");
        expect(chosenClassId([{ id: "seule" }], undefined)).toBe("seule");
    });

    it("reconnaît la période qui contient la date du jour", () => {
        const now = new Date("2026-11-15T12:00:00.000Z").getTime();
        expect(
            defaultPeriodId(
                [
                    { id: "passee", startDate: "2026-09-01", endDate: "2026-10-01" },
                    { id: "en-cours", startDate: "2026-11-01", endDate: "2026-12-20" },
                ],
                now,
            ),
        ).toBe("en-cours");
    });

    it("compose la feuille d'appel sans perdre une absence déjà notée", () => {
        const built = buildRollCall(
            [
                { id: "e1", user: { firstName: "Awa", lastName: "Dossou" } },
                { id: "e2", matricule: "MAT-2", user: { firstName: "Bio", lastName: "Kouassi" } },
            ],
            [{ studentId: "e2", status: "ABSENT", reason: "Maladie" }],
        );
        expect(built.orderedIds).toEqual(["e1", "e2"]);
        expect(built.callRecorded).toBe(true);
        expect(built.records.e1.status).toBe("PRESENT");
        expect(built.records.e2).toMatchObject({
            studentName: "Kouassi Bio",
            status: "ABSENT",
            notes: "Maladie",
            matricule: "MAT-2",
        });
    });
});
