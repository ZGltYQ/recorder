import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';

export interface AudioSource {
  name: string;
  description: string;
  index: number;
  isMonitor: boolean;
  type: 'hardware' | 'monitor' | 'application';
  processId?: number;
  sinkInputId?: number;
  iconName?: string;
}

export interface TranscriptionResult {
  text: string;
  speaker?: string;
  timestamp: number;
  isFinal: boolean;
  messageId?: string;
}

export interface SpeakerUpdate {
  messageId: string;
  speaker: string;
}

export class AudioCapture {
  private audioProcess: ChildProcess | null = null;
  private pythonProcess: ChildProcess | null = null;
  private isRecording: boolean = false;
  private currentSource: string | null = null;
  private onTranscriptionCallback: ((result: TranscriptionResult) => void) | null = null;
  private onSpeakerUpdateCallback: ((updates: SpeakerUpdate[]) => void) | null = null;
  private onErrorCallback: ((error: string) => void) | null = null;
  private pythonCommand: string = 'python3';
  private activeLoopbackModules: number[] = [];
  private currentSourceType: 'hardware' | 'monitor' | 'application' | null = null;
  private voskModelPath: string | null = null;

  constructor(pythonPath?: string) {
    this.isRecording = false;
    if (pythonPath) {
      this.pythonCommand = pythonPath;
    }
  }

  /**
   * Set the Vosk model path for specific language support
   */
  setVoskModelPath(modelPath: string | null): void {
    this.voskModelPath = modelPath;
  }

  /**
   * Set the Python command to use
   */
  setPythonCommand(pythonPath: string): void {
    this.pythonCommand = pythonPath;
  }

  /**
   * List available audio sources from PulseAudio/PipeWire
   */
  async listAudioSources(): Promise<AudioSource[]> {
    return new Promise((resolve, reject) => {
      const pactl = spawn('pactl', ['list', 'sources']);
      let output = '';

      pactl.stdout.on('data', (data) => {
        output += data.toString();
      });

      pactl.stderr.on('data', (data) => {
        console.error('pactl error:', data.toString());
      });

      pactl.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`pactl exited with code ${code}`));
          return;
        }

