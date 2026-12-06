/**
 * Garde-fous de calcul pour la lecture des fichiers déposés (PDF, image, reconnaissance de caractères) :
 * au plus 2 traitements en même temps sur le serveur, les suivants attendent (file bornée), et chacun a un
 * délai maximal. Au-delà, l'utilisateur reçoit un refus clair plutôt qu'un serveur saturé.
 *
 * Limite assumée : le délai libère la requête mais ne peut pas interrompre un calcul déjà parti sur le
 * processus ; la file et le plafond de dépôts par école (service.ts) bornent donc la charge.
 */
export class BusyError extends Error {}
export class TimeoutError extends Error {}

const MAX_CONCURRENT = 2;
const MAX_WAITING = 6;
let running = 0;
const waiting: Array<() => void> = [];

async function acquire(): Promise<void> {
    if (running < MAX_CONCURRENT) {
        running++;
        return;
    }
    if (waiting.length >= MAX_WAITING) throw new BusyError("Le serveur lit déjà plusieurs bulletins : réessayez dans une minute.");
    await new Promise<void>((resolve) => waiting.push(resolve));
}

function release() {
    const next = waiting.shift();
    if (next) next();
    else running--;
}

/** Exécute `task` sous le plafond de concurrence, avec un délai maximal (30 s par défaut). */
export async function withComputeLimit<T>(task: () => Promise<T>, timeoutMs = 30_000): Promise<T> {
    await acquire();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            task(),
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new TimeoutError("La lecture du fichier prend trop de temps : essayez un PDF plus simple (exporté depuis Word ou Excel).")), timeoutMs);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
        release();
    }
}
