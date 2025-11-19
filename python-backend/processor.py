#!/usr/bin/env python3
"""
Audio processing backend for real-time STT with speaker diarization
"""

import sys
import json
import wave
import tempfile
import os
from pathlib import Path
from queue import Queue
from threading import Thread
import time

# Vosk for STT
try:
    from vosk import Model, KaldiRecognizer
    VOSK_AVAILABLE = True
except ImportError:
    VOSK_AVAILABLE = False
    print(json.dumps({"error": "Vosk not installed. Install with: pip install vosk"}), flush=True)

# Resemblyzer for speaker diarization
try:
    from resemblyzer import VoiceEncoder, preprocess_wav
    from sklearn.cluster import AgglomerativeClustering
    import numpy as np
    RESEMBLYZER_AVAILABLE = True
except ImportError:
    RESEMBLYZER_AVAILABLE = False
    print(json.dumps({"error": "Resemblyzer not installed. Install with: pip install Resemblyzer scikit-learn"}), flush=True)


class AudioProcessor:
    def __init__(self, model_path=None, sample_rate=16000):
        self.sample_rate = sample_rate
        self.buffer = bytearray()
        self.chunk_size = sample_rate * 2  # 1 second of audio (16bit = 2 bytes per sample)
        self.audio_chunks = []
        self.chunk_queue = Queue()

        # Track messages and their timestamps for speaker assignment
        self.message_tracker = []  # [(message_id, start_time, end_time, text)]
        self.current_message_id = 0
        self.chunk_start_time = 0  # Track audio timeline

        # Initialize Vosk
        if not VOSK_AVAILABLE:
            raise RuntimeError("Vosk is not available")

        # Try to find Vosk model
        if model_path is None:
            model_path = self.find_vosk_model()

        if not os.path.exists(model_path):
            raise RuntimeError(f"Vosk model not found at {model_path}")

        self.model = Model(model_path)
        self.recognizer = KaldiRecognizer(self.model, sample_rate)
        self.recognizer.SetWords(True)

        # Initialize Resemblyzer if available
        self.voice_encoder = None
        self.diarization_enabled = False
        self.speaker_embeddings = {}  # Track embeddings for each speaker cluster
        self.speaker_counter = 0  # For assigning Speaker_0, Speaker_1, etc.

        if RESEMBLYZER_AVAILABLE:
            try:
                print(json.dumps({"info": "Loading speaker diarization model (Resemblyzer)..."}), flush=True)
                self.voice_encoder = VoiceEncoder()
                print(json.dumps({"info": "Speaker diarization loaded successfully (no token required)"}), flush=True)
                self.diarization_enabled = True
            except Exception as e:
                print(json.dumps({"warning": f"Speaker diarization failed to load: {e}"}), flush=True)
        else:
            print(json.dumps({
                "warning": "Resemblyzer not installed",
                "info": "Speaker diarization disabled. Install with: pip install Resemblyzer scikit-learn"
            }), flush=True)

        # Start background thread for diarization
        self.diarization_thread = Thread(target=self.process_diarization, daemon=True)
        self.diarization_thread.start()

        self.temp_dir = tempfile.mkdtemp()
        self.chunk_counter = 0

    def find_vosk_model(self):
        """Try to find Vosk model in common locations (supports multiple languages)"""
        base_dir = os.path.join(os.path.dirname(__file__), '..', 'models')

        # Check for language-specific models in order of preference (large > medium > small)
        model_patterns = [
            # English models (large > medium > small)
            'vosk-model-en-us-0.42',
            'vosk-model-en-us-0.22',
            'vosk-model-en-us-0.22-lgraph',
            'vosk-model-small-en-us-0.15',
            'vosk-model-en-*',
            # Russian models (large > small)
            'vosk-model-ru-0.42',
            'vosk-model-small-ru-0.22',
            'vosk-model-ru-*',
            # Ukrainian models (large > small)
            'vosk-model-uk-v3',
            'vosk-model-small-uk-v3-nano',
            'vosk-model-uk-*',
            # Multilingual models
            'vosk-model-small-*',
            'vosk-model-*',
        ]

        possible_paths = []
        for pattern in model_patterns:
            possible_paths.append(os.path.join(base_dir, pattern))

        # Also check system locations
        possible_paths.extend([
            '/usr/share/vosk/models/vosk-model-*',
            os.path.expanduser('~/.local/share/vosk/models/vosk-model-*'),
        ])

        for path_pattern in possible_paths:
            if '*' in path_pattern:
                # Glob pattern
                import glob
                matches = glob.glob(path_pattern)
                if matches:
                    return matches[0]
            elif os.path.exists(path_pattern):
                return path_pattern

        raise RuntimeError(
            "Vosk model not found. Download models from: "
            "https://alphacephei.com/vosk/models\n"
            "Recommended models:\n"
            "  Large (best accuracy, slower):\n"
            "    - English: vosk-model-en-us-0.42 (1.9 GB)\n"
            "    - Russian: vosk-model-ru-0.42 (2.5 GB)\n"
            "    - Ukrainian: vosk-model-uk-v3 (1.3 GB)\n"
            "  Medium (balanced):\n"
            "    - English: vosk-model-en-us-0.22-lgraph (128 MB)\n"
            "  Small (fastest, lower accuracy):\n"
            "    - English: vosk-model-small-en-us-0.15 (40 MB)\n"
            "    - Russian: vosk-model-small-ru-0.22 (45 MB)\n"
            "    - Ukrainian: vosk-model-small-uk-v3-nano (73 MB)\n"
            "Place models in: " + os.path.abspath(base_dir)
        )

    def process_audio_chunk(self, data):
        """Process audio chunk with Vosk for real-time STT"""
        self.buffer.extend(data)

        # Track audio timeline (in seconds)
        audio_duration = len(data) / (self.sample_rate * 2)  # 16-bit = 2 bytes per sample
        current_time = self.chunk_start_time

        # Process in chunks for better real-time performance
        while len(self.buffer) >= 4000:
            chunk = bytes(self.buffer[:4000])
            self.buffer = self.buffer[4000:]

            if self.recognizer.AcceptWaveform(chunk):
                result = json.loads(self.recognizer.Result())
                if result.get('text'):
                    # Generate unique message ID
                    self.current_message_id += 1
                    msg_id = f"msg_{self.current_message_id}"

                    # Estimate message duration (rough approximation)
                    msg_duration = len(result['text'].split()) * 0.5  # ~0.5 sec per word

                    # Calculate which diarization chunk this message belongs to
                    # based on audio timeline (each chunk is 10 seconds)
                    message_chunk_id = int(current_time / 10)

                    # Track this message for speaker assignment
                    self.message_tracker.append({
                        'id': msg_id,
                        'start': current_time,
                        'end': current_time + msg_duration,
                        'text': result['text'],
                        'chunk_id': message_chunk_id
                    })

                    print(json.dumps({
                        'info': f'📨 Message {msg_id} created with chunk_id={message_chunk_id} (time={current_time:.1f}s), text="{result["text"][:50]}"'
                    }), flush=True)

                    return {
                        'text': result['text'],
                        'timestamp': time.time() * 1000,
                        'isFinal': True,
                        'speaker': None,  # Will be filled by diarization
                        'messageId': msg_id
                    }
            else:
                # Partial result
                result = json.loads(self.recognizer.PartialResult())
                if result.get('partial'):
                    return {
                        'text': result['partial'],
                        'timestamp': time.time() * 1000,
                        'isFinal': False,
                        'speaker': None
                    }

        # Update timeline
        self.chunk_start_time += audio_duration
        return None

    def save_audio_chunk(self, data):
        """Save audio chunk for later diarization"""
        if self.voice_encoder is None:
            return

        self.audio_chunks.append(data)

        # Process every 10 seconds of audio
        if len(self.audio_chunks) * 4000 >= self.sample_rate * 2 * 10:
            audio_data = b''.join(self.audio_chunks)
            print(json.dumps({
                'info': f'🔄 Queueing chunk {self.chunk_counter} for diarization ({len(audio_data)} bytes)'
            }), flush=True)
            self.chunk_queue.put((self.chunk_counter, audio_data))
            self.chunk_counter += 1
            self.audio_chunks = []

    def process_diarization(self):
        """Background thread for speaker diarization using Resemblyzer"""
        if self.voice_encoder is None:
            return

        while True:
            chunk_id, audio_data = self.chunk_queue.get()

            # Wait 15 seconds for Vosk to finalize transcriptions for this chunk
            # Without this delay, messages may not be in the tracker yet
            # This gives Vosk time to detect pauses in speech and create final transcriptions
            # Extended from 5 to 15 seconds to handle delayed finalizations
            print(json.dumps({
                'info': f'⏳ Waiting 15 seconds before processing chunk {chunk_id} to allow transcriptions to finalize...'
            }), flush=True)
            time.sleep(15)

            print(json.dumps({
                'info': f'🎵 Processing diarization for chunk {chunk_id}, audio size: {len(audio_data)} bytes'
            }), flush=True)

            try:
                # Save to temp WAV file
                temp_file = os.path.join(self.temp_dir, f'chunk_{chunk_id}.wav')
                with wave.open(temp_file, 'wb') as wf:
                    wf.setnchannels(1)
                    wf.setsampwidth(2)  # 16-bit
                    wf.setframerate(self.sample_rate)
                    wf.writeframes(audio_data)

                # Load and preprocess audio for Resemblyzer
                try:
                    wav = preprocess_wav(temp_file)

                    # Validate preprocessed audio for NaN/Inf values
                    if np.isnan(wav).any() or np.isinf(wav).any():
                        print(json.dumps({
                            'warning': f'⚠️ Invalid audio data in chunk {chunk_id} (contains NaN/Inf), skipping diarization'
                        }), flush=True)
                        os.remove(temp_file)
                        continue

                    # Check if audio has sufficient energy (not all silence)
                    rms = np.sqrt(np.mean(wav**2))
                    if rms < 0.001:  # Very low energy threshold for entire chunk
                        print(json.dumps({
                            'warning': f'⚠️ Chunk {chunk_id} audio too quiet (RMS: {rms:.6f}), skipping diarization'
                        }), flush=True)
                        os.remove(temp_file)
                        continue

                except Exception as e:
                    print(json.dumps({
                        'error': f'Failed to preprocess audio for chunk {chunk_id}: {str(e)}'
                    }), flush=True)
                    os.remove(temp_file)
                    continue

                # Get messages for this chunk
                print(json.dumps({
                    'debug': f'🔍 Diarization checking chunk {chunk_id}, total messages in tracker: {len(self.message_tracker)}',
                    'all_messages': [{'id': m['id'], 'chunk_id': m['chunk_id']} for m in self.message_tracker]
                }), flush=True)

                chunk_messages = [msg for msg in self.message_tracker if msg['chunk_id'] == chunk_id]

                print(json.dumps({
                    'info': f'📝 Found {len(chunk_messages)} messages for chunk {chunk_id}',
                    'messages': [{'id': m['id'], 'text': m['text'][:30]} for m in chunk_messages]
                }), flush=True)

                if not chunk_messages:
                    print(json.dumps({
                        'warning': f'No messages found for chunk {chunk_id}, skipping diarization'
                    }), flush=True)
                    os.remove(temp_file)
                    continue

                # Extract embeddings for each message time segment
                chunk_start_time = chunk_id * 10  # Each chunk is 10 seconds
                embeddings = []
                message_indices = []

                for i, msg in enumerate(chunk_messages):
                    # Calculate sample indices for this message within the chunk
                    start_sample = int((msg['start'] - chunk_start_time) * self.sample_rate)
                    end_sample = int((msg['end'] - chunk_start_time) * self.sample_rate)

                    # Ensure indices are within bounds
                    start_sample = max(0, min(start_sample, len(wav)))
                    end_sample = max(start_sample, min(end_sample, len(wav)))

                    if end_sample - start_sample > self.sample_rate * 0.3:  # At least 0.3 seconds
                        segment = wav[start_sample:end_sample]
                        if len(segment) > 0:
                            # Validate segment data before processing
                            if np.isnan(segment).any() or np.isinf(segment).any():
                                print(json.dumps({
                                    'debug': f'⚠️ Skipping message {msg["id"]} - segment contains NaN/Inf values'
                                }), flush=True)
                                continue

                            # Check if segment has sufficient audio energy (not silence)
                            rms = np.sqrt(np.mean(segment**2))
                            if rms < 0.01:  # Too quiet, likely silence
                                print(json.dumps({
                                    'debug': f'⚠️ Skipping message {msg["id"]} - audio too quiet (RMS: {rms:.6f})'
                                }), flush=True)
                                continue

                            try:
                                # Get embedding for this segment
                                embed = self.voice_encoder.embed_utterance(segment)

                                # Check if embedding contains NaN or invalid values
                                if np.isnan(embed).any() or np.isinf(embed).any():
                                    print(json.dumps({
                                        'warning': f'⚠️ Invalid embedding for message {msg["id"]}, skipping'
                                    }), flush=True)
                                    continue

                                embeddings.append(embed)
                                message_indices.append(i)
                            except Exception as e:
                                print(json.dumps({
                                    'warning': f'⚠️ Failed to extract embedding for message {msg["id"]}: {str(e)}'
                                }), flush=True)
                                continue

                print(json.dumps({
                    'info': f'🎤 Extracted {len(embeddings)} embeddings from {len(chunk_messages)} messages'
                }), flush=True)

                if len(embeddings) < 1:
                    print(json.dumps({
                        'warning': f'No valid embeddings extracted for chunk {chunk_id}, skipping'
                    }), flush=True)
                    os.remove(temp_file)
                    continue

                embeddings = np.array(embeddings)

                # Cluster embeddings to identify speakers
                # Use agglomerative clustering with a distance threshold
                n_speakers = min(len(embeddings), 6)  # Max 6 speakers

                if len(embeddings) > 1:
                    clustering = AgglomerativeClustering(
                        n_clusters=None,
                        distance_threshold=0.5,
                        linkage='average'
                    )
                    labels = clustering.fit_predict(embeddings)
                else:
                    labels = np.array([0])

                # Assign speaker labels to messages
                speaker_updates = []
                for idx, msg_idx in enumerate(message_indices):
                    msg = chunk_messages[msg_idx]
                    cluster_id = labels[idx]

                    # Map cluster to speaker name
                    if cluster_id not in self.speaker_embeddings:
                        self.speaker_embeddings[cluster_id] = self.speaker_counter
                        self.speaker_counter += 1

                    speaker_name = f"Speaker_{self.speaker_embeddings[cluster_id]}"

                    speaker_updates.append({
                        'messageId': msg['id'],
                        'speaker': speaker_name
                    })

                # Send speaker updates
                if speaker_updates:
                    print(json.dumps({
                        'info': f'✅ Sending {len(speaker_updates)} speaker updates for chunk {chunk_id}'
                    }), flush=True)
                    print(json.dumps({
                        'type': 'speaker_update',
                        'updates': speaker_updates
                    }), flush=True)
                else:
                    print(json.dumps({
                        'warning': f'No speaker updates generated for chunk {chunk_id}'
                    }), flush=True)

                # Clean up
                os.remove(temp_file)

            except Exception as e:
                print(json.dumps({
                    'error': f'Diarization error: {str(e)}'
                }), flush=True)

    def run(self):
        """Main processing loop"""
        print(json.dumps({'status': 'ready', 'diarization': self.voice_encoder is not None}), flush=True)

        while True:
            # Read from stdin (audio data from Electron)
            data = sys.stdin.buffer.read(4000)

            if len(data) == 0:
                break

            # Process for real-time STT
            result = self.process_audio_chunk(data)
            if result:
                print(json.dumps(result), flush=True)

            # Save for diarization
            self.save_audio_chunk(data)


def main():
    try:
        # Get model path from environment or use default
        model_path = os.environ.get('VOSK_MODEL_PATH')

        processor = AudioProcessor(model_path=model_path)
        processor.run()

    except Exception as e:
        print(json.dumps({'error': str(e)}), flush=True)
        sys.exit(1)


if __name__ == '__main__':
    main()
