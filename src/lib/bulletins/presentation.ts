/**
 * État du scellé de signature d'un bulletin, ajouté à la réponse des routes de bulletin pour
 * que l'élève, la famille et la direction voient le même état. L'apparence du bulletin n'est plus
 * un réglage : c'est le modèle déposé par l'école (voir generate.ts).
 */
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { logger } from "@/lib/utils/logger";
import { getBulletinSeal } from "./signing";
import { bulletinSealPayload, computeBulletinHash, type SealableBulletin } from "./seal";

const unsigned = () => ({ seal: { state: "UNSIGNED" as const } });

export async function loadBulletinPresentation(schoolId: string, studentId: string, periodId: string, bulletin: SealableBulletin) {
    try {
        const seal = await getBulletinSeal(schoolId, studentId, periodId, computeBulletinHash(studentId, periodId, bulletinSealPayload(bulletin)));
        return { seal };
    } catch (error) {
        // Le scellé indisponible ne doit jamais empêcher la consultation des notes
        logger.error("Scellé du bulletin indisponible", error as Error);
        return unsigned();
    }
}

/** Même chose pour les routes qui ne construisent pas le bulletin avec `buildBulletinFrom`. */
export async function loadPresentationForStudent(schoolId: string, studentId: string, periodId: string) {
    try {
        const student = await loadBulletinStudent(studentId, periodId);
        const built = student ? await buildBulletinFrom(student, studentId, periodId) : null;
        if (!built || built.class.schoolId !== schoolId) return unsigned();
        return loadBulletinPresentation(schoolId, studentId, periodId, built);
    } catch (error) {
        logger.error("Scellé du bulletin indisponible", error as Error);
        return unsigned();
    }
}
