# 15. Protection des données et confidentialité

---

## 15.1 Chaque école est cloisonnée ✅
Les données d'un établissement ne sont visibles que par ses utilisateurs. Ce cloisonnement est appliqué deux fois : par l'application, et directement par la base de données. Un parent ne voit que ses enfants, un élève que lui-même.

## 15.2 Vos droits ✅
Dans *Mes données personnelles*, chacun peut :
- **télécharger** ses données ;
- gérer ses **consentements** : statistiques d'usage, droit à l'image ;
- demander la **suppression** de son compte.

Une suppression demandée par l'utilisateur ou faite par l'école **anonymise** le compte : nom remplacé, e-mail neutralisé. L'historique scolaire et comptable reste cohérent.

## 15.3 Combien de temps les données sont gardées ✅
L'école fixe la durée de conservation de chaque type de données (*Rétention & RGPD*). Passé ce délai :

| Données | Ce qui se passe |
|---|---|
| Comptes des élèves partis | **désactivés** (connexion impossible, coordonnées effacées) |
| Notes et bulletins des élèves partis | **anonymisés** |
| Dossiers médicaux des élèves partis | **supprimés** |
| Pièces comptables | **signalées** seulement, jamais supprimées automatiquement |
| Journaux de badges | supprimés |
| Journal d'audit | supprimé |
| Notifications | supprimées |
| Messages | supprimés |

Un **aperçu** montre ce qui serait touché avant toute application.

## 15.4 Données qui sortent de l'établissement
L'assistant IA n'en fait pas partie : il calcule ses réponses dans EduPilot, sans service extérieur.

| Quand | Quoi | Vers qui |
|---|---|---|
| SMS, notifications vocales, WhatsApp | numéros de téléphone et messages | prestataire d'envoi |
| Paiement en ligne | montant, référence, numéro du payeur | FedaPay, sur le compte de l'école (MTN, Moov ou Celtiis selon le payeur) |

Ces modules sont **désactivables** (chapitre 1). La comparaison entre les sites d'un même groupe scolaire reste à l'intérieur d'EduPilot : seul le responsable du réseau la voit, et elle ne montre que des chiffres agrégés.

## 15.5 Données sensibles
Les modules **Santé** et **Bien-être** contiennent des données sensibles. Ils ne doivent être activés qu'avec une infirmerie ou une personne formée. Les signalements anonymes du bien-être ne gardent aucun lien avec leur auteur.

### Connexion par téléphone ✅
Les codes de connexion ne sont jamais conservés lisibles : seule une empreinte illisible et une version chiffrée sont gardées, et elles sont effacées dès que le code est utilisé ou épuisé. Le code ne figure ni dans la file d'envoi ni dans le journal des messages. Le numéro doit avoir été **vérifié** par son propriétaire avant de servir à se connecter, et il est de nouveau à vérifier à chaque changement de numéro. Chaque connexion, échec ou vérification par code est inscrit dans le journal d'activité.

## 15.6 Suppression définitive d'un compte ✅
L'administrateur de la plateforme ne peut supprimer définitivement qu'un compte **sans aucun historique** (par exemple un compte créé par erreur). Un élève qui a une inscription, une note ou un paiement est **anonymisé**, jamais effacé : les pièces comptables et l'historique scolaire sont conservés.
