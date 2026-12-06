/**
 * Production du bulletin d'un élève pour une période (DECISIONS §9quinquies).
 *
 *  - classe → modèle de l'école (série > niveau > cycle) ; aucun modèle → bulletin standard ;
 *  - un modèle qui n'est pas PROUVÉ (ou dont la mise en page a changé depuis la preuve) ne
 *    produit RIEN : refus expliqué, jamais de repli silencieux ;
 *  - bulletin signé : signature, cachet et code QR de vérification dans la zone repérée.
 */
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { siteUrl } from "@/lib/seo/site-url";
import { readAsset } from "./settings";
import { getBulletinSeal } from "./signing";
import { bulletinSealPayload, computeBulletinHash } from "./seal";
import { evaluateTemplate } from "./model/status";
import { renderBulletin, type SealAssets } from "./model/render";
import { buildStandardTemplate } from "./model/standard";
import { toPrintable } from "./model/printable";
import { pickTemplateFor } from "./model/scope";
import { layoutOf, loadLevels, scopeOf } from "./model/service";
import { readTemplateFile } from "./model/service";
import type { Refusal } from "./model/plan";
import prisma from "@/lib/prisma";

export type GenerateResult =
    | { ok: true; pdf: Uint8Array; source: "MODELE" | "STANDARD"; templateName: string | null; warnings: string[]; fileName: string }
    | { ok: false; status: number; error: string; refusals: Refusal[] };

const fail = (status: number, error: string, refusals: Refusal[] = []): GenerateResult => ({ ok: false, status, error, refusals });

export interface GenerateOptions {
    /** Octets des modèles déjà lus (production d'une classe entière : un seul accès au fichier par modèle). */
    fileCache?: Map<string, Uint8Array>;
    /** Aperçu d'un modèle précis, même brouillon (écran des modèles) : jamais signé. */
    previewTemplateId?: string;
}

export async function generateBulletinPdf(expectedSchoolId: string | null, studentId: string, periodId: string, options: GenerateOptions = {}): Promise<GenerateResult> {
    const student = await loadBulletinStudent(studentId, periodId);
    if (!student) return fail(404, "Élève introuvable.");
    const bulletin = await buildBulletinFrom(student, studentId, periodId);
    if (!bulletin || (expectedSchoolId !== null && bulletin.class.schoolId !== expectedSchoolId)) return fail(404, "Bulletin introuvable pour cet élève et cette période.");
    // École de la classe de CETTE période (après un transfert, un ancien bulletin garde son école)
    const schoolId = bulletin.class.schoolId;
    const printable = toPrintable(bulletin);
    const fileName = `bulletin-${bulletin.student.lastName}-${bulletin.student.firstName}-${bulletin.period}`.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();

    let template;
    let templateName: string | null = null;
    let source: "MODELE" | "STANDARD" = "STANDARD";

    const rows = await prisma.bulletinTemplate.findMany({ where: { schoolId, status: { not: "ARCHIVED" } } });
    const levels = await loadLevels(schoolId);
    let chosen = options.previewTemplateId ? rows.find((r) => r.id === options.previewTemplateId) : undefined;
    if (options.previewTemplateId && !chosen) return fail(404, "Modèle introuvable.");
    if (!chosen) {
        const picked = pickTemplateFor(
            rows.map((r) => ({ row: r, name: r.name, scope: scopeOf(r) })),
            { classLevelId: bulletin.class.classLevelId, cycle: bulletin.class.cycle, name: bulletin.class.name },
        );
        if (!picked.ok && picked.reason === "CONFLICT") return fail(409, picked.error);
        if (picked.ok) chosen = picked.template.row;
    }

    if (chosen) {
        const layout = layoutOf(chosen);
        if (!options.previewTemplateId) {
            const evaluation = evaluateTemplate({ layout, scope: scopeOf(chosen), proof: (chosen.proofReport as never) ?? null }, levels);
            if (evaluation.status !== "PROVEN" || chosen.status !== "PROVEN") {
                return fail(409, `Le modèle « ${chosen.name} » n'est pas encore prouvé : aucun bulletin n'est produit tant que les cases ne sont pas confirmées (Paramètres → Bulletin).`, [
                    { code: "CASE_INTROUVABLE", message: evaluation.status === "DRAFT" ? evaluation.reasons.join(" ") : "État du modèle à confirmer." },
                ]);
            }
        }
        let bytes = options.fileCache?.get(chosen.id);
        if (!bytes) {
            const file = await readTemplateFile(schoolId, chosen);
            if (!file) return fail(500, "Le fichier du modèle est introuvable : déposez-le de nouveau.");
            bytes = new Uint8Array(file.data);
            options.fileCache?.set(chosen.id, bytes);
        }
        template = { kind: chosen.sourceKind === "PDF" ? ("PDF" as const) : ("IMAGE" as const), bytes, layout };
        templateName = chosen.name;
        source = "MODELE";
    } else {
        template = await buildStandardTemplate({ name: bulletin.school?.name ?? "Établissement", address: bulletin.school?.address }, printable);
    }

    // Scellé : signature, cachet et code QR seulement si le bulletin est signé et inchangé
    let seal: SealAssets | null = null;
    if (!options.previewTemplateId) {
        const state = await getBulletinSeal(schoolId, studentId, periodId, computeBulletinHash(studentId, periodId, bulletinSealPayload(bulletin)));
        if (state.state === "SIGNED" && "verificationPath" in state) {
            const [signature, stamp] = await Promise.all([readAsset(schoolId, "signature"), readAsset(schoolId, "stamp")]);
            seal = {
                signature: signature ? new Uint8Array(signature.data) : null,
                stamp: stamp ? new Uint8Array(stamp.data) : null,
                qrText: new URL(state.verificationPath, siteUrl()).toString(),
            };
        }
    }

    const result = await renderBulletin(template, printable, seal);
    if (!result.ok) return fail(422, result.refusals[0]?.message ?? "Bulletin non produit.", result.refusals);
    return { ok: true, pdf: result.pdf, source, templateName, warnings: result.warnings, fileName };
}
