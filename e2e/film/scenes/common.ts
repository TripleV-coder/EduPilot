/**
 * Scènes des films de démonstration (docs/reprise/SPEC_VIDEOS.md §3-4), réutilisées par F0 à F6.
 * Chaque scène se joue sur la vraie application, avec les données de scripts/demo/seed-demo.ts :
 * rien n'est truqué, les chiffres affichés sont ceux que l'application calcule.
 */
import type { Film, Kind } from "../engine";

export interface FilmState {
    /** Adresse publique de vérification du bulletin signé pendant le film (QR). */
    bulletinVerifyPath?: string;
    /** Résolveurs fournis par run.ts (base de démonstration, secret du serveur). */
    resolve: {
        bulletinVerifyPath(className: string, studentLabel: string): Promise<string>;
        latestReceiptVerifyPath(): Promise<string>;
        primaryStudentPath(): Promise<string>;
    };
}

export interface Scene {
    name: string;
    kind: Kind;
    /** Compte de démonstration (sans le domaine) ; null = visiteur non connecté. */
    account: string | null;
    /** Page ouverte avant la capture (peut dépendre de l'état). */
    start: string | ((state: FilmState) => Promise<string>);
    /** Pages ouvertes avant la capture pour qu'elles soient chaudes. */
    warm?: string[];
    /** Carton de chapitre affiché avant la scène au montage. */
    chapter?: string;
    /** Erreurs ATTENDUES par la scène (ex. refus d'accès montré exprès) ; toute autre la fait échouer. */
    allow?: RegExp;
    play(film: Film, state: FilmState): Promise<void>;
}

export interface FilmDef {
    id: string;
    title: string;
    /** Bornes de durée (secondes) du §3, cartons compris. */
    minSeconds: number;
    maxSeconds: number;
    /** Rythme de lecture (1 par défaut). */
    pace?: number;
    scenes: Scene[];
}

/** Arrêt honnête : la scène dépend d'une action humaine (pas de faux résultat à l'écran). */
export class BlockedScene extends Error {}

// ── Direction : l'essentiel du matin ─────────────────────────────────────────────────────────
export const directionMorning: Scene = {
    name: "direction-accueil",
    kind: "desktop",
    account: "directeur.demo",
    start: "/dashboard",
    async play(f) {
        f.caption("Le chef d'établissement voit l'essentiel dès le matin.");
        await f.read(f.page.getByRole("heading", { level: 1 }));
        await f.highlight(f.page.getByRole("region", { name: "Vue d'ensemble" }), 3200);
        await f.highlight(f.page.getByRole("region", { name: "À surveiller" }), 2600);
        await f.highlight(f.page.getByRole("region", { name: "Mes classes" }), 2400);
    },
};

// ── Enseignant : l'appel sur téléphone, puis sans réseau ─────────────────────────────────────
export const teacherCall: Scene = {
    name: "enseignant-appel",
    kind: "phone",
    account: "prof.demo",
    start: "/dashboard/attendance",
    async play(f) {
        const p = f.page;
        f.caption("L'appel se fait en quelques secondes, sur téléphone.");
        await f.wait(900);
        await f.select(p.getByRole("combobox", { name: "Classe" }), "6ème A");
        await f.wait(1200);
        await f.click(p.getByRole("button", { name: "Absent : Dossou Aïcha" }), { settle: false });
        await f.click(p.getByRole("button", { name: /^Retard : / }).nth(3), { settle: false });
        await f.click(p.getByRole("button", { name: /^Absent : / }).nth(9), { settle: false });
        await f.wait(900);
        f.caption("Sans réseau, rien n'est perdu : l'envoi se fait au retour de la connexion.");
        await f.setOffline(true);
        await f.wait(1500);
        await f.click(p.getByRole("button", { name: /^Enregistrer/ }).last(), { settle: false });
        await p.getByText("Appel gardé sur cet appareil").first().waitFor({ timeout: 10_000 });
        await f.wait(2600);
        const queued = p.getByRole("status").filter({ hasText: "gardée sur cet appareil" }).first();
        await f.highlight(queued, 2600);
        await f.setOffline(false);
        // Retour du réseau : la file part seule. L'écran se recharge (la classe choisie est oubliée)
        // et l'avis reste affiché jusqu'à l'envoi réel : on attend qu'il ait disparu pour de bon.
        let goneSince = 0;
        for (const until = Date.now() + 40_000; Date.now() < until; ) {
            const present = await p.getByText("gardée sur cet appareil").count();
            goneSince = present ? 0 : goneSince || Date.now();
            if (goneSince && Date.now() - goneSince > 1500) break;
            await f.wait(250);
        }
        if (!goneSince) throw new Error("L'appel gardé hors connexion n'est pas parti au retour du réseau");
        await f.settle();
        // Preuve : l'appel du jour est bien enregistré sur le serveur.
        await f.select(p.getByRole("combobox", { name: "Classe" }), "6ème A");
        await f.wait(800);
        await f.highlight(p.locator("main").getByText("Absents", { exact: true }).first().locator("xpath=ancestor::*[contains(., 'Présents')][1]"), 2800);
    },
};

