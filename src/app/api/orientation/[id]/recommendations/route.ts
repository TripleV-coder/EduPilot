import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { recommendationSchema } from "@/lib/validations/orientation";
import { logger } from "@/lib/utils/logger";
import { z } from "zod";
import { getActiveSchoolId } from "@/lib/api/tenant-isolation";
import { createApiHandler } from "@/lib/api/api-helpers";
import { isPostBacLevel } from "@/lib/benin/higher-education";

export const POST = createApiHandler(async (request, context) => {
    try {
        const { id } = await context.params;
        const session = context.session;

        const body = await request.json();
        const data = recommendationSchema.parse({ ...body, orientationId: id });

        // Dossier d'un élève d'un autre établissement → introuvable (404) : l'élève
        // est masqué par la RLS (audit M2), le filtre applicatif le dit explicitement.
        const orientation = await prisma.studentOrientation.findFirst({
            where: {
                id,
                ...({ student: { schoolId: getActiveSchoolId(session) } }),
            },
            select: { id: true, status: true, classLevel: { select: { code: true } } },
        });

        if (!orientation) {
            return NextResponse.json({ error: "Dossier d'orientation introuvable" }, { status: 404 });
        }

        // Post-BAC (filière du supérieur) : élèves de Terminale seulement ; une série du lycée ne leur est plus proposée
        const postBac = isPostBacLevel(orientation.classLevel?.code);
        if (data.higherEducationTrack && !postBac) {
            return NextResponse.json({ error: "Une filière d'études supérieures ne se propose qu'à un élève de Terminale." }, { status: 400 });
        }
        if (data.recommendedSeries && postBac) {
            return NextResponse.json({ error: "Un élève de Terminale s'oriente vers une filière d'études supérieures, pas vers une série du lycée." }, { status: 400 });
        }

        const newRecommendation = await prisma.orientationRecommendation.create({
            data: {
                orientationId: data.orientationId,
                recommendedSeries: data.recommendedSeries ?? null,
                higherEducationTrack: data.higherEducationTrack ?? null,
                rank: data.rank,
                score: data.score,
                justification: data.justification,
                strengths: data.strengths,
                warnings: data.warnings,
                isValidated: false
            }
        });

        // Update orientation status to "RECOMMENDED" if it was "PENDING"
        if (orientation.status === "PENDING" || orientation.status === "ANALYZED") {
            await prisma.studentOrientation.update({
                where: { id },
                data: { status: "RECOMMENDED" }
            });
        }

        // Audit Log
        await prisma.auditLog.create({
            data: {
                userId: session.user.id,
                action: "ADD_RECOMMENDATION",
                entity: "OrientationRecommendation",
                entityId: newRecommendation.id,
                newValues: data
            }
        });

        return NextResponse.json(newRecommendation, { status: 201 });
    
    } catch (error) {
        if (error instanceof z.ZodError) {
            return NextResponse.json({ error: "Données invalides", details: error.issues }, { status: 400 });
        }
        logger.error(" adding orientation recommendation:", error as Error);
        return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
    }

}, { allowedRoles: ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "TEACHER"] });
