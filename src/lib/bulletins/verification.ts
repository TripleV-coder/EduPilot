/**
 * Vérification publique d'un bulletin signé (page ouverte par le code QR).
 *
 * Sans compte : le jeton HMAC prouve que le lien vient d'EduPilot. La réponse
 * ne contient AUCUNE donnée personnelle (ni nom d'élève, ni matricule, ni note,
 * ni nom du signataire) : établissement, classe, période, fonction du
 * signataire et état du scellé seulement.
 */
import prisma from "@/lib/prisma";
import { runAsSystem } from "@/lib/db/db-context";
import { buildBulletinFrom, loadBulletinStudent } from "./build-bulletin";
import { parseVerificationToken } from "./seal";
import { hashForVersion, sealHashes } from "./seal-hashes";

export type VerificationStatus = "VALID" | "MODIFIED" | "REPLACED";

export interface BulletinVerification {
    status: VerificationStatus;
    schoolName: string;
    className: string | null;
    periodName: string | null;
    academicYear: string | null;
    signedAt: string;
    signerFunction: string;
    delegated: boolean;
}

function functionLabel(role: string, delegated: boolean): string {
    if (delegated) return "Censeur ou directeur des études, par délégation du chef d'établissement";
    return role === "SCHOOL_ADMIN" || role === "NETWORK_ADMIN" ? "Chef d'établissement (administrateur)" : "Chef d'établissement";
}

/** Résultat de la vérification, ou null si le jeton est faux ou la signature inconnue. */
export async function verifyBulletinToken(token: string | null | undefined, env: Record<string, string | undefined> = process.env): Promise<BulletinVerification | null> {
    const signatureId = parseVerificationToken(token, env);
    if (!signatureId) return null;

    return runAsSystem("verification-publique-bulletin", async () => {
        const signature = await prisma.documentSignature.findFirst({
            where: { id: signatureId, docType: "REPORT_CARD" },
            select: {
                schoolId: true,
                docId: true,
                contentHash: true,
                hashVersion: true,
                signerRole: true,
                signedAt: true,
                supersededAt: true,
                delegationId: true,
                meta: true,
                school: { select: { name: true } },
            },
        });
        if (!signature) return null;

        const meta = (signature.meta ?? {}) as { classId?: string; periodId?: string; studentId?: string };
        const [klass, period] = await Promise.all([
            meta.classId ? prisma.class.findFirst({ where: { id: meta.classId, schoolId: signature.schoolId }, select: { name: true } }) : null,
            meta.periodId
                ? prisma.period.findFirst({ where: { id: meta.periodId, academicYear: { schoolId: signature.schoolId } }, select: { name: true, academicYear: { select: { name: true } } } })
                : null,
        ]);

        let status: VerificationStatus;
        if (signature.supersededAt) {
            status = "REPLACED";
        } else {
            const [studentId, periodId] = signature.docId.split(":");
            let hash: string | null = null;
            if (studentId && periodId) {
                const student = await loadBulletinStudent(studentId, periodId);
                if (student) {
                    const bulletin = await buildBulletinFrom(student, studentId, periodId);
                    // École de la classe de la période signée (l'élève a pu changer d'école depuis)
                    if (bulletin && bulletin.class.schoolId === signature.schoolId) {
                        hash = hashForVersion(await sealHashes(signature.schoolId, studentId, periodId, bulletin), signature.hashVersion);
                    }
                }
            }
            status = hash === signature.contentHash ? "VALID" : "MODIFIED";
        }

        const delegated = Boolean(signature.delegationId);
        return {
            status,
            schoolName: signature.school.name,
            className: klass?.name ?? null,
            periodName: period?.name ?? null,
            academicYear: period?.academicYear.name ?? null,
            signedAt: signature.signedAt.toISOString(),
            signerFunction: functionLabel(signature.signerRole, delegated),
            delegated,
        };
    });
}
