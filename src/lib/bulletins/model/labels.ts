/**
 * Dictionnaire des intitulés d'un bulletin béninois, tolérant à la casse, aux
 * accents, à la ponctuation, aux abréviations et aux fautes légères.
 *
 * `classifyPhrase` reconnaît un intitulé entier ; `findLabels` repère les
 * intitulés dans une suite de mots (« Nom et prénoms : KOUASSI Jean » → intitulé
 * « Nom et prénoms », reste = valeur déjà imprimée). Rien n'est deviné : sous le
 * seuil de ressemblance, l'intitulé n'est pas reconnu.
 */
import type { ColumnKind, FieldKind } from "./types";
import { normalizeText, similarity } from "./text";

export type LabelKind = ColumnKind | FieldKind;

export interface LabelDef {
    kind: LabelKind;
    group: "column" | "field";
    phrases: string[];
}

const DEFS: LabelDef[] = [
    { kind: "subject", group: "column", phrases: ["matiere", "matieres", "discipline", "disciplines", "enseignement", "enseignements", "matieres enseignees", "disciplines enseignees", "libelle des matieres", "matieres d enseignement"] },
    { kind: "coef", group: "column", phrases: ["coef", "coeff", "coefficient", "coefficients", "coef mat", "coeff matiere", "coef matiere"] },
    {
        kind: "mi",
        group: "column",
        phrases: [
            "mi", "m i", "moy interro", "moy interros", "moy int", "moy inter", "moyenne interro", "moyenne interros",
            "moyenne interrogation", "moyenne interrogations", "moyenne des interrogations", "moy des interrogations",
            "moy des interros", "moyenne des interros", "interro", "interros", "interrogation", "interrogations",
            "moy d interro", "moy d interrogation", "moyenne d interrogation", "moyenne d interrogations",
        ],
    },
    {
        kind: "dev1",
        group: "column",
        phrases: [
            "dev 1", "dev1", "devoir 1", "devoir1", "d1", "d 1", "ds1", "ds 1", "devoir n 1", "dev n 1", "devoir no 1",
            "devoir surveille 1", "1er devoir", "1er dev", "1 er devoir", "premier devoir", "devoir 1 20", "devoirs 1", "dev 1 20",
            "n p s 1", "nps 1", "devoir de classe 1",
        ],
    },
    {
        kind: "dev2",
        group: "column",
        phrases: [
            "dev 2", "dev2", "devoir 2", "devoir2", "d2", "d 2", "ds2", "ds 2", "devoir n 2", "dev n 2", "devoir no 2",
            "devoir surveille 2", "2e devoir", "2eme devoir", "2e dev", "2 e devoir", "deuxieme devoir", "second devoir",
            "devoir 2 20", "devoirs 2", "dev 2 20", "n p s 2", "nps 2", "devoir de classe 2",
        ],
    },
    {
        kind: "avg",
        group: "column",
        phrases: [
            "moy", "moyenne", "moy mat", "moy matiere", "moyenne mat", "moyenne matiere", "moyenne de la matiere", "moyenne de matiere",
            "moy de la matiere", "moy eleve", "moyenne eleve", "moyenne de l eleve", "moy de l eleve", "moy trim", "moyenne trim",
            "moy du trimestre", "moyenne du trimestre", "moy du semestre", "moyenne du semestre", "moy trimestrielle",
            "moyenne trimestrielle", "moy semestrielle", "moyenne semestrielle", "note", "moy sur 20", "moyenne sur 20",
        ],
    },
    {
        kind: "ignored",
        group: "column",
        phrases: [
            "rang", "rang mat", "rang matiere", "moy classe", "moyenne classe", "moyenne de la classe", "moy de la classe", "moy cl", "moy de cl",
            "min", "max", "mini", "maxi", "minimum", "maximum", "plus faible", "plus forte", "plus faible moy", "plus forte moy",
            "appreciation", "appreciations", "appreciation du professeur", "appreciations du professeur", "observation", "observations",
            "avis", "observations du professeur", "professeur", "professeurs", "enseignant", "nom du professeur", "nom de l enseignant",
            "emargement", "moy coef", "moy x coef", "moy coeff", "moy coefficiee", "moyenne coefficiee", "moy coefficient", "note coef",
            "total", "total points", "points", "total coef", "mention", "visa", "moy gle", "rang classe", "moy prec", "moyenne precedente",
            "moy periode precedente", "moy cl 1", "classe", "ecart", "nom du professeur principal",
        ],
    },
    { kind: "studentName", group: "field", phrases: ["nom et prenoms", "nom et prenom", "noms et prenoms", "nom prenoms", "nom prenom", "nom et prenoms de l eleve", "nom de l eleve", "nom de l apprenant", "eleve", "apprenant", "nom complet", "l eleve", "nom prenoms de l eleve", "nom et prenoms de l apprenant"] },
    { kind: "lastName", group: "field", phrases: ["nom", "nom de famille"] },
    { kind: "firstName", group: "field", phrases: ["prenom", "prenoms"] },
    { kind: "className", group: "field", phrases: ["classe", "classe de", "en classe", "classe frequentee"] },
    { kind: "period", group: "field", phrases: ["periode", "trimestre", "semestre", "trimestre n", "semestre n", "bulletin du trimestre", "bulletin du semestre", "bulletin de la periode"] },
    { kind: "year", group: "field", phrases: ["annee scolaire", "annee academique", "annee scol", "annee", "annee d etudes", "annee scolaire en cours"] },
    { kind: "matricule", group: "field", phrases: ["matricule", "n matricule", "matricule n", "numero matricule", "matricule de l eleve"] },
    {
        kind: "generalAverage",
        group: "field",
        phrases: [
            "moyenne generale", "moy generale", "moy gen", "moyenne gen", "moyenne generale du trimestre", "moyenne generale du semestre",
            "moy generale trimestrielle", "moyenne generale trimestrielle", "moy gen de l eleve", "moyenne generale de l eleve",
            "moyenne generale de la periode", "moy generale du trimestre", "moy generale du semestre", "moy gen du trimestre", "moy gen du semestre",
        ],
    },
    { kind: "rank", group: "field", phrases: ["rang", "rang dans la classe", "rang de l eleve", "classement", "rang general", "rang trimestriel", "rang semestriel", "rang de l eleve dans la classe", "rang au trimestre", "rang au semestre"] },
    { kind: "classSize", group: "field", phrases: ["effectif", "effectif de la classe", "effectif classe", "nombre d eleves", "nbre d eleves", "nb d eleves", "effectif total"] },
    {
        kind: "annualAverage",
        group: "field",
        phrases: [
            "moyenne annuelle", "moy annuelle", "moyenne de l annee", "moy de l annee", "moy annuelle de l eleve", "moyenne annuelle generale",
            "moyenne generale annuelle", "moy gen annuelle", "moyenne annuelle de l eleve", "moy generale annuelle",
        ],
    },
    {
        kind: "signature",
        group: "field",
        phrases: [
            "le directeur", "la directrice", "le chef d etablissement", "la cheffe d etablissement", "le proviseur", "la proviseure", "le censeur",
            "le principal", "le directeur des etudes", "le directeur de l ecole", "le directeur du college", "le chef de l etablissement",
            "visa du directeur", "signature du directeur", "le directeur de l etablissement", "le chef d etablissement signature",
            "le directeur du lycee", "le directeur general", "directeur", "le chef d etablissement et cachet", "le directeur et cachet",
        ],
    },
];

