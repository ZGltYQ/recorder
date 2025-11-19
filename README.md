# Audio Recorder STT

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Platform: Linux](https://img.shields.io/badge/Platform-Linux-blue.svg)]()
[![Electron](https://img.shields.io/badge/Electron-28.0-47848F.svg)]()
[![React](https://img.shields.io/badge/React-18.2-61DAFB.svg)]()

An Electron application for Linux that captures system audio, performs real-time speech-to-text transcription with speaker diarization, and provides AI-powered conversation assistance through OpenRouter API.

## 📑 Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Usage](#usage)
- [Architecture](#architecture)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)
- [Performance Tips](#performance-tips)
- [Contributing](#contributing)
- [Changelog](#changelog)
- [License](#license)

## Features

- 🎙️ **Real-time Audio Capture**: Capture audio from any application using PipeWire/PulseAudio
- 🗣️ **Speech-to-Text**: Real-time transcription using Vosk
- 👥 **Speaker Diarization**: Automatically identify and separate different speakers (no tokens required!)
- 🤖 **AI Assistance**: Automatic question detection and response generation via OpenRouter API
- 📝 **Conversation Summary**: Summarize conversations with LLM
- 💾 **History Management**: Store and search conversation history
- 🐧 **Linux Native**: Built specifically for Linux (Nobara/Fedora optimized)

## Screenshots

> **Note**: Add screenshots here to showcase the application UI

**Main Interface:**
- Real-time transcription panel with speaker identification
- AI suggestions panel with context-aware responses
- Audio source selector with monitor/input options

**Features in Action:**
- Speaker diarization with color-coded speakers
- Automatic question detection and AI responses
- Conversation history and search
- Settings panel with API key configuration

*Coming soon: Demo GIF showing the app in action*

## Prerequisites

### System Requirements

- **OS**: Linux (Fedora 38+, Nobara 38+, or similar)
- **Audio**: PipeWire or PulseAudio
- **Python**: 3.10 or higher
- **Node.js**: 18 or higher
- **RAM**: 8GB minimum (16GB recommended)
- **GPU**: Optional (speaker diarization works on CPU)

### System Dependencies

Install required system packages:

```bash
# Fedora/Nobara
sudo dnf install pulseaudio-utils pipewire python3 python3-pip nodejs npm

# Ubuntu/Debian
sudo apt install pulseaudio-utils pipewire python3 python3-pip nodejs npm
```

## Installation

### 1. Clone or Extract

If you haven't already, ensure you're in the project directory:

```bash
cd /home/zgltyq/recorder
```

### 2. Install Node.js Dependencies

```bash
npm install --legacy-peer-deps
```

### 3. Install Python Dependencies (System-wide)

The app uses your system Python installation. Install required packages:

```bash
# Install Python packages for current user
pip install --user vosk webrtcvad-wheels Resemblyzer scikit-learn torch torchaudio soundfile numpy
```

**Note:** The app will automatically check for these packages on startup and offer to install them if missing.

### 4. Download Vosk Model

The app will automatically download the Vosk model on first run. To download manually:

```bash
mkdir -p models
cd models
wget https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip
unzip vosk-model-small-en-us-0.15.zip
rm vosk-model-small-en-us-0.15.zip
cd ..
```

### 5. Configure OpenRouter API (Required for AI Features)

1. Create an account at [OpenRouter](https://openrouter.ai)
2. Generate an API key at [OpenRouter Keys](https://openrouter.ai/keys)
3. Launch the app and enter your API key in Settings

### 6. Speaker Diarization (Automatic)

Speaker diarization is built-in and works automatically!

- ✅ **No configuration needed** - Works out of the box
- ✅ **No API tokens required** - Completely offline
- ✅ **Automatic model download** - Downloads ~17MB on first use
- ✅ **CPU or GPU support** - Works on both

The app automatically identifies and labels different speakers as Speaker_0, Speaker_1, etc.

## Usage

### Development Mode

```bash
# Terminal 1 - Start the React dev server
cd src/renderer
npm start

# Terminal 2 - Start Electron (from project root)
npm run dev
```

### Production Build

```bash
# Build everything
npm run build
npm run build:ui

# Run
npm start
```

### Packaging for Linux

```bash
# Build AppImage (requires system Python 3.10+)
npm run package:appimage

# Build RPM
npm run package:rpm

# Build both
npm run package
```

The packaged app will be in the `dist/` directory.

**Note for AppImage:** The AppImage uses system Python (not bundled). Users need:
- Python 3.10 or higher installed
- Python packages will be auto-installed on first run
- AppImage size: ~200-500MB (instead of 5-6GB with bundled Python)

## How to Use

### 1. Select Audio Source

- Click the dropdown to see available audio sources
- Monitor sources (ending with `.monitor`) capture output from applications
- Regular sources capture microphone input
- Click the refresh button to update the list

### 2. Start Recording

- Select an audio source
- Click "Start Recording"
- The app will begin transcribing audio in real-time

### 3. View Transcriptions

- Live transcriptions appear in the left panel
- Each message shows the speaker (if diarization is enabled), timestamp, and text
- Partial results appear in gray, final results in colored borders

### 4. AI Suggestions

- Questions are automatically detected
- AI-generated responses appear in the right panel
- Click "Copy" to copy a response to your clipboard
- Use the "Summarize" button to get a conversation summary

### 5. Settings

- Click the "⚙️ Settings" button to configure:
  - OpenRouter API key
  - AI model selection
  - Other preferences

## Capturing Audio from Specific Applications

### Option 1: Using Monitor Sources

1. Play audio in your target application (e.g., Google Meet, Firefox)
2. Click refresh in the audio source dropdown
3. Select the monitor source that corresponds to your application
4. Start recording

### Option 2: Creating Virtual Sinks (Advanced)

For more control over which app to capture:

```bash
# Create a virtual sink
pactl load-module module-null-sink sink_name=virtual_meeting sink_properties=device.description=Virtual_Meeting

# Redirect an application's audio to this sink using pavucontrol
pavucontrol &

# In pavucontrol, go to "Playback" tab and redirect your app to "Virtual_Meeting"

# In the app, select "Virtual_Meeting.monitor" as the audio source
```

## Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                          Electron App                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────┐              ┌──────────────────┐         │
│  │  React Frontend  │◄────IPC─────►│  Electron Main   │         │
│  │                  │              │    Process       │         │
│  │  - TranscriptionView            │  - Audio Capture │         │
│  │  - AISuggestionsPanel           │  - IPC Handlers  │         │
│  │  - SettingsPanel │              │  - Database Mgr  │         │
│  │  - AudioSourceSelector          │  - OpenRouter    │         │
│  └──────────────────┘              └──────────────────┘         │
│                                             │                     │
└─────────────────────────────────────────────┼─────────────────────┘
                                              │
                    ┌─────────────────────────┼─────────────────────┐
                    │                         │                     │
                    ▼                         ▼                     ▼
          ┌──────────────────┐    ┌──────────────────┐   ┌──────────────────┐
          │  Python Backend  │    │ OpenRouter API   │   │  SQLite Database │
          │                  │    │                  │   │                  │
          │  - Vosk STT      │    │  - Claude        │   │  - Conversations │
          │  - Resemblyzer   │    │  - GPT-4         │   │  - Messages      │
          │  - Speaker       │    │  - Gemini        │   │  - Settings      │
          │    Diarization   │    │  - Other models  │   │                  │
          └──────────────────┘    └──────────────────┘   └──────────────────┘
                    ▲
                    │
          ┌──────────────────┐
          │  PipeWire/       │
          │  PulseAudio      │
          │                  │
          │  System Audio    │
          └──────────────────┘
```

### Data Flow

1. **Audio Capture**: PipeWire/PulseAudio → Electron Main Process → Python Backend
2. **Transcription**: Python (Vosk) → Electron Main → React UI (real-time updates)
3. **Speaker Identification**: Python (Resemblyzer) → Electron Main → React UI (color-coded)
4. **AI Processing**: React UI → Electron Main → OpenRouter API → AI Suggestions Panel
5. **Data Persistence**: Electron Main → SQLite Database → Conversation History

### Key Components

| Component | Technology | Purpose |
|-----------|-----------|---------|
| **Frontend** | React 18 + TypeScript | User interface and real-time updates |
| **Main Process** | Electron 28 + Node.js | System integration, IPC, audio routing |
| **STT Engine** | Vosk (Python) | Real-time speech recognition |
| **Speaker ID** | Resemblyzer + sklearn | Offline speaker diarization |
| **AI Engine** | OpenRouter API | Context-aware AI responses |
| **Database** | SQLite (better-sqlite3) | Conversation storage and history |
| **Settings** | electron-store | Encrypted configuration |

## Troubleshooting

### Audio Capture Not Working

**Check PipeWire/PulseAudio status:**
```bash
systemctl --user status pipewire pipewire-pulse
```

**List available sources:**
```bash
pactl list short sources
```

**Test audio capture:**
```bash
parecord --list-devices
parecord -d SOURCE_NAME test.wav
```

### Python Backend Errors

**Check Python installation:**
```bash
python3 --version  # Should be 3.10 or higher
python3 -c "import vosk; print('Vosk OK')"
python3 -c "import torch; print('PyTorch OK')"
```

**Reinstall dependencies:**
```bash
pip install --user --upgrade vosk webrtcvad-wheels Resemblyzer scikit-learn torch torchaudio soundfile numpy
```

**Test processor directly:**
```bash
cd python-backend
python3 processor.py
# Should show status message or wait for input
```

### Vosk Model Not Found

Download manually:
```bash
cd models
wget https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip
unzip vosk-model-small-en-us-0.15.zip
```

### Speaker Diarization Not Working

- Resemblyzer models (~17MB) download automatically on first use
- Works on both CPU and GPU (no GPU required)
- Check internet connection for first-time model download
- The app will function without it if downloads fail

### OpenRouter API Errors

- Verify your API key in Settings
- Check your OpenRouter account has credits
- Ensure internet connection is active

## Project Structure

```
recorder/
├── src/
│   ├── main/              # Electron main process
│   │   ├── main.ts
│   │   ├── audio-capture.ts
│   │   ├── conversation-manager.ts
│   │   ├── database.ts
│   │   ├── openrouter.ts
│   │   └── ipc-handlers.ts
│   └── renderer/          # React UI
│       ├── src/
│       │   ├── components/
│       │   └── App.tsx
│       └── public/
├── python-backend/        # Python STT processor
│   ├── processor.py
│   ├── requirements.txt
│   └── setup.sh
├── models/                # Vosk models (downloaded during setup)
└── package.json
```

## Technology Stack

- **Frontend**: React + TypeScript
- **Backend**: Electron (Node.js)
- **Audio Capture**: PipeWire/PulseAudio (via `parecord`)
- **STT**: Vosk (real-time speech recognition)
- **Speaker Diarization**: Resemblyzer + scikit-learn (no tokens required!)
- **LLM**: OpenRouter API (supports Claude, GPT-4, Gemini, etc.)
- **Storage**: SQLite (better-sqlite3)

## FAQ

### General Questions

**Q: Does this work on Windows or macOS?**
A: No, this is Linux-only. The app uses PipeWire/PulseAudio for audio capture which is Linux-specific.

**Q: Do I need an internet connection?**
A: Partially. Transcription and speaker diarization work offline. AI features require internet for OpenRouter API access.

**Q: How much does it cost?**
A: The app itself is free (MIT license). You pay only for OpenRouter API usage based on your chosen model (e.g., GPT-4, Claude).

**Q: Can I use a different AI provider?**
A: Currently only OpenRouter is supported, but it provides access to 100+ models from various providers.

### Technical Questions

**Q: Which Vosk model should I use?**
A: Start with `vosk-model-small-en-us-0.15` (40MB, fast). For better accuracy, try larger models like `vosk-model-en-us-0.22` (1.8GB).

**Q: Does speaker diarization require a GPU?**
A: No, it works on CPU but GPU (CUDA) significantly improves performance.

**Q: How accurate is the transcription?**
A: Depends on audio quality and Vosk model size. Expect 85-95% accuracy with clear audio and medium/large models.

**Q: Can I transcribe non-English audio?**
A: Yes! Download the appropriate Vosk model for your language from [Vosk Models](https://alphacephei.com/vosk/models).

**Q: How much RAM does it use?**
A: Approximately 500MB-2GB depending on model size and speaker diarization settings.

### Privacy & Security

**Q: Is my data stored online?**
A: No. All transcriptions are stored locally in SQLite. Only AI requests are sent to OpenRouter (optional feature).

**Q: Where is my OpenRouter API key stored?**
A: Encrypted locally using electron-store. Never transmitted except to OpenRouter's API.

**Q: Can I use this for confidential meetings?**
A: Yes, but disable AI features if you don't want any data sent externally. Transcription happens entirely on your machine.

### Troubleshooting

**Q: Why can't I see any audio sources?**
A: Ensure PipeWire or PulseAudio is running. Run `systemctl --user status pipewire pipewire-pulse` to check.

**Q: Transcription is very slow, how can I speed it up?**
A: Use a smaller Vosk model, disable speaker diarization, or upgrade your CPU/GPU.

**Q: AI suggestions aren't working?**
A: Verify your OpenRouter API key in Settings and check your internet connection.

## Performance Tips

- **For faster transcription**: Use smaller Vosk models
- **For better accuracy**: Use larger Vosk models or switch to Whisper (requires code modification)
- **For speaker diarization**: GPU highly recommended (NVIDIA with CUDA)
- **Low memory**: Disable speaker diarization or use CPU-only mode

## Contributing

Contributions are welcome! This project is optimized for Linux, especially Nobara/Fedora distributions.

### How to Contribute

1. **Fork the repository**
2. **Create a feature branch**: `git checkout -b feature/amazing-feature`
3. **Make your changes** and test thoroughly
4. **Commit your changes**: `git commit -m 'Add amazing feature'`
5. **Push to the branch**: `git push origin feature/amazing-feature`
6. **Open a Pull Request**

### Development Guidelines

- Follow TypeScript best practices
- Maintain the existing code style
- Add comments for complex logic
- Test on Fedora/Nobara Linux before submitting
- Update documentation for new features

### Areas for Contribution

- Additional language support (Vosk models)
- UI/UX improvements
- Performance optimizations
- Bug fixes and testing
- Documentation improvements
- Export format support (Markdown, JSON, TXT)

### Reporting Issues

Please use GitHub Issues and include:
- Your Linux distribution and version
- Audio system (PipeWire/PulseAudio version)
- Steps to reproduce the issue
- Expected vs actual behavior
- Relevant logs from the console

## Changelog

### Version 1.0.0 (Current)

**Features:**
- ✅ Real-time audio capture from PipeWire/PulseAudio
- ✅ Speech-to-text with Vosk (multiple languages supported)
- ✅ Offline speaker diarization with Resemblyzer
- ✅ AI-powered conversation assistance via OpenRouter
- ✅ Automatic question detection and response generation
- ✅ Conversation summarization
- ✅ SQLite-based conversation history
- ✅ Encrypted settings storage
- ✅ AppImage and RPM packaging support

**Known Issues:**
- Speaker diarization performance degrades with 5+ simultaneous speakers
- Real-time transcription may lag on systems with <8GB RAM
- Some audio sources may require manual PulseAudio configuration

### Planned for v1.1.0

- [ ] Per-message AI suggestion button (in development)
- [ ] Export conversations to multiple formats
- [ ] Conversation search and filtering
- [ ] Customizable keyboard shortcuts
- [ ] System tray mode with quick recording toggle

## License

MIT License - see LICENSE file for details

## Known Limitations

- Linux only (no Windows/macOS support)
- Real-time transcription quality depends on Vosk model size
- Speaker diarization requires significant computational resources
- Internet connection required for AI features (OpenRouter API)

## Roadmap

- [ ] Export conversations to various formats (Markdown, JSON, TXT)
- [ ] Conversation search and filtering
- [ ] Customizable keyboard shortcuts
- [ ] System tray mode
- [ ] Multiple language support
- [ ] Whisper integration for higher quality (optional)
- [ ] Local LLM support (Ollama integration)
