#!/bin/bash
# Development launcher script

echo "Starting Audio Recorder STT in development mode..."
echo ""

# Check if HUGGINGFACE_TOKEN is set
if [ -z "$HUGGINGFACE_TOKEN" ]; then
    echo "Warning: HUGGINGFACE_TOKEN not set. Speaker diarization will be disabled."
    echo "To enable it, run: export HUGGINGFACE_TOKEN=your_token"
    echo ""
fi

# Start both processes
echo "Starting React dev server and Electron..."
npm run dev
