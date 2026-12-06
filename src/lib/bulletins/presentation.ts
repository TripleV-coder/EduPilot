/**
 * Mise en forme d'un bulletin : réglages de l'école et scellé en vigueur.
 * Ajouté à la réponse de chaque route de bulletin pour que l'élève, la famille
 * et la direction voient le même document.
 */
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { logger } from "@/lib/utils/logger";
import { resolveDesign } from "./design";
import { loadDesign } from "./settings";
import { getBulletinSeal } from "./signing";
import { bulletinSealPayload, computeBulletinHash, type SealableBulletin } from "./seal";

/** Mise en forme de repli : modèle officiel, bulletin présenté comme non signé. */
function fallbackPresentation() {
    return {
        design: resolveDesign(null),
        seal: { state: "UNSIGNED" as const },
        signatureImageUrl: null,
        stampImageUrl: null,
    };
}

export async function loadBulletinPresentation(schoolId: string, studentId: string, periodId: string, bulletin: SealableBulletin) {
    let design: Awaited<ReturnType<typeof loadDesign>>;
    let seal: Awaited<ReturnType<typeof getBulletinSeal>>;
    try {
        [design, seal] = await Promise.all([
            loadDesign(schoolId),
            getBulletinSeal(schoolId, studentId, periodId, computeBulletinHash(studentId, periodId, bulletinSealPayload(bulletin))),
        ]);
    } catch (error) {
        // Les réglages ou le scellé indisponibles ne doivent jamais empêcher la consultation des notes
        logger.error("Mise en forme du bulletin indisponible", error as Error);
        return fallbackPresentation();
    }
    return {
        design,
        seal,
        // Images de signature et de cachet : seulement sur un bulletin réellement scellé
        signatureImageUrl: seal.state === "SIGNED" && design.hasSignatureImage ? "/api/bulletins/settings/assets/signature" : null,
        stampImageUrl: seal.state === "SIGNED" && design.hasStampImage && design.showStamp ? "/api/bulletins/settings/assets/stamp" : null,
    };
}

/**
 * Même mise en forme pour les routes qui ne construisent pas le bulletin avec
 * `buildBulletinFrom` (export des bulletins) : il est reconstruit ici pour que
 * l'état du scellé soit calculé sur le même contenu.
 */
export async function loadPresentationForStudent(schoolId: string, studentId: string, periodId: string) {
    let bulletin: Awaited<ReturnType<typeof buildBulletinFrom>> = null;
    try {
        const student = await loadBulletinStudent(studentId, periodId);
        const built = student ? await buildBulletinFrom(student, studentId, periodId) : null;
        bulletin = built && built.class.schoolId === schoolId ? built : null;
    } catch (error) {
        logger.error("Mise en forme du bulletin indisponible", error as Error);
    }
    if (!bulletin) return fallbackPresentation();
    return loadBulletinPresentation(schoolId, studentId, periodId, bulletin);
}
