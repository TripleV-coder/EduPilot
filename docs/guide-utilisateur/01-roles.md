# 1. Les rôles et ce que chacun peut faire

Chaque personne qui se connecte a **un rôle**. Le rôle détermine ce qu'elle voit dans le menu et ce qu'elle a le droit de faire.

**Règle générale** : on ne voit que ce qui concerne **son** établissement. Un parent ne voit que ses enfants. Un élève ne voit que ses propres informations.

---

## Les rôles

### Administrateur de la plateforme
Il gère EduPilot pour toutes les écoles clientes : ouverture d'un établissement, formules et tarifs, maintenance générale, surveillance du service, demandes liées aux données personnelles.

Il **ne saisit pas de notes** (voir « Qui touche aux notes » plus bas).

✅ **Il n'ouvre aucune donnée d'une école** : ni élèves, ni notes, ni paiements, ni messages, ni dossiers de santé, ni réglages de l'école. Il ne peut pas « se placer » dans une école. Il travaille seulement dans sa console (écoles et réseaux, formules et abonnements, intégrations, maintenance, statistiques d'ensemble) et sur son propre compte. S'il ouvre une page d'école, il est renvoyé vers sa console. Les matières et coefficients d'une école sont réglés par la direction de l'école elle-même.

🔧 Un accès d'assistance temporaire, accordé et tracé, pour aider une école qui le demande, est prévu plus tard.

### Responsable de réseau
Pour un groupe d'écoles (une école principale et ses annexes). Il a les mêmes droits qu'un administrateur d'école, sur **toutes** les écoles de son réseau — y compris **encaisser** un paiement au guichet de l'école ouverte. Chaque encaissement est tracé. Il ne peut jamais encaisser hors de son réseau. Il peut en plus ouvrir une nouvelle annexe.

Ses tableaux comparent les écoles du réseau entre elles.

Une personne peut avoir **plusieurs fonctions** (par exemple enseignant et comptable) : chaque fonction ne s'exerce que dans les écoles où elle lui a été donnée.

### Administrateur de l'école
Il gère son établissement de bout en bout : configuration, comptes des utilisateurs, élèves, classes, frais, paramètres. C'est le seul, avec le responsable de réseau, à pouvoir **supprimer** :
- des comptes ;
- des frais ;
- des opérations financières ;
- des paiements ;
- des notifications ;
- des dossiers d'orientation.

### Direction (directeur, directeur des études ou censeur)
Mêmes droits de consultation et de gestion que l'administrateur de l'école, **sans les suppressions** listées ci-dessus.

✅ **Chacun dans son couloir** : l'administrateur et la direction d'une école principale voient aussi ses annexes, mais **seulement celles du même niveau d'enseignement**. La direction d'un collège ou d'un lycée ne voit jamais une annexe primaire, et la direction d'une école primaire ne voit jamais une annexe de collège ou de lycée. Seul le responsable de réseau voit toutes les écoles du réseau.

Le directeur des études (censeur) :
- **valide le conseil de classe** ;
- **approuve les corrections de notes** demandées après une réclamation (chapitre 6).

### Enseignant
- Voit ses classes, ses élèves et son emploi du temps.
- Fait l'appel et signale les incidents.
- Crée ses évaluations et **saisit les notes de ses propres matières**.
- Consulte les analyses de ses classes.
- Propose des orientations.

### Comptable
Gère les frais, les paiements, les plans de paiement, les bourses, les rapports financiers et la comptabilité. Consulte les élèves pour retrouver une famille.

### Personnel (secrétariat, surveillance, vie scolaire)
Consulte les élèves (liste et fiche : vue 360°, présences, discipline) et le fil d'annonces, **sans les modifier**. Il ne voit ni les notes, ni la santé, ni les finances, et n'a pas l'assistant IA. Il fait l'appel et signale les incidents. Selon les modules activés, il intervient aussi sur :
- la vie scolaire et la discipline ;
- les badges et le contrôle d'accès ;
- le transport ;
- les clubs ;
- les importations de listes.

### Parent
Ne voit **que ses enfants** :
- leurs notes, bulletins, absences, devoirs et emploi du temps ;
- leurs paiements et le reste à payer ;
- le cahier de liaison, les rendez-vous et les annonces.

Il peut justifier une absence de son enfant (chapitre 8).