        const sources: AudioSource[] = [];
        // Split by "Source #" to get individual source blocks
        const sourceBlocks = output.split(/Source #(\d+)/);

        // Process pairs: index at i, content at i+1
        for (let i = 1; i < sourceBlocks.length; i += 2) {
          const index = parseInt(sourceBlocks[i], 10);
          const block = sourceBlocks[i + 1];

          // Extract Name and Description fields
          const nameMatch = block.match(/Name:\s*(.+)/);
          const descMatch = block.match(/Description:\s*(.+)/);

          if (nameMatch) {
            const name = nameMatch[1].trim();
            const description = descMatch ? descMatch[1].trim() : name;
            const isMonitor = name.includes('.monitor') || description.toLowerCase().includes('monitor');

            sources.push({
              name,
              description,
              index,
              isMonitor,
              type: isMonitor ? 'monitor' : 'hardware',
            });
          }
        }

        resolve(sources);
      });
    });
  }

  /**
   * List running processes that have audio output
   */
  async listAudioProcesses(): Promise<Array<{ name: string; pid: number; sinkInputId: number; iconName?: string }>> {
    return new Promise((resolve, reject) => {
      const pactl = spawn('pactl', ['list', 'sink-inputs']);
      let output = '';

      pactl.stdout.on('data', (data) => {
        output += data.toString();
      });

      pactl.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`pactl exited with code ${code}`));
          return;
        }

        const processes: Array<{ name: string; pid: number; sinkInputId: number; iconName?: string }> = [];
        const blocks = output.split(/Sink Input #(\d+)/);

        // Process pairs: sink-input ID at i, content at i+1
        for (let i = 1; i < blocks.length; i += 2) {
          const sinkInputId = parseInt(blocks[i], 10);
          const block = blocks[i + 1];

          const nameMatch = block.match(/application\.name = "([^"]+)"/);
          const pidMatch = block.match(/application\.process\.id = "(\d+)"/);
          const iconMatch = block.match(/application\.icon_name = "([^"]+)"/);

          if (nameMatch && pidMatch) {
            processes.push({
              name: nameMatch[1],
              pid: parseInt(pidMatch[1], 10),
              sinkInputId,
              iconName: iconMatch ? iconMatch[1] : undefined,
            });
          }
        }

        resolve(processes);
      });
    });
  }

  /**
   * Enhanced list of audio sources including hardware, monitors, and applications
   */
  async listAllAudioSources(): Promise<AudioSource[]> {
    try {
      // Get hardware and monitor sources
      const hwSources = await this.listAudioSources();

      // Get application sources
      const apps = await this.listAudioProcesses();
      const appSources: AudioSource[] = apps.map((app) => ({
        name: `app-pid-${app.pid}`, // Use PID instead of sink-input ID (more stable)
        description: `${app.name} (PID: ${app.pid})`,
        index: app.sinkInputId,
        isMonitor: false,
        type: 'application' as const,
        processId: app.pid,
        sinkInputId: app.sinkInputId,
        iconName: app.iconName,
      }));

      return [...hwSources, ...appSources];
    } catch (error) {
      console.error('Error listing audio sources:', error);
      // Fallback to just hardware sources if app listing fails
      return this.listAudioSources();
    }
  }

  /**
   * Find current sink-input ID for a given PID
   */
  private async findSinkInputByPid(pid: number): Promise<number | null> {
    try {
      const processes = await this.listAudioProcesses();
      const process = processes.find((p) => p.pid === pid);
      return process ? process.sinkInputId : null;
    } catch (error) {
      console.error('Error finding sink-input by PID:', error);
      return null;
    }
  }

  /**
   * Create a loopback for application audio capture
   * Returns the monitor source name to use for recording
   */
  private async createApplicationLoopback(sinkInputId: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const sinkName = `app_capture_${sinkInputId}`;
      const monitorName = `${sinkName}.monitor`;

      // Create null sink
      const createSink = spawn('pactl', [
        'load-module',
        'module-null-sink',
        `sink_name=${sinkName}`,
        `sink_properties=device.description="App_Audio_Capture_${sinkInputId}"`,
      ]);

      let moduleIdOutput = '';

      createSink.stdout.on('data', (data) => {
        moduleIdOutput += data.toString();
      });

      createSink.stderr.on('data', (data) => {
        console.error('Error creating null sink:', data.toString());
      });

      createSink.on('close', (code) => {
        if (code !== 0) {
          reject(new Error('Failed to create null sink'));
          return;
        }

        const moduleId = parseInt(moduleIdOutput.trim(), 10);
        if (isNaN(moduleId)) {
          reject(new Error('Failed to parse module ID'));
          return;
        }

        this.activeLoopbackModules.push(moduleId);

        // Move sink-input to the null sink
        const moveSinkInput = spawn('pactl', ['move-sink-input', sinkInputId.toString(), sinkName]);

        moveSinkInput.on('close', (moveCode) => {
          if (moveCode !== 0) {
            console.error('Failed to move sink-input, but continuing with monitor source');
          }

          // Create loopback to route audio back to default sink so user can hear it
          const createLoopback = spawn('pactl', [
            'load-module',
            'module-loopback',
            `source=${monitorName}`,
            'sink=@DEFAULT_SINK@',
            'latency_msec=1',
          ]);

          let loopbackModuleIdOutput = '';

          createLoopback.stdout.on('data', (data) => {
            loopbackModuleIdOutput += data.toString();
          });

          createLoopback.stderr.on('data', (data) => {
            console.error('Error creating loopback:', data.toString());
          });

          createLoopback.on('close', (loopbackCode) => {
            if (loopbackCode === 0) {
              const loopbackModuleId = parseInt(loopbackModuleIdOutput.trim(), 10);
              if (!isNaN(loopbackModuleId)) {
                this.activeLoopbackModules.push(loopbackModuleId);
                console.log(`Created loopback module ${loopbackModuleId} to route audio to speakers`);
              } else {
                console.warn('Failed to parse loopback module ID, audio may not play through speakers');
              }
            } else {
              console.warn('Failed to create loopback module, audio may not play through speakers');
            }

            // Give PulseAudio/PipeWire a moment to fully initialize the modules
            // before we try to connect to the monitor source
            // Increased to 250ms to ensure modules are ready (was 100ms)
            setTimeout(() => {
              resolve(monitorName);
            }, 250);
          });
        });

        moveSinkInput.stderr.on('data', (data) => {
          console.error('Error moving sink-input:', data.toString());
        });
      });
    });
  }

  /**
   * Cleanup application loopback modules
   */
  private async cleanupApplicationLoopback(): Promise<void> {
    const cleanupPromises = this.activeLoopbackModules.map((moduleId) => {
      return new Promise<void>((resolve) => {
        const unload = spawn('pactl', ['unload-module', moduleId.toString()]);

        let stderrOutput = '';

        unload.on('close', (code) => {
          if (code !== 0) {
            // Only log error if it's not "No such entity" (module already gone)
            if (!stderrOutput.includes('No such entity')) {
              console.error(`Failed to unload module ${moduleId}: ${stderrOutput}`);
            }
          }
          resolve();
        });

        unload.stderr.on('data', (data) => {
          stderrOutput += data.toString();
        });
      });
    });

    await Promise.all(cleanupPromises);
    this.activeLoopbackModules = [];
  }

  /**
   * Start recording audio from specified source
   */
  async start(sourceName: string, sourceType?: 'hardware' | 'monitor' | 'application'): Promise<void> {
    if (this.isRecording) {
      throw new Error('Already recording');
    }

    this.currentSource = sourceName;
    this.currentSourceType = sourceType || 'hardware';

    // Handle application sources - create loopback
    let actualSourceName = sourceName;
    if (sourceType === 'application') {
      // Extract PID from source name (format: app-pid-123)
      const match = sourceName.match(/app-pid-(\d+)/);
      if (!match) {
        throw new Error('Invalid application source name');
      }

      const pid = parseInt(match[1], 10);

      // Re-query for current sink-input ID (IDs can change)
      const sinkInputId = await this.findSinkInputByPid(pid);
      if (!sinkInputId) {
        throw new Error(`No active audio stream found for process ${pid}. Make sure the application is playing audio.`);
      }

      try {
        actualSourceName = await this.createApplicationLoopback(sinkInputId);
        console.log(`Created application loopback: ${actualSourceName} for PID ${pid} (sink-input ${sinkInputId})`);
      } catch (error) {
        console.error('Failed to create application loopback:', error);
        throw new Error('Failed to setup application audio capture');
      }
    }

    // Start Python STT processor
    const pythonScript = app.isPackaged
      ? path.join(process.resourcesPath, 'python-backend/processor.py')
      : path.join(__dirname, '../python-backend/processor.py');

    // Set PYTHONUNBUFFERED to ensure real-time output
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
    };

    // Pass Vosk model path if configured
    if (this.voskModelPath) {
      env.VOSK_MODEL_PATH = this.voskModelPath;
      console.log(`Using Vosk model: ${this.voskModelPath}`);
    }

    this.pythonProcess = spawn(this.pythonCommand, [pythonScript], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });

    // Handle Python output (transcription results)
    this.pythonProcess.stdout?.on('data', (data) => {
      try {
        const lines = data.toString().split('\n').filter((line: string) => line.trim());

        lines.forEach((line: string) => {
          try {
            const parsed = JSON.parse(line);

            // Handle different message types from Python
            if (parsed.status) {
              // Status message (e.g., {status: 'ready'})
              console.log('Python status:', parsed);
            } else if (parsed.type === 'speaker_update') {
              // Speaker update from diarization
              console.log('Speaker update:', parsed);
              if (this.onSpeakerUpdateCallback && parsed.updates) {
                this.onSpeakerUpdateCallback(parsed.updates);
              }
            } else if (parsed.type === 'diarization') {
              // Legacy diarization result
              console.log('Diarization result:', parsed);
            } else if (parsed.error) {
              // Error message
              console.error('Python error:', parsed.error);
              if (this.onErrorCallback) {
                this.onErrorCallback(parsed.error);
              }
            } else if (parsed.warning || parsed.info) {
              // Warning or info message
              console.log('Python message:', parsed);
            } else if (parsed.text !== undefined) {
              // Transcription result
              const result: TranscriptionResult = {
                text: parsed.text,
                timestamp: parsed.timestamp || Date.now(),
                isFinal: parsed.isFinal !== undefined ? parsed.isFinal : true,
                speaker: parsed.speaker || undefined,
                messageId: parsed.messageId || undefined,
              };

              console.log('Transcription result:', result);

              if (this.onTranscriptionCallback) {
                this.onTranscriptionCallback(result);
              }
            } else {
              console.warn('Unknown Python message format:', parsed);
            }
          } catch (parseError) {
            console.error('Error parsing Python line:', line, parseError);
          }
        });
      } catch (error) {
        console.error('Error processing Python output:', error);
        if (this.onErrorCallback) {
          this.onErrorCallback(`Parse error: ${error}`);
        }
      }
    });

    this.pythonProcess.stderr?.on('data', (data) => {
      const errorMsg = data.toString();

      // Filter out Vosk informational LOG messages (these are normal, not errors)
      if (errorMsg.includes('LOG (VoskAPI:') || errorMsg.includes('LOG(VoskAPI:')) {
        // Just log to console, don't send to UI as error
        console.log('Vosk info:', errorMsg.trim());
        return;
      }

      // Real errors - log and notify UI
      console.error('Python error:', errorMsg);
      if (this.onErrorCallback) {
        this.onErrorCallback(errorMsg);
      }
    });

    this.pythonProcess.on('close', (code) => {
      console.log(`Python process exited with code ${code}`);
      this.isRecording = false;
    });

    // Verify the source exists before starting recording
    console.log(`Verifying audio source: ${actualSourceName}`);
    if (this.currentSourceType === 'application') {
      // For app sources, verify the monitor source was created successfully
      try {
        await new Promise<void>((resolve, reject) => {
          const verify = spawn('pactl', ['list', 'sources', 'short']);
          let output = '';

          verify.stdout.on('data', (data) => {
            output += data.toString();
          });

          verify.on('close', (code) => {
            if (code === 0 && output.includes(actualSourceName)) {
              console.log(`✓ Monitor source ${actualSourceName} verified and ready`);
              resolve();
            } else {
              console.warn(`⚠ Monitor source ${actualSourceName} not found in pactl output. Recording may fail.`);
              resolve(); // Continue anyway
            }
          });

          verify.on('error', (err) => {
            console.error('Error verifying source:', err);
            resolve(); // Continue anyway
          });
        });
      } catch (err) {
        console.error('Failed to verify monitor source:', err);
      }
    } else {
      // For hardware sources, use the existing verification
      try {
        const sources = await this.listAudioSources();
        const sourceExists = sources.some(s => s.name === actualSourceName);
        console.log(`Source ${actualSourceName} exists in source list: ${sourceExists}`);
        if (!sourceExists) {
          console.warn(`Warning: Source ${actualSourceName} not found. Attempting to use anyway...`);
        }
      } catch (err) {
        console.error('Failed to verify source:', err);
      }
    }

    // Start audio capture
    // Use parec for application monitor sources (better compatibility with PulseAudio loopbacks)
    // Use pw-record for hardware sources (better PipeWire native support)
    const useParec = this.currentSourceType === 'application';

    let recordCmd: string;
    if (useParec) {
      recordCmd = 'parec';
      console.log(`Starting parec for ${this.currentSourceType} source: ${actualSourceName}`);
      console.log(`Full command: parec -d ${actualSourceName} --format s16le --rate 16000 --channels 1`);
      this.audioProcess = spawn('parec', [
        '-d', actualSourceName,
        '--format', 's16le',
        '--rate', '16000',
        '--channels', '1',
      ]);
    } else {
      recordCmd = 'pw-record';
      console.log(`Starting pw-record for ${this.currentSourceType} source: ${actualSourceName}`);
      console.log(`Full command: pw-record --rate 16000 --channels 1 --format s16 --target ${actualSourceName} -`);
      this.audioProcess = spawn('pw-record', [
        '--rate', '16000',
        '--channels', '1',
        '--format', 's16',
        '--target', actualSourceName,
        '-', // Output to stdout
      ]);
    }

    // Pipe audio to Python process
    if (this.audioProcess.stdout && this.pythonProcess.stdin) {
      this.audioProcess.stdout.pipe(this.pythonProcess.stdin);
      console.log(`Piped ${recordCmd} stdout to Python stdin`);

      // Debug: Monitor audio capture stdout for data
      let bytesReceived = 0;
      this.audioProcess.stdout.on('data', (chunk) => {
        bytesReceived += chunk.length;
        if (bytesReceived % 16000 === 0) {
          // Log every second of audio (16000 bytes = 1 second at 16kHz mono 16-bit)
          console.log(`${recordCmd}: ${bytesReceived} bytes sent to Python`);
        }
      });

      this.audioProcess.stdout.on('end', () => {
        console.log(`${recordCmd} stdout ended (EOF)`);
      });

      this.audioProcess.stdout.on('error', (err) => {
        console.error(`${recordCmd} stdout error:`, err);
      });
    } else {
      console.error('Failed to setup pipe:', {
        audioStdout: !!this.audioProcess.stdout,
        pythonStdin: !!this.pythonProcess.stdin,
      });
    }

    this.audioProcess.stderr?.on('data', (data) => {
      console.error(`${recordCmd} error:`, data.toString());
      if (this.onErrorCallback) {
        this.onErrorCallback(`Audio capture error: ${data.toString()}`);
      }
    });

    this.audioProcess.on('close', (code, signal) => {
      console.log(`Audio process (${recordCmd}) exited with code ${code}, signal ${signal}`);
      if (code !== null && code !== 0) {
        console.error(`${recordCmd} failed with exit code ${code}`);
      }
      this.stop();
    });

    this.audioProcess.on('error', (error) => {
      console.error(`${recordCmd} spawn error:`, error);
    });

    this.audioProcess.on('exit', (code, signal) => {
      console.log(`${recordCmd} exit event: code=${code}, signal=${signal}`);
    });

    this.isRecording = true;
  }

  /**
   * Stop recording
   */
  async stop(): Promise<void> {
    if (this.audioProcess) {
      this.audioProcess.kill('SIGTERM');
      this.audioProcess = null;
    }

    if (this.pythonProcess) {
      this.pythonProcess.kill('SIGTERM');
      this.pythonProcess = null;
    }

    // Cleanup application loopback if it was used
    if (this.currentSourceType === 'application' && this.activeLoopbackModules.length > 0) {
      try {
        await this.cleanupApplicationLoopback();
      } catch (error) {
        console.error('Error cleaning up application loopback:', error);
      }
    }

    this.isRecording = false;
    this.currentSource = null;
    this.currentSourceType = null;
  }

  /**
   * Check if currently recording
   */
  getIsRecording(): boolean {
    return this.isRecording;
  }

  /**
   * Get current audio source
   */
  getCurrentSource(): string | null {
    return this.currentSource;
  }

  /**
   * Set transcription callback
   */
  onTranscription(callback: (result: TranscriptionResult) => void): void {
    this.onTranscriptionCallback = callback;
  }

  /**
   * Set error callback
   */
  onError(callback: (error: string) => void): void {
    this.onErrorCallback = callback;
  }

  /**
   * Set speaker update callback
   */
  onSpeakerUpdate(callback: (updates: SpeakerUpdate[]) => void): void {
    this.onSpeakerUpdateCallback = callback;
  }
}