/** Lignes de pied de tableau reconnues (jamais prises pour des matières). */
export const FOOTER_KINDS: ReadonlySet<LabelKind> = new Set<LabelKind>(["generalAverage", "rank", "classSize", "annualAverage"]);

const INDEX: Array<{ phrase: string; def: LabelDef }> = DEFS.flatMap((def) => def.phrases.map((phrase) => ({ phrase: normalizeText(phrase), def })));

export interface Classification {
    kind: LabelKind;
    group: "column" | "field";
    score: number;
    phrase: string;
}

/** Retire « sur 20 » ou « /20 » en queue d'intitulé (« Devoir 1 / 20 »). */
function stripTail(normalized: string): string {
    const stripped = normalized.replace(/\b(sur )?20$/, "").trim();
    return stripped.length > 0 ? stripped : normalized;
}

/**
 * Reconnaît un intitulé entier. `groups` limite la recherche (colonnes de
 * tableau ou cases isolées) : « Rang » est une colonne dans le tableau et une case
 * en bas du bulletin.
 */
export function classifyPhrase(text: string, groups: Array<"column" | "field"> = ["column", "field"]): Classification | null {
    const normalized = normalizeText(text);
    if (normalized.length === 0) return null;
    const variants = [...new Set([normalized, stripTail(normalized)])];
    let best: Classification | null = null;
    for (const variant of variants) {
        for (const entry of INDEX) {
            if (!groups.includes(entry.def.group)) continue;
            const score = similarity(variant, entry.phrase);
            if (score > 0 && (best === null || score > best.score)) {
                best = { kind: entry.def.kind, group: entry.def.group, score, phrase: entry.phrase };
            }
        }
    }
    return best;
}

export interface LabelHit {
    kind: LabelKind;
    group: "column" | "field";
    /** Indices (inclus) des mots de l'intitulé dans la suite donnée. */
    start: number;
    end: number;
    score: number;
}

const MIN_SCORE = 0.8;
const MAX_WORDS = 7;

/**
 * Repère les intitulés dans une suite de mots. Les mots de ponctuation (« : »,
 * « ……… ») sont ignorés mais gardent leur place. Un intitulé plus long l'emporte
 * sur un intitulé plus court qu'il contient (« Moyenne générale » sur « Moyenne »).
 */
export function findLabels(words: string[], groups: Array<"column" | "field"> = ["column", "field"]): LabelHit[] {
    const tokens = words.map((w) => normalizeText(w));
    const candidates: LabelHit[] = [];
    for (let i = 0; i < words.length; i++) {
        if (tokens[i].length === 0) continue;
        const parts: string[] = [];
        for (let j = i; j < words.length && j < i + MAX_WORDS * 2; j++) {
            if (tokens[j].length > 0) parts.push(tokens[j]);
            if (tokens[j].length === 0 || parts.length > MAX_WORDS) continue;
            const hit = classifyPhrase(parts.join(" "), groups);
            if (hit && hit.score >= MIN_SCORE) candidates.push({ kind: hit.kind, group: hit.group, start: i, end: j, score: hit.score });
        }
    }
    candidates.sort((a, b) => {
        const lenA = a.end - a.start;
        const lenB = b.end - b.start;
        return lenB - lenA || b.score - a.score || a.start - b.start;
    });
    const taken: LabelHit[] = [];
    for (const c of candidates) {
        if (taken.every((t) => c.end < t.start || c.start > t.end)) taken.push(c);
    }
    return taken.sort((a, b) => a.start - b.start);
}