### Élève
Ne voit **que ses propres informations** : notes, bulletins, devoirs, emploi du temps, assiduité, orientation, cours en ligne, bibliothèque, cantine. Il peut passer les examens en ligne qui lui sont ouverts.

---

## Qui touche aux notes ?

| Action | Qui |
|---|---|
| Créer une évaluation, saisir et corriger ses notes | **Uniquement l'enseignant de la matière** : il est maître de sa matière |
| Écrire la formule de la moyenne de sa matière | L'enseignant de la matière, si la direction le permet |
| Adapter le calcul pour un élève (ne pas compter une note, formule particulière) | L'enseignant de la matière, avec un motif, avant le conseil, si la direction le permet |
| Écrire la formule de l'école (matières, moyenne annuelle) | La direction |
| Consulter l'historique des modifications de notes | Le personnel qui a les droits sur les notes |
| Valider le conseil de classe (ce qui fige les notes) | La direction |
| Approuver une correction après réclamation | Le directeur des études (censeur) |
| Voir les notes | L'élève (les siennes), le parent (celles de ses enfants), l'équipe pédagogique |

- ✅ Créer une évaluation, saisir, modifier ou supprimer une note : **réservé à l'enseignant de la matière**, partout dans l'application (saisie rapide, note isolée, évaluation de compétence). La direction consulte, valide le conseil et approuve les corrections, mais ne saisit pas de notes.

---

## Les modules : n'afficher que ce qui sert

L'administrateur de l'école choisit les **modules** utilisés dans *Paramètres → Modules de l'établissement*. Un module éteint disparaît du menu, et ses données ne sont plus ni accessibles ni collectées.

| Module | Contenu |
|---|---|
| Élèves | Fiches des élèves, inscriptions, parents. Indispensable. |
| Classes et matières | Classes, niveaux, matières enseignées. Indispensable. |
| Notes et bulletins | Saisie des notes, évaluations, bulletins, compétences. |
| Appel et présences | Appel quotidien, absences, justifications. |
| Emploi du temps | Emplois du temps, calendrier scolaire, devoirs. |
| Messagerie et annonces | Messages, annonces, notifications, cahier de liaison. |
| Finance et paiements | Frais, paiements, bourses, comptabilité. |
| Santé | Dossiers médicaux, allergies, vaccinations, contacts d'urgence. **Données sensibles : à n'activer qu'avec une infirmerie.** |
| Discipline | Incidents, sanctions, conseils de discipline. |
| Assistant IA | Assistant qui répond aux questions avec les chiffres de l'établissement (élèves à risque, prévisions, appel, emploi du temps, devoirs, paiements) et rédige des propositions d'appréciation. **Tout est calculé dans EduPilot : aucune donnée n'est envoyée à un service extérieur.** |
| Badges et contrôle d'accès | Cartes scolaires, points de passage, journaux d'entrée et de sortie. |
| Ressources humaines et paie | Personnel, présence, congés, bulletins de paie. |
| Cantine | Menus, tickets, facturation. |
| Transport | Circuits, arrêts, inscriptions. |
| Cours en ligne | Cours, modules et ressources pédagogiques. |
| Anciens élèves | Annuaire et suivi des anciens élèves. |
| Signature électronique | Signature des documents et attestations. |
| Bibliothèque | Ouvrages, emprunts et retours. |
| Récompenses et classements | Points, badges de mérite, classements. |
| Orientation | Vœux, recommandations, suivi des élèves à risque. |
| Événements et clubs | Sorties, fêtes, clubs, inscriptions. |
| Rendez-vous | Prise de rendez-vous entre familles et équipe. |
| Documents et attestations | Pièces déposées par les familles, certificats, attestations. |
| Bien-être et suivi psychologique | Signalements de harcèlement, entretiens. **Données sensibles : à n'activer qu'avec une personne formée.** |
| Notifications vocales et WhatsApp | Messages vocaux et WhatsApp aux familles. **Les numéros sont transmis à un prestataire.** |

## Les cycles de l'établissement

Dans *Paramètres → Cycles de l'établissement*, l'école indique ce qu'elle propose : **Primaire** (CI à CM2, examen du CEP), **Collège** (6ᵉ à 3ᵉ, BEPC), **Lycée** (Seconde à Terminale, BAC, séries).

L'application n'affiche que ce qui correspond. Une école sans primaire ne voit pas la préparation au CEP. On ne peut pas créer une classe d'un cycle que l'école n'a pas déclaré.