// ── Parent : avertie de l'absence, elle la justifie ──────────────────────────────────────────
export const parentAbsence: Scene = {
    name: "parent-absence",
    kind: "phone",
    account: "parent.demo",
    start: "/dashboard/notifications",
    warm: ["/dashboard/attendance"],
    async play(f) {
        const p = f.page;
        f.caption("La famille est prévenue et peut justifier l'absence.");
        const notice = p.locator("main").getByText(/absen/i).first();
        await f.highlight(notice, 2600);
        // Le parent touche la notification : navigation dans l'application, sans rechargement.
        const link = p.locator("main a[href*='/dashboard/attendance']").first();
        if (await link.count()) await f.click(link);
        else await f.goto("/dashboard/attendance");
        await f.read(p.getByRole("list").first());
        // Une absence (pas un retard) : celle du jour quand l'appel vient d'être filmé.
        const absence = p.getByRole("listitem").filter({ hasText: "Absence" }).first();
        await f.click(absence.getByRole("button", { name: "Justifier" }), { settle: false });
        const motif = p.getByRole("dialog").getByRole("textbox", { name: "Motif" });
        await f.type(motif, "Fièvre, consultation au centre de santé.");
        await f.wait(500);
        await f.click(p.getByRole("dialog").getByRole("button", { name: "Envoyer le justificatif" }));
        await f.wait(2200);
    },
};

// ── Enseignant : saisie d'un devoir, moyenne calculée ────────────────────────────────────────
export function teacherGrades(opts: { typed: number }): Scene {
    return {
        name: "enseignant-notes",
        kind: "desktop",
        account: "prof.demo",
        start: "/dashboard/grades/entry",
        async play(f) {
            const p = f.page;
            f.caption("Les moyennes suivent la formule officielle : (MI + D1 + D2) ÷ 3.");
            await f.select(p.getByRole("combobox", { name: "Classe *" }), "6ème A");
            await f.select(p.getByRole("combobox", { name: "Matière *" }), "Français");
            await f.select(p.getByRole("combobox", { name: "Type *" }), "Devoir surveillé 2");
            // Nom EXACT : « Note max * » est aussi un champ numérique, il ne doit jamais être touché.
            const grades = p.getByRole("spinbutton", { name: "Note", exact: true });
            await grades.first().waitFor();
            const count = await grades.count();
            // Notes du devoir : une note plausible par élève, saisie comme le ferait l'enseignant.
            const values = ["14", "11,5", "9", "16", "12", "13,5", "10", "15", "8,5", "12,5", "17", "11"];
            await f.zoomOn(grades.nth(1), async () => {
                for (let i = 0; i < opts.typed; i++) await f.type(grades.nth(i), values[i % values.length]);
            });
            for (let i = opts.typed; i < count; i++) {
                await grades.nth(i).scrollIntoViewIfNeeded();
                await grades.nth(i).click();
                await p.keyboard.type(values[i % values.length], { delay: 45 });
            }
            // Garde-fou : le barème du devoir reste sur 20 (aucune note filmée sur un autre barème).
            const max = await p.getByRole("spinbutton", { name: "Note max *" }).inputValue();
            if (max !== "20") throw new Error(`Barème du devoir modifié (${max}) : saisie refusée`);
            await f.wait(600);
            await f.click(p.getByRole("button", { name: /^Publier les notes/ }));
            await f.wait(1500);
            await f.read();
        },
    };
}

