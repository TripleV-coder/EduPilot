/**
 * Signature des bulletins d'une classe.
 *
 * Règles (DECISIONS §9ter) :
 *  - possible seulement APRÈS validation du conseil de classe de la période ;
 *  - chaque bulletin est scellé par l'empreinte SHA-256 de son contenu ;
 *  - un bulletin modifié après signature est détecté (empreinte différente) et
 *    se re-signe : l'ancienne signature est marquée « remplacée », jamais effacée ;
 *  - signataire = chef d'établissement, ou délégué pour cette période.
 */
import prisma from "@/lib/prisma";
import { hashIp, getSignatureSalt } from "@/lib/signatures/signature";
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { bulletinDocId, verificationPath } from "./seal";
import { CURRENT_HASH_VERSION, hashForVersion, sealHashes, type SealHashes } from "./seal-hashes";
import { resolveSigningAuthority, type SigningAuthority } from "./delegations";
import { enrolledDuringPeriod } from "@/lib/academic/class-averages";

export type SealState = "SIGNED" | "MODIFIED" | "UNSIGNED";

export interface ClassSealStatus {
    classId: string;
    periodId: string;
    councilValidated: boolean;
    total: number;
    signed: number;
    modified: number;
    unsigned: number;
    /** Empreintes actuelles, par élève (usage interne). */
    entries: { studentId: string; hash: string; state: SealState; signatureId: string | null }[];
}

export type SignResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const CHUNK = 6;

async function inChunks<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = [];
    for (let i = 0; i < items.length; i += CHUNK) {
        out.push(...(await Promise.all(items.slice(i, i + CHUNK).map(fn))));
    }
    return out;
}

/** Classe et période de CETTE école, sinon null (jamais d'accès entre écoles). */
async function loadScope(schoolId: string, classId: string, periodId: string) {
    const [klass, period] = await Promise.all([
        prisma.class.findFirst({ where: { id: classId, schoolId }, select: { id: true, name: true } }),
        prisma.period.findFirst({ where: { id: periodId, academicYear: { schoolId } }, select: { id: true, name: true, academicYearId: true, endDate: true } }),
    ]);
    if (!klass || !period) return null;
    return { klass, period };
}

/** État du scellé de chaque élève actif de la classe, par rapport au contenu actuel. */
export async function getClassSealStatus(schoolId: string, classId: string, periodId: string): Promise<SignResult<ClassSealStatus>> {
    const scope = await loadScope(schoolId, classId, periodId);
    if (!scope) return { ok: false, status: 404, error: "Classe ou période introuvable dans cet établissement." };

    const council = await prisma.classCouncil.findUnique({
        where: { classId_periodId: { classId, periodId } },
        select: { id: true },
    });

    // Élèves de la classe pendant la période, même après le passage de fin
    // d'année ou un départ ultérieur (la classe appartient à cette école).
    const enrollments = await prisma.enrollment.findMany({
        where: { classId, academicYearId: scope.period.academicYearId, ...enrolledDuringPeriod(scope.period.endDate) },
        select: { studentId: true },
    });
    const studentIds = [...new Set(enrollments.map((e) => e.studentId))];

    const current = await prisma.documentSignature.findMany({
        where: { schoolId, docType: "REPORT_CARD", supersededAt: null, docId: { in: studentIds.map((id) => bulletinDocId(id, periodId)) } },
        select: { id: true, docId: true, contentHash: true, hashVersion: true },
    });
    const byDoc = new Map(current.map((s) => [s.docId, s]));

    const computed = await inChunks(studentIds, async (studentId) => {
        const student = await loadBulletinStudent(studentId, periodId);
        if (!student) return null;
        const bulletin = await buildBulletinFrom(student, studentId, periodId);
        if (!bulletin) return null;
        const hashes = await sealHashes(schoolId, studentId, periodId, bulletin);
        const signature = byDoc.get(bulletinDocId(studentId, periodId)) ?? null;
        // Une signature se compare à l'empreinte de SA version ; une nouvelle signature utilise la version courante
        const state: SealState = !signature ? "UNSIGNED" : signature.contentHash === hashForVersion(hashes, signature.hashVersion) ? "SIGNED" : "MODIFIED";
        return { studentId, hash: hashes.v2, state, signatureId: signature?.id ?? null };
    });
    const entries = computed.filter((e): e is NonNullable<typeof e> => e !== null);

    return {
        ok: true,
        value: {
            classId,
            periodId,
            councilValidated: Boolean(council),
            total: entries.length,
            signed: entries.filter((e) => e.state === "SIGNED").length,
            modified: entries.filter((e) => e.state === "MODIFIED").length,
            unsigned: entries.filter((e) => e.state === "UNSIGNED").length,
            entries,
        },
    };
}

