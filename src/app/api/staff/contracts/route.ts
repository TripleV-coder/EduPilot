import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { isHrManager, STAFF_MEMBER_ROLES } from "@/lib/staff/hr";

const createSchema = z.object({
    userId: z.string().min(1),
    title: z.string().trim().min(3, "Le titre doit faire au moins 3 caractères.").max(160),
    body: z.string().trim().min(20, "Le texte du contrat doit faire au moins 20 caractères.").max(20_000),
});

/**
 * GET /api/staff/contracts — contrats du personnel de l'école.
 * La direction RH voit tous les contrats ; chaque membre ne voit que les siens.
 */
export const GET = createApiHandler(
    async (_request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Aucun établissement actif" }, { status: 403 });

        const manager = isHrManager(context.session.user.role);
        const contracts = await prisma.staffContract.findMany({
            where: manager ? { schoolId } : { schoolId, userId: context.session.user.id },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                userId: true,
                title: true,
                body: true,
                createdAt: true,
                user: { select: { firstName: true, lastName: true, role: true } },
                createdBy: { select: { firstName: true, lastName: true } },
            },
        });

        const signatures = contracts.length
            ? await prisma.documentSignature.findMany({
                  where: { schoolId, docType: "STAFF_CONTRACT", docId: { in: contracts.map((c) => c.id) } },
                  orderBy: { signedAt: "asc" },
                  select: { id: true, docId: true, signerId: true, signerName: true, signerRole: true, signedAt: true },
              })
            : [];
        const byContract = new Map<string, typeof signatures>();
        for (const signature of signatures) {
            byContract.set(signature.docId, [...(byContract.get(signature.docId) ?? []), signature]);
        }

        return NextResponse.json({
            contracts: contracts.map((c) => ({ ...c, signatures: byContract.get(c.id) ?? [] })),
        });
    },
    { allowedRoles: [...STAFF_MEMBER_ROLES, "SUPER_ADMIN"] },
);

/**
 * POST /api/staff/contracts — la direction rédige un contrat en texte libre
 * pour un membre du personnel de son école. La signature se fait ensuite via
 * POST /api/signatures (docType STAFF_CONTRACT).
 */
export const POST = createApiHandler(
    async (request, context) => {
        const schoolId = getActiveSchoolId(context.session);
        if (!schoolId) return NextResponse.json({ error: "Un établissement actif est requis." }, { status: 403 });

        const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
        if (!parsed.success) {
            return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides", details: parsed.error.issues }, { status: 400 });
        }

        const target = await prisma.user.findFirst({
            where: { id: parsed.data.userId, schoolId, isActive: true, role: { in: STAFF_MEMBER_ROLES } },
            select: { id: true, firstName: true, lastName: true },
        });
        if (!target) {
            return NextResponse.json({ error: "Membre du personnel introuvable dans cet établissement." }, { status: 404 });
        }

        const contract = await prisma.staffContract.create({
            data: {
                schoolId,
                userId: target.id,
                title: parsed.data.title,
                body: parsed.data.body,
                createdById: context.session.user.id,
            },
            select: {
                id: true,
                userId: true,
                title: true,
                body: true,
                createdAt: true,
                user: { select: { firstName: true, lastName: true, role: true } },
                createdBy: { select: { firstName: true, lastName: true } },
            },
        });

        await prisma.notification.create({
            data: {
                userId: target.id,
                type: "INFO",
                title: "Nouveau contrat à signer",
                message: parsed.data.title,
                link: "/dashboard/staff/contracts",
            },
        });

        return NextResponse.json({ contract: { ...contract, signatures: [] } }, { status: 201 });
    },
    { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"] },
);