// ── Direction : conseil de classe ────────────────────────────────────────────────────────────
export const directionCouncil: Scene = {
    name: "direction-conseil",
    kind: "desktop",
    account: "directeur.demo",
    start: "/dashboard/grades/councils",
    async play(f) {
        const p = f.page;
        f.caption("Le rang et la décision se fondent sur la moyenne affichée.");
        await f.select(p.getByRole("combobox", { name: "Classe" }), "1ère C");
        await f.select(p.getByRole("combobox", { name: "Période" }), "Trimestre 1");
        await f.click(p.getByRole("button", { name: "Préparer" }));
        await f.wait(800);
        await f.highlight(p.getByRole("table").first(), 3500);
        await f.click(p.getByRole("button", { name: "Valider le conseil" }));
        const confirm = p.getByRole("alertdialog").or(p.getByRole("dialog")).getByRole("button", { name: /valider|confirmer/i });
        if (await confirm.first().isVisible().catch(() => false)) await f.click(confirm.first());
        await f.wait(2200);
    },
};

// ── Direction : bulletins signés sur le modèle de l'école ────────────────────────────────────
export const directionBulletin: Scene = {
    name: "direction-bulletin",
    kind: "desktop",
    account: "directeur.demo",
    start: "/dashboard/grades/bulletins",
    async play(f, state) {
        const p = f.page;
        f.caption("Le bulletin garde la présentation habituelle de l'école.");
        await f.select(p.getByRole("combobox", { name: "Classe" }), "1ère C");
        await f.select(p.getByRole("combobox", { name: "Période" }), "Trimestre 1");
        await f.click(p.getByRole("button", { name: "Signer les bulletins de la classe" }));
        await f.highlight(p.getByText(/signés sur/).first().locator("xpath=ancestor::*[.//button][1]"), 2200);
        const studentSelect = p.getByRole("combobox", { name: "Élève" });
        const options = (await studentSelect.locator("option").allTextContents()).map((t) => t.trim());
        const label = options.find((t) => t && !/^Choisir|^Toute la classe/.test(t)) ?? "";
        await f.select(studentSelect, label);
        await f.showPdfsInPlace();
        await f.click(p.getByRole("button", { name: "Bulletin PDF" }), { settle: false });
        await f.readPdf(5);
        state.bulletinVerifyPath = await state.resolve.bulletinVerifyPath("1ère C", label);
    },
};

// ── Visiteur : vérification publique d'un bulletin ───────────────────────────────────────────
export const visitorVerifyBulletin: Scene = {
    name: "visiteur-verification-bulletin",
    kind: "phone",
    account: null,
    start: async (state) => {
        if (!state.bulletinVerifyPath) throw new Error("Aucun bulletin signé à vérifier");
        return state.bulletinVerifyPath;
    },
    async play(f) {
        f.caption("N'importe qui peut vérifier qu'un bulletin est authentique.");
        await f.wait(1000);
        await f.zoomOn(f.page.getByText("Bulletin authentique").first(), () => f.wait(2600));
    },
};

// ── Comptable : échéancier, encaissement au guichet, reçu numéroté ───────────────────────────
export const accountantCash: Scene = {
    name: "comptable-encaissement",
    kind: "desktop",
    account: "comptable.demo",
    start: "/dashboard/finance",
    warm: ["/dashboard/students"],
    async play(f) {
        const p = f.page;
        f.caption("Chaque paiement donne un reçu numéroté, vérifiable.");
        await f.read(p.getByRole("heading", { level: 1 }));
        // Lien du menu : navigation dans l'application, sans rechargement complet.
        await f.click(p.getByRole("link", { name: /^Élèves/ }).first());
        await f.type(p.getByRole("searchbox", { name: "Rechercher" }), "Dossou");
        await f.wait(900);
        await f.click(p.getByRole("link", { name: "Aïcha Dossou" }));
        await f.click(p.getByRole("tab", { name: "Finances" }));
        await f.read(p.getByRole("tabpanel"));
        await f.click(p.getByRole("button", { name: "Encaisser" }));
        const amount = p.getByRole("spinbutton", { name: "Saisir le montant payé" });
        await f.zoomOn(amount, async () => {
            await f.select(p.getByRole("listbox", { name: "Sélectionner une ligne tarifaire" }), "Cantine du premier trimestre — reste dû 45 000 FCFA");
            await f.type(amount, "45000", { clear: true });
            await f.wait(500);
        });
        await f.click(p.getByRole("button", { name: /^(Valider|Enregistrer|Confirmer)/ }).last());
        await f.highlight(p.getByText(/Reçu N°/).first(), 2600);
        // Le reçu numéroté, avec son QR de vérification.
        await f.showPdfsInPlace();
        await f.click(p.getByRole("button", { name: "Télécharger le reçu" }), { settle: false });
        await f.readPdf(3);
    },
};

