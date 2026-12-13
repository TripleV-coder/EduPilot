#!/usr/bin/env bash
# Enchaîne les phases de docs/reprise/phases avec Claude Code en mode non interactif.
# Chaque phase part d'un contexte neuf, écrit son état dans docs/reprise/etat/phase-NN.json,
# puis l'orchestrateur RE-VÉRIFIE lui-même (types, lint, tests) avant de passer à la suite.
#
#   bash scripts/reprise/orchestrer.sh            # de la première phase non terminée à la 10
#   bash scripts/reprise/orchestrer.sh 02 05      # phases 02 à 05 seulement
#   BUDGET_PHASE_USD=40 bash scripts/reprise/orchestrer.sh
#
# Jamais de push, de déploiement ni d'action extérieure (voir claude-settings.json, « deny »).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
PHASES_DIR="docs/reprise/phases"
ETAT_DIR="docs/reprise/etat"
LOG_DIR="docs/reprise/logs"
SETTINGS="scripts/reprise/claude-settings.json"
mkdir -p "$ETAT_DIR" "$LOG_DIR"

command -v claude >/dev/null || { echo "Claude Code introuvable (npm i -g @anthropic-ai/claude-code)"; exit 1; }

statut_de() { # $1 = NN → ok | bloque | absent
  local f="$ETAT_DIR/phase-$1.json"
  [ -f "$f" ] || { echo absent; return; }
  node -e 'try{const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).statut;console.log(s||"absent")}catch{console.log("illisible")}' "$f"
}

verifier() { # contrôle indépendant après chaque phase
  echo "── Vérification indépendante (types, lint, tests unitaires)"
  npm run -s type-check && npm run -s lint && npx vitest run --reporter=dot
}

DEBUT="${1:-}"
FIN="${2:-10}"
for fichier in $(ls "$PHASES_DIR"/*.md | sort); do
  nn="$(basename "$fichier" | cut -c1-2)"
  [ -n "$DEBUT" ] && [ "$nn" \< "$DEBUT" ] && continue
  [ "$nn" \> "$FIN" ] && break
  if [ "$(statut_de "$nn")" = "ok" ]; then echo "Phase $nn déjà terminée, suivante."; continue; fi

  horodatage="$(date +%Y%m%d-%H%M%S)"
  journal="$LOG_DIR/phase-$nn-$horodatage.log"
  echo "════ Phase $nn : $(head -1 "$fichier" | sed 's/^# //')  (journal : $journal)"

  invite="Exécute la phase $nn de la reprise. Lis d'abord docs/reprise/CONTEXTE.md puis $fichier en entier, et suis-le à la lettre. Tu travailles sans humain : ne pose pas de question, écris \"statut\": \"bloque\" avec tes questions dans \"reste\" si une décision métier manque. Termine OBLIGATOIREMENT en écrivant $ETAT_DIR/phase-$nn.json."
  budget=()
  [ -n "${BUDGET_PHASE_USD:-}" ] && budget=(--max-budget-usd "$BUDGET_PHASE_USD")

  claude -p "$invite" \
    --settings "$SETTINGS" \
    --permission-mode acceptEdits \
    "${budget[@]}" 2>&1 | tee "$journal"

  s="$(statut_de "$nn")"
  if [ "$s" != "ok" ]; then
    echo "✋ Phase $nn : statut « $s ». Arrêt. Lire $ETAT_DIR/phase-$nn.json (reste, actions humaines),"
    echo "   régler le point, puis relancer : bash scripts/reprise/orchestrer.sh $nn"
    exit 2
  fi
  if ! verifier >>"$journal" 2>&1; then
    echo "✋ Phase $nn déclarée ok mais la vérification indépendante échoue (voir $journal). Arrêt."
    node -e 'const f=process.argv[1],j=JSON.parse(require("fs").readFileSync(f,"utf8"));j.statut="bloque";(j.reste??=[]).push("Vérification indépendante de l orchestrateur en échec");require("fs").writeFileSync(f,JSON.stringify(j,null,2))' "$ETAT_DIR/phase-$nn.json"
    exit 3
  fi
  echo "✅ Phase $nn terminée et vérifiée."
done

echo
echo "Toutes les phases demandées sont terminées. Actions humaines à faire :"
node -e '
const fs=require("fs"),d=process.argv[1];
for (const f of fs.readdirSync(d).filter(x=>/^phase-\d+\.json$/.test(x)).sort()) {
  const j=JSON.parse(fs.readFileSync(d+"/"+f,"utf8"));
  for (const a of j.actions_humaines??[]) console.log(" - ["+j.phase+"] "+a);
}' "$ETAT_DIR"
