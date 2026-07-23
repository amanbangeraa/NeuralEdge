#!/usr/bin/env bash
# NeuralEdge Studio — Production build script

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STUDIO_DIR="$(dirname "$SCRIPT_DIR")"

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║    NeuralEdge Studio — Production Build  ║"
echo "╚══════════════════════════════════════════╝"
echo ""

echo "📦 Building backend..."
cd "$STUDIO_DIR/backend"
npm install --legacy-peer-deps
npx tsc -p tsconfig.json
echo "✓ Backend built → dist/"

echo ""
echo "🎨 Building frontend..."
cd "$STUDIO_DIR/frontend"
npm install --legacy-peer-deps
npx vite build
echo "✓ Frontend built → dist/"

echo ""
echo "✅ Production build complete."
echo "   Start with: node studio/backend/dist/src/server.js"
echo ""