// ── Visiteur : vérification publique d'un reçu ───────────────────────────────────────────────
export const visitorVerifyReceipt: Scene = {
    name: "visiteur-verification-recu",
    kind: "phone",
    account: null,
    start: async (state) => state.resolve.latestReceiptVerifyPath(),
    async play(f) {
        f.caption("Le reçu se vérifie en ligne, sans donnée personnelle.");
        await f.wait(1000);
        await f.zoomOn(f.page.getByText("Reçu authentique").first(), () => f.wait(2600));
    },
};

// ── Parent : la scolarité de ses enfants, échéances et reçus ─────────────────────────────────
// Le paiement Mobile Money lui-même n'est pas filmé : il exige le compte FedaPay (mode test) de
// l'école de démonstration. L'écran montré est le vrai, avec sa mention « paiement en ligne
// indisponible » ; aucun paiement n'est simulé (décision du propriétaire, 2026-12-14).
export const parentPay: Scene = {
    name: "parent-paiements",
    kind: "phone",
    account: "parent.demo",
    start: "/dashboard/finance",
    async play(f) {
        const p = f.page;
        f.caption("Pour chaque enfant : ce qui reste à payer, les échéances, les reçus.");
        await f.highlight(p.getByRole("list", { name: "Vos enfants" }), 2400);
        await f.click(p.getByRole("button", { name: /^Aïcha Dossou/ }));
        await f.wait(800);
        await f.highlight(p.getByRole("article", { name: "Scolarité annuelle" }), 2600);
        const history = p.getByRole("region", { name: "Historique des paiements" });
        await f.highlight(history, 2600);
        f.caption("Chaque reçu est numéroté et se vérifie en ligne.");
        await f.zoomOn(history.getByText(/reçu N°/).first(), () => f.wait(2800));
    },
};

// ── Élève : ses notes sur son téléphone ──────────────────────────────────────────────────────
export const studentGrades: Scene = {
    name: "eleve-notes",
    kind: "phone",
    account: "eleve.demo",
    start: "/dashboard/grades",
    async play(f) {
        const p = f.page;
        f.caption("L'élève suit ses notes et ses moyennes, matière par matière.");
        await f.read(p.getByRole("heading", { level: 1 }));
        await f.zoomOn(p.locator("main").getByText(/moyenne/i).first(), () => f.wait(2400));
        await f.wait(800);
    },
};

// ── Enseignant : son emploi du temps du jour ─────────────────────────────────────────────────
export const teacherSchedule: Scene = {
    name: "enseignant-emploi-du-temps",
    kind: "phone",
    account: "prof.demo",
    start: "/dashboard/schedule",
    async play(f) {
        const p = f.page;
        f.caption("Chaque enseignant retrouve son emploi du temps du jour.");
        await f.read(p.getByRole("heading", { level: 1 }));
        // Parcours doux de la journée, heure par heure.
        await p.mouse.move(195, 520);
        for (let i = 0; i < 4; i++) {
            await p.mouse.wheel(0, 160);
            await f.wait(900);
        }
        await f.wait(1200);
    },
};

// ── Parent : les notes de ses enfants ────────────────────────────────────────────────────────
export const parentGrades: Scene = {
    name: "parent-notes",
    kind: "phone",
    account: "parent.demo",
    start: "/dashboard/grades",
    async play(f) {
        const p = f.page;
        f.caption("Les parents suivent les notes et le bulletin de chaque enfant.");
        await f.read(p.getByRole("heading", { level: 1 }));
        await f.zoomOn(p.locator("main").getByText(/moyenne/i).first(), () => f.wait(2600));
        await f.wait(800);
    },
};

