#!/usr/bin/env bash
# À lancer sur le NOUVEL ordinateur, dans le dépôt cloné depuis le bundle :
#   bash scripts/reprise/installer.sh /chemin/vers/transfert
set -euo pipefail
SRC="${1:?Indiquez le dossier transfert (ex. /media/usb/transfert)}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"

# 1. Branche de travail et dépôt GitHub d'origine (pour pousser plus tard, à la main)
git checkout "$(cat "$SRC/BRANCHE")"
git remote set-url origin https://github.com/TripleV-coder/EduPilot.git
echo "✅ Branche $(git rev-parse --abbrev-ref HEAD), origine GitHub rétablie"

# 2. Secrets (si fournis)
if [ -d "$SRC/secrets" ]; then
  for f in .env .env.local .env.test; do [ -f "$SRC/secrets/$f" ] && cp "$SRC/secrets/$f" "./$f" && chmod 600 "./$f"; done
  echo "✅ Fichiers .env restaurés"
else
  echo "⚠ Pas de secrets : créez .env depuis .env.example (voir docs/DEVELOPMENT.md)"
fi

# 2bis. Dossier de présentation (confidentiel, hors git)
if [ -d "$SRC/presentation" ]; then mkdir -p docs; cp -r "$SRC/presentation" docs/presentation; echo "✅ docs/presentation restauré"; fi

# 3. Mémoire de l'assistant (le nom du dossier dépend du chemin du projet)
if [ -d "$SRC/claude-memoire" ]; then
  SLUG="$(pwd | sed 's/[^A-Za-z0-9]/-/g')"
  mkdir -p "$HOME/.claude/projects/$SLUG"
  cp -r "$SRC/claude-memoire" "$HOME/.claude/projects/$SLUG/memory"
  echo "✅ Mémoire de l'assistant installée"
fi

# 4. Dépendances (SANS_DEPENDANCES=1 pour un essai rapide du transfert)
if [ -z "${SANS_DEPENDANCES:-}" ]; then
node -v | grep -qE '^v(22|24)\.' || echo "⚠ Node 22 ou 24 conseillé (actuel : $(node -v))"
npm ci
npx prisma generate
npx playwright install chromium
fi
command -v ffmpeg >/dev/null || echo "⚠ ffmpeg manquant (vidéos) : sudo apt install ffmpeg"
command -v Xvfb >/dev/null || echo "⚠ Xvfb manquant (vidéos fluides sous Linux) : sudo apt install xvfb"
command -v docker >/dev/null || echo "⚠ Docker manquant (base PostgreSQL de test)"
echo
echo "Installation terminée. Étape suivante (REPRISE.md) :"
echo "  claude            puis taper   /reprise"
echo "  ou, sans surveillance :      bash scripts/reprise/orchestrer.sh"
