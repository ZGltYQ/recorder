#!/bin/bash
# Installation script for Audio Recorder STT

set -e

echo "=================================="
echo "Audio Recorder STT - Installation"
echo "=================================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if running on Linux
if [[ "$OSTYPE" != "linux-gnu"* ]]; then
    echo -e "${RED}Error: This application only supports Linux${NC}"
    exit 1
fi

# Check for required commands
echo "Checking system dependencies..."

MISSING_DEPS=()

command -v node >/dev/null 2>&1 || MISSING_DEPS+=("nodejs")
command -v npm >/dev/null 2>&1 || MISSING_DEPS+=("npm")
command -v python3 >/dev/null 2>&1 || MISSING_DEPS+=("python3")
command -v pip3 >/dev/null 2>&1 || MISSING_DEPS+=("python3-pip")
command -v pactl >/dev/null 2>&1 || MISSING_DEPS+=("pulseaudio-utils")

if [ ${#MISSING_DEPS[@]} -ne 0 ]; then
    echo -e "${RED}Missing dependencies: ${MISSING_DEPS[*]}${NC}"
    echo ""
    echo "Install them with:"
    echo ""
    if command -v dnf &> /dev/null; then
        echo "  sudo dnf install ${MISSING_DEPS[*]}"
    elif command -v apt &> /dev/null; then
        echo "  sudo apt install ${MISSING_DEPS[*]}"
    else
        echo "  Use your package manager to install: ${MISSING_DEPS[*]}"
    fi
    echo ""
    exit 1
fi

echo -e "${GREEN}✓ All system dependencies found${NC}"
echo ""

# Install Node.js dependencies
echo "Installing Node.js dependencies..."
npm install

if [ $? -eq 0 ]; then
    echo -e "${GREEN}✓ Node.js dependencies installed${NC}"
else
    echo -e "${RED}✗ Failed to install Node.js dependencies${NC}"
    exit 1
fi
echo ""

# Set up Python backend
echo "Setting up Python backend..."
cd python-backend
chmod +x setup.sh
./setup.sh

if [ $? -eq 0 ]; then
    echo -e "${GREEN}✓ Python backend set up successfully${NC}"
else
    echo -e "${RED}✗ Failed to set up Python backend${NC}"
    exit 1
fi

cd ..
echo ""

# Build TypeScript
echo "Building TypeScript..."
npm run build

if [ $? -eq 0 ]; then
    echo -e "${GREEN}✓ TypeScript built successfully${NC}"
else
    echo -e "${RED}✗ Failed to build TypeScript${NC}"
    exit 1
fi
echo ""

# Install renderer dependencies
echo "Installing React dependencies..."
cd src/renderer
npm install

if [ $? -eq 0 ]; then
    echo -e "${GREEN}✓ React dependencies installed${NC}"
else
    echo -e "${RED}✗ Failed to install React dependencies${NC}"
    exit 1
fi

cd ../..
echo ""

echo "=================================="
echo -e "${GREEN}Installation Complete!${NC}"
echo "=================================="
echo ""
echo "Next steps:"
echo ""
echo "1. Get an OpenRouter API key:"
echo "   https://openrouter.ai/keys"
echo ""
echo "2. Speaker diarization is ready!"
echo "   ${GREEN}✓${NC} Resemblyzer is installed (no token required)"
echo "   ${GREEN}✓${NC} Works completely offline"
echo "   ${GREEN}✓${NC} Automatically detects different speakers"
echo ""
echo "3. Start the application:"
echo "   npm run dev     # Development mode"
echo "   npm start       # Production mode (after building)"
echo ""
echo "4. Package for distribution:"
echo "   npm run package:appimage   # AppImage"
echo "   npm run package:rpm        # RPM package"
echo ""
echo "For more information, see README.md"
echo ""
