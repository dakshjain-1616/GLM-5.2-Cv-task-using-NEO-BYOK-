#!/usr/bin/env bash
# TrackLab — one-command launcher
# Installs deps (if needed), starts backend + frontend, opens browser.
set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_ROOT"

BACKEND_DIR="$PROJECT_ROOT/backend"
FRONTEND_DIR="$PROJECT_ROOT/frontend"
VENV_DIR="$PROJECT_ROOT/venv"

# Colors
GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${CYAN}╔══════════════════════════════════════╗${NC}"
echo -e "${CYAN}║        TrackLab — Launching          ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════╝${NC}"

# ---------- Python venv + backend deps ----------
echo -e "${YELLOW}[1/4] Setting up Python environment...${NC}"
if [ ! -d "$VENV_DIR" ]; then
    python3 -m venv "$VENV_DIR"
fi
source "$VENV_DIR/bin/activate"
pip install -q -r "$BACKEND_DIR/requirements.txt"

# ---------- Node deps ----------
echo -e "${YELLOW}[2/4] Installing frontend dependencies...${NC}"
if [ ! -d "$FRONTEND_DIR/node_modules" ]; then
    cd "$FRONTEND_DIR"
    npm install
    cd "$PROJECT_ROOT"
fi

# ---------- Start backend ----------
echo -e "${YELLOW}[3/4] Starting FastAPI backend (port 8000)...${NC}"
cd "$BACKEND_DIR"
uvicorn main:app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!
cd "$PROJECT_ROOT"

# ---------- Start frontend ----------
echo -e "${YELLOW}[4/4] Starting Vite frontend (port 5173)...${NC}"
cd "$FRONTEND_DIR"
npm run dev -- --host 0.0.0.0 --port 5173 &
FRONTEND_PID=$!
cd "$PROJECT_ROOT"

# ---------- Open browser ----------
sleep 3
echo -e "${GREEN}✓ TrackLab is running!${NC}"
echo -e "${GREEN}  Frontend: http://localhost:5173${NC}"
echo -e "${GREEN}  Backend:  http://localhost:8000/api/health${NC}"

if command -v xdg-open &>/dev/null; then
    xdg-open http://localhost:5173 2>/dev/null || true
elif command -v open &>/dev/null; then
    open http://localhost:5173 2>/dev/null || true
fi

# ---------- Cleanup on exit ----------
trap "echo -e '${YELLOW}Shutting down TrackLab...${NC}'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" INT TERM EXIT

# Keep script alive
wait
