import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { computeContentHash, hashIp, canSignDocType, getSignatureSalt, isDirectionRole } from "@/lib/signatures/signature";
import { getClientIp } from "@/lib/security/client-ip";

const DOC_TYPES = ["REPORT_CARD", "CERTIFICATE", "PARENT_AUTHORIZATION", "STAFF_CONTRACT"] as const;
type DocType = (typeof DOC_TYPES)[number];

/**
 * Types qui désignent un document réel, vérifiable dans l'école : bulletin
 * (élève), certificat, autorisation parentale (inscription à un événement) et
 * contrat du personnel (texte libre de la direction).
 */
const SIGNABLE_DOC_TYPES = ["REPORT_CARD", "CERTIFICATE", "PARENT_AUTHORIZATION", "STAFF_CONTRACT"] as const;

const createSchema = z.object({
    docType: z.enum(SIGNABLE_DOC_TYPES, { error: "Ce type de document ne se signe pas dans EduPilot." }),
    docId: z.string().min(1).max(200),
    method: z.enum(["DRAWN", "TYPED", "OTP"]),
    signatureData: z.string().max(200_000).optional().nullable(),
    // Instantané canonique du document pour les bulletins/certificats. Pour une
    // autorisation parentale ou un contrat, le contenu est relu en base : le
    // client ne peut pas sceller un texte différent de celui enregistré.
    payload: z.unknown(),
});

type SessionUser = { id: string; role: string };

type ResolvedDocument =
    | { ok: true; payload: unknown }
    | { ok: false; status: 400 | 403 | 404; error: string };

async function resolveDocument(
    docType: DocType,
    docId: string,
    schoolId: string,
    user: SessionUser,
    clientPayload: unknown,
): Promise<ResolvedDocument> {
    switch (docType) {
        case "REPORT_CARD":
            return (await prisma.studentProfile.findFirst({ where: { id: docId, schoolId }, select: { id: true } }))
                ? { ok: true, payload: clientPayload }
                : { ok: false, status: 404, error: "Document introuvable" };

        case "CERTIFICATE":
            return (await prisma.certificate.findFirst({ where: { id: docId, student: { schoolId } }, select: { id: true } }))
                ? { ok: true, payload: clientPayload }
                : { ok: false, status: 404, error: "Document introuvable" };

        case "PARENT_AUTHORIZATION": {
            const participation = await prisma.eventParticipation.findFirst({
                where: { id: docId, event: { schoolId }, student: { schoolId } },
                select: {
                    id: true,
                    studentId: true,
                    event: {
                        select: { id: true, title: true, startDate: true, endDate: true, location: true, requiresPermission: true },
                    },
                },
            });
            if (!participation) return { ok: false, status: 404, error: "Document introuvable" };
            if (!participation.event.requiresPermission) {
                return { ok: false, status: 400, error: "Cet événement ne demande pas d'autorisation parentale." };
            }
            if (user.role === "PARENT") {
                const parent = await prisma.parentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
                const link = parent
                    ? await prisma.parentStudent.findUnique({
                          where: { parentId_studentId: { parentId: parent.id, studentId: participation.studentId } },
                          select: { parentId: true },
                      })
                    : null;
                if (!link) return { ok: false, status: 403, error: "Cet élève n'est pas rattaché à votre compte." };
            }
            return {
                ok: true,
                payload: {
                    participationId: participation.id,
                    eventId: participation.event.id,
                    eventTitle: participation.event.title,
                    startDate: participation.event.startDate.toISOString(),
                    endDate: participation.event.endDate?.toISOString() ?? null,
                    location: participation.event.location,
                    studentId: participation.studentId,
                },
            };
        }

        case "STAFF_CONTRACT": {
            const contract = await prisma.staffContract.findFirst({
                where: { id: docId, schoolId },
                select: { id: true, userId: true, title: true, body: true, createdAt: true },
            });
            if (!contract) return { ok: false, status: 404, error: "Document introuvable" };
            if (!isDirectionRole(user.role) && contract.userId !== user.id) {
                return { ok: false, status: 403, error: "Ce contrat ne vous est pas destiné." };
            }
            return {
                ok: true,
                payload: {
                    contractId: contract.id,
                    userId: contract.userId,
                    title: contract.title,
                    body: contract.body,
                    createdAt: contract.createdAt.toISOString(),
                },
            };
        }
    }
}

/** Lecture des signatures : un parent ne lit que l'autorisation de son enfant (la signature tracée d'un
 *  parent n'est montrée qu'à lui et à la direction), un membre du personnel que son propre contrat. */
