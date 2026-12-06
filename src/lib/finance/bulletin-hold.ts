/**
 * Rétention du bulletin pour impayé (`finance.holdBulletinIfUnpaid`, défaut 0).
 *
 * Retenir = ne pas REMETTRE le bulletin à la famille. La direction et les
 * enseignants le voient toujours (conseil de classe, impression), sinon
 * l'école ne pourrait plus travailler sur ses propres résultats.
 * Seuls les frais obligatoires comptent.
 *
 * Callers : GET /api/bulletins, GET /api/grades/report-cards.
 */
import { NextResponse } from "next/server";
import { getSchoolParameters } from "@/lib/schools/school-parameters-store";
import { computeStudentBalances } from "@/lib/finance/expected-fees";

export async function bulletinHeldForFamily(
    role: string | null | undefined,
    studentId: string,
    schoolId: string,
): Promise<NextResponse | null> {
    if (role !== "PARENT" && role !== "STUDENT") return null;
    const params = await getSchoolParameters(schoolId);
    if (params.finance.holdBulletinIfUnpaid !== 1) return null;
    const balances = await computeStudentBalances(studentId);
    const unpaid = balances
        .filter((row) => row.isRequired)
        .reduce((sum, row) => sum + Math.max(0, row.remaining), 0);
    if (unpaid <= 0) return null;
    return NextResponse.json(
        {
            error: "Bulletin non remis : un reste à payer obligatoire est enregistré. Rapprochez-vous de l'économat.",
            code: "BULLETIN_HELD_UNPAID",
            unpaid,
        },
        { status: 402 },
    );
}
