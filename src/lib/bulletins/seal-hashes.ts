/**
 * Empreintes d'un bulletin pour toutes les versions du scellé.
 *  - v1 : ancien contenu (notes, appréciations, décision, vie scolaire) : bulletins signés avant le 2026-12-08.
 *  - v2 : exactement ce qui est imprimé + le MODÈLE utilisé (identifiant et empreinte de sa mise en page,
 *         ou « standard »).
 * Une signature se compare à l'empreinte de SA version.
 */
import prisma from "@/lib/prisma";
import { layoutHash } from "./model/controls";
import { pickTemplateFor } from "./model/scope";
import { layoutOf, scopeOf } from "./model/service";
import { bulletinSealPayload, computeBulletinHash, type SealableBulletin } from "./seal";
import { bulletinSealPayloadV1, type SealableBulletinV1 } from "./seal-v1";

export const CURRENT_HASH_VERSION = 2;

export interface SealHashes {
    v1: string;
    v2: string;
}

type BulletinForSeal = SealableBulletin & SealableBulletinV1;

/** Modèle que ce bulletin utiliserait : « identifiant:empreinte de la mise en page », ou « standard ». */
export async function templateRefFor(schoolId: string, bulletin: { class: { name: string; cycle: "PRIMARY" | "SECONDARY_COLLEGE" | "SECONDARY_LYCEE"; classLevelId?: string } }): Promise<string> {
    if (!bulletin.class.classLevelId) return "standard";
    const rows = await prisma.bulletinTemplate.findMany({ where: { schoolId, status: { not: "ARCHIVED" } } });
    const picked = pickTemplateFor(
        rows.map((row) => ({ row, name: row.name, scope: scopeOf(row) })),
        { classLevelId: bulletin.class.classLevelId, cycle: bulletin.class.cycle, name: bulletin.class.name },
    );
    return picked.ok ? `${picked.template.row.id}:${layoutHash(layoutOf(picked.template.row))}` : "standard";
}

export async function sealHashes(schoolId: string, studentId: string, periodId: string, bulletin: BulletinForSeal): Promise<SealHashes> {
    const ref = await templateRefFor(schoolId, bulletin);
    return {
        v1: computeBulletinHash(studentId, periodId, bulletinSealPayloadV1(bulletin) as never),
        v2: computeBulletinHash(studentId, periodId, bulletinSealPayload(bulletin, ref)),
    };
}

/** Empreinte à comparer avec une signature (selon la version enregistrée avec elle ; 1 si absente). */
export function hashForVersion(hashes: SealHashes, version: number | null | undefined): string {
    return version === 2 ? hashes.v2 : hashes.v1;
}