// ── Direction : élèves à suivre ──────────────────────────────────────────────────────────────
export const directionAtRisk: Scene = {
    name: "direction-eleves-a-suivre",
    kind: "desktop",
    account: "directeur.demo",
    start: "/dashboard",
    warm: ["/dashboard/risks/failure"],
    async play(f) {
        const p = f.page;
        f.caption("Les élèves en difficulté sont repérés tôt.");
        await f.highlight(p.getByRole("region", { name: "À surveiller" }), 2600);
        await f.click(p.getByRole("region", { name: "À surveiller" }).getByRole("link", { name: "Tout voir" }));
        await f.read(p.getByRole("heading", { level: 1 }));
        await f.highlight(p.getByRole("table").first(), 3200);
        await f.highlight(p.getByRole("table").first().getByRole("row").nth(1), 2400);
        // Un mot à la famille, dans la conversation déjà ouverte avec Mme Dossou.
        f.caption("Un message part directement à la famille.");
        await f.goto("/dashboard/messages");
        await f.highlight(p.getByText("Suivi de la scolarité d'Aïcha").first().locator("xpath=ancestor::*[.//textarea or .//input][1]"), 2000);
        const box = p.getByRole("textbox", { name: "Écrire un message…" });
        await f.zoomOn(box, async () => {
            await f.type(box, "Madame, parlons d'Aïcha vendredi à 16 h ?");
            await f.wait(400);
            await f.click(p.getByRole("button", { name: "Envoyer" }));
            await f.wait(1600);
        });
    },
};

// ── Cloisonnement : réseau et écoles séparées ────────────────────────────────────────────────
export const networkSwitch: Scene = {
    name: "reseau-changement-ecole",
    kind: "desktop",
    account: "reseau.demo",
    start: "/dashboard",
    async play(f) {
        const p = f.page;
        f.caption("Le responsable du réseau passe d'une école à l'autre.");
        await f.highlight(p.getByRole("region", { name: "Mes classes" }), 2400);
        const toggle = p.getByRole("button", { name: /^Changer d'établissement/ });
        if (await toggle.isVisible().catch(() => false)) await f.click(toggle, { settle: false });
        await f.select(p.getByRole("combobox", { name: "Établissement actif" }), "École de démonstration EduPilot — Primaire");
        await f.settle();
        await f.wait(1200);
        f.caption("Les données de chaque école restent séparées.");
        await f.highlight(p.getByRole("region", { name: "Mes classes" }), 2800);
    },
};

export const operatorConsole: Scene = {
    name: "operateur-console",
    kind: "desktop",
    account: "super.demo",
    start: "/dashboard/root-control/schools",
    // Le refus est le sujet de la scène : la plateforme renvoie l'opérateur vers sa console.
    allow: /HTTP 403 |PLATFORM_OPERATOR|status of 403/,
    async play(f) {
        const p = f.page;
        f.caption("Même l'opérateur de la plateforme n'ouvre pas les données d'une école.");
        await f.read(p.getByRole("heading", { level: 1 }));
        await f.highlight(p.locator("main").first(), 2600);
        await f.goto("/dashboard/students");
        await f.wait(1200);
        await f.highlight(p.locator("main").first(), 2600);
    },
};

export const directorOtherSchool: Scene = {
    name: "direction-autre-ecole",
    kind: "desktop",
    account: "directeur.demo",
    start: "/dashboard/students",
    // Le refus est le sujet de la scène : la fiche d'un élève d'une autre école répond 403 ou 404.
    allow: /HTTP 40[34] GET \/api\/students\/|status of 40[34]/,
    async play(f, state) {
        f.caption("La direction d'une école ne voit pas les élèves d'une autre.");
        await f.read(f.page.getByRole("heading", { level: 1 }));
        await f.goto(await state.resolve.primaryStudentPath());
        await f.wait(1000);
        await f.highlight(f.page.locator("main").first(), 3000);
    },
};
