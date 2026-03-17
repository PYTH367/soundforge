#!/bin/bash

echo ""
echo "================================================"
echo "  SoundForge — Virtual Music Studio"
echo "================================================"
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js is NOT installed!"
    echo ""
    echo "Please install Node.js from: https://nodejs.org"
    echo "Choose the LTS version."
    echo ""
    exit 1
fi

echo "[OK] Node.js found: $(node --version)"

# Install dependencies if needed
if [ ! -d "backend/node_modules" ]; then
    echo ""
    echo "Installing dependencies (first time only)..."
    cd backend && npm install && cd ..
    echo "[OK] Dependencies installed!"
fi

# Create .env if missing
if [ ! -f "backend/.env" ]; then
    RAND=$(cat /dev/urandom | tr -dc 'a-zA-Z0-9' | head -c 32)
    cat > backend/.env << EOF
JWT_SECRET=soundforge_${RAND}_change_this
PORT=3001
FRONTEND_URL=http://localhost:3001
EOF
    echo "[OK] Config file created"
fi

echo ""
echo "Starting SoundForge server..."
echo ""
echo "================================================"
echo "  Website:     http://localhost:3001"
echo "  Admin Panel: http://localhost:3001/admin.html"
echo "================================================"
echo ""
echo "Press Ctrl+C to stop"
echo ""

cd backend && node server.js
