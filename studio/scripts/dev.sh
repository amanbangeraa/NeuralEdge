#!/usr/bin/env bash
# NeuralEdge Studio — Development startup script
# Starts backend + frontend concurrently

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STUDIO_DIR="$(dirname "$SCRIPT_DIR")"

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║      NeuralEdge Studio — Dev Mode        ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# Check Node
if ! command -v node &> /dev/null; then
  echo "❌ Node.js not found. Install from https://nodejs.org"
  exit 1
fi

NODE_VER=$(node -v | cut -c2- | cut -d. -f1)
if [ "$NODE_VER" -lt 18 ]; then
  echo "❌ Node.js 18+ required (found $(node -v))"
  exit 1
fi

echo "✓ Node.js $(node -v)"

# Install deps if needed
if [ ! -d "$STUDIO_DIR/backend/node_modules" ]; then
  echo "📦 Installing backend dependencies..."
  npm install --prefix "$STUDIO_DIR/backend" --legacy-peer-deps
fi

if [ ! -d "$STUDIO_DIR/frontend/node_modules" ]; then
  echo "📦 Installing frontend dependencies..."
  npm install --prefix "$STUDIO_DIR/frontend" --legacy-peer-deps
fi

echo ""
echo "🚀 Starting services..."
echo "   Backend  → http://localhost:3001"
echo "   Frontend → http://localhost:5173"
echo "   WebSocket→ ws://localhost:3001/ws"
echo ""
echo "Press Ctrl+C to stop all services."
echo ""

# Start both
trap 'kill $(jobs -p) 2>/dev/null; exit' INT TERM EXIT

# Backend
(
  cd "$STUDIO_DIR/backend"
  npx tsx watch src/server.ts
) &
BACKEND_PID=$!

# Wait for backend to start
sleep 2

# Frontend
(
  cd "$STUDIO_DIR/frontend"
  npx vite
) &
FRONTEND_PID=$!

wait $BACKEND_PID $FRONTEND_PID
