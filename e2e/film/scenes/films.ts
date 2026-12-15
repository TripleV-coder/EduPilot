/**
 * Les films de la spécification §3 (docs/reprise/SPEC_VIDEOS.md), composés des scènes communes.
 * Durées : bornes larges autour de la cible, cartons compris (contrôle qualité « Durée »).
 */
import {
    accountantCash, directionAtRisk, directionBulletin, directionCouncil, directionMorning, directorOtherSchool,
    networkSwitch, operatorConsole, parentAbsence, parentGrades, parentPay, studentGrades, teacherCall, teacherSchedule, teacherGrades, visitorVerifyBulletin, visitorVerifyReceipt,
    type FilmDef, type Scene,
} from "./common";

const chapter = (scene: Scene, title: string): Scene => ({ ...scene, chapter: title });

export const FILMS: FilmDef[] = [
    {
        id: "F0",
        title: "Une journée dans un établissement béninois",
        minSeconds: 300,
        maxSeconds: 420,
        pace: 1.3,
        scenes: [
            chapter(directionMorning, "Le matin"),
            chapter(teacherSchedule, "En classe"),
            teacherCall,
            chapter(parentAbsence, "Les familles"),
            chapter(teacherGrades({ typed: 3 }), "Les résultats"),
            directionCouncil,
            chapter(directionBulletin, "Le bulletin"),
            visitorVerifyBulletin,
            parentGrades,
            studentGrades,
            chapter(accountantCash, "L'argent de l'école"),
            parentPay,
            chapter(directionAtRisk, "Le suivi des élèves"),
        ],
    },
    {
        id: "F1",
        title: "Des notes au bulletin officiel, sur le modèle de l'école",
        minSeconds: 60,
        maxSeconds: 150,
        scenes: [teacherGrades({ typed: 4 }), directionCouncil, directionBulletin, visitorVerifyBulletin],
    },
    {
        id: "F2",
        title: "L'appel, même quand le réseau tombe",
        minSeconds: 40,
        maxSeconds: 95,
        scenes: [teacherCall, parentAbsence],
    },
    {
        id: "F3",
        title: "Les frais : échéancier, paiement mobile, reçu vérifiable",
        minSeconds: 60,
        maxSeconds: 130,
        scenes: [accountantCash, visitorVerifyReceipt, parentPay],
    },
    {
        id: "F4",
        title: "Le parent sur son téléphone",
        minSeconds: 45,
        maxSeconds: 110,
        scenes: [parentAbsence, parentPay],
    },
    {
        id: "F5",
        title: "Le chef d'établissement : vue d'ensemble et élèves à suivre",
        minSeconds: 40,
        maxSeconds: 95,
        scenes: [directionMorning, directionAtRisk],
    },
    {
        id: "F6",
        title: "Chaque école garde ses données",
        minSeconds: 30,
        maxSeconds: 80,
        scenes: [networkSwitch, directorOtherSchool, operatorConsole],
    },
];
