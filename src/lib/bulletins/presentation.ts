/**
 * Mise en forme d'un bulletin : réglages de l'école et scellé en vigueur.
 * Ajouté à la réponse de chaque route de bulletin pour que l'élève, la famille
 * et la direction voient le même document.
 */
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { loadDesign } from "./settings";
import { getBulletinSeal } from "./signing";
import { bulletinSealPayload, computeBulletinHash, type SealableBulletin } from "./seal";

export async function loadBulletinPresentation(schoolId: string, studentId: string, periodId: string, bulletin: SealableBulletin) {
    const [design, seal] = await Promise.all([
        loadDesign(schoolId),
        getBulletinSeal(schoolId, studentId, periodId, computeBulletinHash(studentId, periodId, bulletinSealPayload(bulletin))),
    ]);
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
    const student = await loadBulletinStudent(studentId, periodId);
    const bulletin = student && student.schoolId === schoolId ? await buildBulletinFrom(student, studentId, periodId) : null;
    if (!bulletin) {
        const design = await loadDesign(schoolId);
        return { design, seal: { state: "UNSIGNED" as const }, signatureImageUrl: null, stampImageUrl: null };
    }
    return loadBulletinPresentation(schoolId, studentId, periodId, bulletin);
}