async function canReadSignatures(docType: DocType, docId: string, schoolId: string, user: SessionUser): Promise<boolean> {
    if (docType === "PARENT_AUTHORIZATION" && user.role !== "PARENT") return isDirectionRole(user.role);
    if (docType === "PARENT_AUTHORIZATION" && user.role === "PARENT") {
        const participation = await prisma.eventParticipation.findFirst({
            where: { id: docId, event: { schoolId }, student: { schoolId } },
            select: { studentId: true },
        });
        if (!participation) return false;
        const parent = await prisma.parentProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
        if (!parent) return false;
        return Boolean(
            await prisma.parentStudent.findUnique({
                where: { parentId_studentId: { parentId: parent.id, studentId: participation.studentId } },
                select: { parentId: true },
            }),
        );
    }
    if (docType === "STAFF_CONTRACT" && !isDirectionRole(user.role)) {
        return Boolean(await prisma.staffContract.findFirst({ where: { id: docId, schoolId, userId: user.id }, select: { id: true } }));
    }
    return true;
}

function clientIp(request: Request): string {
    return getClientIp(request.headers);
}

/**
 * GET /api/signatures?docType=&docId= — signatures d'un document (dans l'école active).
 */
export const GET = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const url = new URL(request.url);
        const docType = url.searchParams.get("docType");
        const docId = url.searchParams.get("docId");
        if (!docType || !docId || !DOC_TYPES.includes(docType as DocType)) {
            return NextResponse.json({ error: "docType et docId requis" }, { status: 400 });
        }

        if (!(await canReadSignatures(docType as DocType, docId, schoolId, context.session.user))) {
            return NextResponse.json({ error: "Accès non autorisé à ce document." }, { status: 403 });
        }

        const signatures = await prisma.documentSignature.findMany({
            where: { schoolId, docType: docType as DocType, docId },
            orderBy: { signedAt: "asc" },
            select: {
                id: true,
                signerId: true,
                signerName: true,
                signerRole: true,
                method: true,
                signatureData: true,
                signedAt: true,
            },
        });

        return NextResponse.json({ signatures });
    },
    { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER", "PARENT", "STAFF", "ACCOUNTANT"] },
);

/**
 * POST /api/signatures — appose une signature sur un document.
 * Un bulletin/certificat est signé par la direction ; une autorisation
 * parentale par le parent de l'enfant inscrit ; un contrat par la direction et
 * par la personne concernée. Le hash de contenu scelle le document.
 */
export const POST = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
        if (!parsed.success) {
            const typeIssue = parsed.error.issues.find((issue) => issue.path[0] === "docType");
            return NextResponse.json(
                { error: typeIssue?.message ?? "Données invalides", details: parsed.error.issues },
                { status: 400 },
            );
        }
        const { docType, docId, method, signatureData, payload } = parsed.data;

        if (!canSignDocType(context.session.user.role, docType)) {
            return NextResponse.json({ error: "Vous n'êtes pas autorisé à signer ce document." }, { status: 403 });
        }

        const document = await resolveDocument(docType, docId, schoolId, context.session.user, payload);
        if (!document.ok) {
            return NextResponse.json({ error: document.error }, { status: document.status });
        }

        const user = await prisma.user.findUnique({
            where: { id: context.session.user.id },
            select: { firstName: true, lastName: true },
        });
        const signerName = user ? `${user.firstName} ${user.lastName}`.trim() : "Signataire";

        // Anti-doublon : un même signataire ne signe qu'une fois le même document.
        const existing = await prisma.documentSignature.findFirst({
            where: { schoolId, docType, docId, signerId: context.session.user.id },
            select: { id: true },
        });
        if (existing) {
            return NextResponse.json({ error: "Vous avez déjà signé ce document." }, { status: 409 });
        }

        const contentHash = computeContentHash(docType, docId, document.payload);

        const signature = await prisma.$transaction(async (tx) => {
            const created = await tx.documentSignature.create({
                data: {
                    schoolId,
                    docType,
                    docId,
                    signerId: context.session.user.id,
                    signerName,
                    signerRole: context.session.user.role,
                    method,
                    signatureData: signatureData ?? null,
                    contentHash,
                    ipHash: hashIp(clientIp(request), getSignatureSalt()),
                },
                select: { id: true, signedAt: true },
            });

            // L'autorisation signée vaut consentement pour l'inscription.
            if (docType === "PARENT_AUTHORIZATION") {
                await tx.eventParticipation.update({
                    where: { id: docId },
                    data: { permissionGiven: true, permissionBy: context.session.user.id },
                });
            }

            return created;
        });

        return NextResponse.json({ id: signature.id, signedAt: signature.signedAt }, { status: 201 });
    },
    { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "PARENT", "STAFF", "TEACHER", "ACCOUNTANT"] },
);
