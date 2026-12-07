#!/usr/bin/env bash
# À lancer sur l'ANCIEN ordinateur. Produit transfert/ :
#   - edupilot.bundle : tout l'historique git (toutes les branches), commits non poussés compris ;
#   - claude-memoire/ : la mémoire de l'assistant pour ce projet (facultatif) ;
#   - presentation/ : docs/presentation (confidentiel, hors git) ;
#   - secrets/ : .env, .env.local, .env.test — SEULEMENT avec --avec-secrets ;
#   - LISEZMOI.txt.
# Rien n'est envoyé nulle part : copiez le dossier sur une clé USB (pas de cloud pour les secrets).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"
OUT="$ROOT/transfert"; mkdir -p "$OUT"

if [ -n "$(git status --porcelain)" ]; then
  echo "⚠ Fichiers non commités :"; git status --short
  echo "Ils ne sont PAS dans le bundle. Commitez-les d'abord (ou Ctrl+C)."; read -r -p "Continuer quand même ? [o/N] " r
  [ "$r" = "o" ] || exit 1
fi

git bundle create "$OUT/edupilot.bundle" --all
git bundle verify "$OUT/edupilot.bundle" >/dev/null && echo "✅ Bundle vérifié : $(du -h "$OUT/edupilot.bundle" | cut -f1)"
git rev-parse --abbrev-ref HEAD > "$OUT/BRANCHE"

SLUG="$(pwd | sed 's/[^A-Za-z0-9]/-/g')"
MEM="$HOME/.claude/projects/$SLUG/memory"
if [ -d "$MEM" ]; then rm -rf "$OUT/claude-memoire"; cp -r "$MEM" "$OUT/claude-memoire"; echo "✅ Mémoire de l'assistant copiée"; fi

# Dossier de présentation : confidentiel, volontairement hors de git (.gitignore) → copié à part
if [ -d docs/presentation ]; then rm -rf "$OUT/presentation"; cp -r docs/presentation "$OUT/presentation"; echo "✅ Dossier de présentation copié (hors git)"; fi

if [ "${1:-}" = "--avec-secrets" ]; then
  mkdir -p "$OUT/secrets"; chmod 700 "$OUT/secrets"
  for f in .env .env.local .env.test; do [ -f "$f" ] && cp "$f" "$OUT/secrets/$f"; done
  chmod 600 "$OUT/secrets/"* 2>/dev/null || true
  echo "✅ Secrets copiés dans transfert/secrets (clé USB uniquement, à effacer ensuite)"
fi

cat > "$OUT/LISEZMOI.txt" <<TXT
Sur le NOUVEL ordinateur, dans le dossier où mettre le projet :
  git clone transfert/edupilot.bundle edupilot-master
  cd edupilot-master
  bash scripts/reprise/installer.sh /chemin/vers/transfert
Puis suivre REPRISE.md.
TXT
echo "📦 Prêt : $OUT  (copier tout le dossier sur la clé USB)"
