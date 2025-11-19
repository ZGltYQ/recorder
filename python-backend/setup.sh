#!/bin/bash
# Setup script for Python backend

set -e

echo "Setting up Python backend..."

# Create virtual environment if it doesn't exist
if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv venv
fi

# Activate virtual environment
source venv/bin/activate

# Install dependencies
echo "Installing Python dependencies..."
pip install -r requirements.txt

# Download Vosk model if not present
MODELS_DIR="../models"
VOSK_MODEL="vosk-model-small-en-us-0.15"
VOSK_URL="https://alphacephei.com/vosk/models/${VOSK_MODEL}.zip"

if [ ! -d "${MODELS_DIR}/${VOSK_MODEL}" ]; then
    echo "Downloading Vosk model..."
    mkdir -p "$MODELS_DIR"
    cd "$MODELS_DIR"

    if command -v wget &> /dev/null; then
        wget "$VOSK_URL"
    elif command -v curl &> /dev/null; then
        curl -L -O "$VOSK_URL"
    else
        echo "Error: Neither wget nor curl is available. Please install one of them."
        exit 1
    fi

    echo "Extracting Vosk model..."
    unzip "${VOSK_MODEL}.zip"
    rm "${VOSK_MODEL}.zip"

    cd ../python-backend
else
    echo "Vosk model already downloaded."
fi

echo ""
echo "Setup complete!"
echo ""
echo "Speaker Diarization:"
echo "✓ Resemblyzer is installed and ready to use"
echo "✓ No API tokens or accounts required"
echo "✓ Works completely offline"
echo "✓ Automatically downloads models (~17MB) on first use"
echo ""
echo "The app will automatically detect and label different speakers!"