export interface Signer {
    id: string;
    role: string;
    /** Adresse IP de la requête (haché avant stockage). */
    ip: string;
}

export interface SignClassOutcome {
    signed: number;
    resigned: number;
    unchanged: number;
    skipped: number;
    via: "CHIEF" | "DELEGATE";
    delegationId: string | null;
    classId: string;
    periodId: string;
    className: string;
    periodName: string;
}

/** Vérifie les droits de signature (conseil validé, chef ou délégué de la période). */
export async function checkCanSign(
    schoolId: string,
    classId: string,
    periodId: string,
    signer: Pick<Signer, "id" | "role">,
): Promise<SignResult<{ authority: Extract<SigningAuthority, { allowed: true }> }>> {
    const scope = await loadScope(schoolId, classId, periodId);
    if (!scope) return { ok: false, status: 404, error: "Classe ou période introuvable dans cet établissement." };

    const authority = await resolveSigningAuthority({ schoolId, userId: signer.id, role: signer.role, periodId });
    if (!authority.allowed) return { ok: false, status: 403, error: authority.reason };

    const council = await prisma.classCouncil.findUnique({
        where: { classId_periodId: { classId, periodId } },
        select: { id: true },
    });
    if (!council) {
        return { ok: false, status: 409, error: "Le conseil de classe n'est pas encore validé pour cette période : les bulletins ne peuvent pas être signés." };
    }
    return { ok: true, value: { authority } };
}

/** Signe (ou re-signe) tous les bulletins de la classe pour la période. */
export async function signClassBulletins(
    schoolId: string,
    classId: string,
    periodId: string,
    signer: Signer,
): Promise<SignResult<SignClassOutcome>> {
    const allowed = await checkCanSign(schoolId, classId, periodId, signer);
    if (!allowed.ok) return allowed;
    const { authority } = allowed.value;

    const scope = (await loadScope(schoolId, classId, periodId))!;
    const status = await getClassSealStatus(schoolId, classId, periodId);
    if (!status.ok) return status;

    const user = await prisma.user.findUnique({ where: { id: signer.id }, select: { firstName: true, lastName: true } });
    const signerName = user ? `${user.firstName} ${user.lastName}`.trim() : "Signataire";
    const ipHash = hashIp(signer.ip, getSignatureSalt());

    let signed = 0;
    let resigned = 0;
    let unchanged = 0;
    let skipped = 0;

    await inChunks(status.value.entries, async (entry) => {
        if (entry.state === "SIGNED") {
            unchanged += 1;
            return;
        }
        const docId = bulletinDocId(entry.studentId, periodId);
        try {
            await prisma.$transaction(async (tx) => {
                if (entry.state === "MODIFIED") {
                    await tx.documentSignature.updateMany({
                        where: { schoolId, docType: "REPORT_CARD", docId, supersededAt: null },
                        data: { supersededAt: new Date() },
                    });
                }
                await tx.documentSignature.create({
                    data: {
                        schoolId,
                        docType: "REPORT_CARD",
                        docId,
                        signerId: signer.id,
                        signerName,
                        signerRole: signer.role,
                        method: "TYPED",
                        signatureData: signerName,
                        contentHash: entry.hash,
                        hashVersion: CURRENT_HASH_VERSION,
                        ipHash,
                        delegationId: authority.delegationId,
                        meta: { classId, periodId, studentId: entry.studentId, via: authority.via },
                    },
                });
            });
            if (entry.state === "MODIFIED") resigned += 1;
            else signed += 1;
        } catch {
            // Signature concurrente du même bulletin : l'index unique protège, on le compte comme ignoré.
            skipped += 1;
        }
    });

    return {
        ok: true,
        value: {
            signed,
            resigned,
            unchanged,
            skipped,
            via: authority.via,
            delegationId: authority.delegationId,
            classId,
            periodId,
            className: scope.klass.name,
            periodName: scope.period.name,
        },
    };
}

/** Scellé en vigueur d'un bulletin pour l'affichage (état + lien de vérification). */
export async function getBulletinSeal(schoolId: string, studentId: string, periodId: string, hashes: SealHashes) {
    const signature = await prisma.documentSignature.findFirst({
        where: { schoolId, docType: "REPORT_CARD", docId: bulletinDocId(studentId, periodId), supersededAt: null },
        select: { id: true, signerRole: true, signerName: true, signedAt: true, contentHash: true, hashVersion: true, delegationId: true },
    });
    if (!signature) return { state: "UNSIGNED" as const };
    return {
        state: (signature.contentHash === hashForVersion(hashes, signature.hashVersion) ? "SIGNED" : "MODIFIED") as SealState,
        signedAt: signature.signedAt.toISOString(),
        signerName: signature.signerName,
        signerRole: signature.signerRole,
        delegated: Boolean(signature.delegationId),
        verificationPath: verificationPath(signature.id),
    };
}
