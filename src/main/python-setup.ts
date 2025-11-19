import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';

export interface PythonSetupResult {
  success: boolean;
  message: string;
  pythonPath?: string;
  missingPackages?: string[];
}

/**
 * Check if Python 3 is installed and meets minimum version requirement
 */
export async function checkPythonInstallation(): Promise<{ installed: boolean; version?: string; path?: string }> {
  return new Promise((resolve) => {
    // Check for virtual environment Python (only in development)
    const pythonCommands = app.isPackaged
      ? ['python3', 'python']
      : (() => {
          const venvPythonPath = path.join(__dirname, '../python-backend/venv/bin/python3');
          return fs.existsSync(venvPythonPath)
            ? [venvPythonPath, 'python3', 'python']
            : ['python3', 'python'];
        })();

    const checkCommand = (cmd: string, index: number) => {
      const proc = spawn(cmd, ['--version']);
      let output = '';

      proc.stdout?.on('data', (data) => {
        output += data.toString();
      });

      proc.stderr?.on('data', (data) => {
        output += data.toString();
      });

      proc.on('close', (code) => {
        if (code === 0 && output.includes('Python 3')) {
          const versionMatch = output.match(/Python (\d+\.\d+\.\d+)/);
          const version = versionMatch ? versionMatch[1] : 'unknown';
          resolve({ installed: true, version, path: cmd });
        } else if (index < pythonCommands.length - 1) {
          checkCommand(pythonCommands[index + 1], index + 1);
        } else {
          resolve({ installed: false });
        }
      });

      proc.on('error', () => {
        if (index < pythonCommands.length - 1) {
          checkCommand(pythonCommands[index + 1], index + 1);
        } else {
          resolve({ installed: false });
        }
      });
    };

    checkCommand(pythonCommands[0], 0);
  });
}

/**
 * Check if required Python packages are installed
 */
export async function checkPythonPackages(pythonCmd: string): Promise<string[]> {
  const requiredPackages = ['vosk', 'webrtcvad', 'resemblyzer', 'sklearn', 'torch', 'torchaudio', 'soundfile', 'numpy'];
  const missingPackages: string[] = [];

  for (const pkg of requiredPackages) {
    const isInstalled = await checkPackage(pythonCmd, pkg);
    if (!isInstalled) {
      missingPackages.push(pkg);
    }
  }

  return missingPackages;
}

/**
 * Check if a specific Python package is installed
 */
function checkPackage(pythonCmd: string, packageName: string): Promise<boolean> {
  return new Promise((resolve) => {
    // For packages with dots, try importing the top-level package
    // e.g., for 'pyannote.audio', import 'pyannote.audio'
    const proc = spawn(pythonCmd, ['-c', `import ${packageName}`]);

    proc.on('close', (code) => {
      resolve(code === 0);
    });

    proc.on('error', () => {
      resolve(false);
    });
  });
}

/**
 * Check if pip is available for the given Python command
 */
export async function checkPipInstalled(pythonCmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(pythonCmd, ['-m', 'pip', '--version']);

    proc.on('close', (code) => {
      resolve(code === 0);
    });

    proc.on('error', () => {
      resolve(false);
    });
  });
}

/**
 * Install Python packages using pip
 */
export async function installPythonPackages(
  pythonCmd: string,
  onProgress?: (message: string) => void
): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const requirementsPath = app.isPackaged
      ? path.join(process.resourcesPath, 'python-backend/requirements.txt')
      : path.join(__dirname, '../python-backend/requirements.txt');

    if (!fs.existsSync(requirementsPath)) {
      resolve({ success: false, error: 'requirements.txt not found' });
      return;
    }

    onProgress?.('Installing Python packages (this may take several minutes)...');

    // First, install webrtcvad-wheels to satisfy Resemblyzer's webrtcvad dependency
    onProgress?.('Installing webrtcvad-wheels...');
    const webrtcvadProc = spawn(pythonCmd, [
      '-m', 'pip', 'install',
      '--user',
      'webrtcvad-wheels>=2.0.14'
    ]);

    webrtcvadProc.on('close', (webrtcvadCode) => {
      onProgress?.('webrtcvad-wheels installation complete, installing remaining packages...');

      // Install all packages except Resemblyzer first (to get its dependencies)
      // We'll install Resemblyzer separately with --no-deps to avoid it trying to install webrtcvad
      const proc = spawn(pythonCmd, [
        '-m', 'pip', 'install',
        '--user',
        'vosk==0.3.45',
        'scikit-learn>=1.3.0',
        'torch>=2.0.0',
        'torchaudio>=2.0.0',
        'soundfile>=0.12.1',
        'numpy>=1.24.0',
        'librosa>=0.9.1'  // Resemblyzer's main dependency
      ]);

      let output = '';

      proc.stdout?.on('data', (data) => {
        const message = data.toString();
        output += message;
        onProgress?.(message.trim());
      });

      proc.stderr?.on('data', (data) => {
        const message = data.toString();
        output += message;
        // pip outputs progress to stderr, so we show it
        if (!message.toLowerCase().includes('error')) {
          onProgress?.(message.trim());
        }
      });

      proc.on('close', async (code) => {
        if (code === 0) {
          // Now install Resemblyzer with --no-deps to avoid it trying to install webrtcvad
          onProgress?.('Installing Resemblyzer (without reinstalling dependencies)...');
          const resemblyzerProc = spawn(pythonCmd, [
            '-m', 'pip', 'install',
            '--user',
            '--no-deps',
            'Resemblyzer>=0.1.1'
          ]);

          let resemblyzerOutput = '';

          resemblyzerProc.stdout?.on('data', (data) => {
            resemblyzerOutput += data.toString();
            onProgress?.(data.toString().trim());
          });

          resemblyzerProc.stderr?.on('data', (data) => {
            resemblyzerOutput += data.toString();
            if (!data.toString().toLowerCase().includes('error')) {
              onProgress?.(data.toString().trim());
            }
          });

          resemblyzerProc.on('close', async (resemblyzerCode) => {
            if (resemblyzerCode === 0) {
              onProgress?.('Python packages installed successfully!');
              resolve({ success: true });
            } else {
              onProgress?.('Resemblyzer installation had errors, verifying packages...');
              const stillMissing = await checkPythonPackages(pythonCmd);

              if (stillMissing.length === 0) {
                onProgress?.('All required packages are available despite errors!');
                resolve({ success: true });
              } else {
                resolve({ success: false, error: resemblyzerOutput });
              }
            }
          });

          resemblyzerProc.on('error', (err) => {
            resolve({ success: false, error: err.message });
          });
        } else {
          // Installation had errors, but check if critical packages are available
          onProgress?.('Installation had errors, verifying packages...');
          const stillMissing = await checkPythonPackages(pythonCmd);

          if (stillMissing.length === 0) {
            onProgress?.('All required packages are available despite build errors!');
            resolve({ success: true });
          } else {
            resolve({ success: false, error: output });
          }
        }
      });

      proc.on('error', (err) => {
        resolve({ success: false, error: err.message });
      });
    });

    webrtcvadProc.on('error', (err) => {
      onProgress?.('webrtcvad-wheels installation failed, trying to continue...');
      // Still try to install other packages even if webrtcvad-wheels fails
      const proc = spawn(pythonCmd, [
        '-m', 'pip', 'install',
        '--user',
        'vosk==0.3.45',
        'scikit-learn>=1.3.0',
        'torch>=2.0.0',
        'torchaudio>=2.0.0',
        'soundfile>=0.12.1',
        'numpy>=1.24.0',
        'librosa>=0.9.1'
      ]);

      let output = '';

      proc.stdout?.on('data', (data) => {
        const message = data.toString();
        output += message;
        onProgress?.(message.trim());
      });

      proc.stderr?.on('data', (data) => {
        const message = data.toString();
        output += message;
        if (!message.toLowerCase().includes('error')) {
          onProgress?.(message.trim());
        }
      });

      proc.on('close', async (code) => {
        if (code === 0) {
          // Install Resemblyzer with --no-deps
          onProgress?.('Installing Resemblyzer (without reinstalling dependencies)...');
          const resemblyzerProc = spawn(pythonCmd, [
            '-m', 'pip', 'install',
            '--user',
            '--no-deps',
            'Resemblyzer>=0.1.1'
          ]);

          let resemblyzerOutput = '';

          resemblyzerProc.stdout?.on('data', (data) => {
            resemblyzerOutput += data.toString();
            onProgress?.(data.toString().trim());
          });

          resemblyzerProc.stderr?.on('data', (data) => {
            resemblyzerOutput += data.toString();
            if (!data.toString().toLowerCase().includes('error')) {
              onProgress?.(data.toString().trim());
            }
          });

          resemblyzerProc.on('close', async (resemblyzerCode) => {
            if (resemblyzerCode === 0) {
              onProgress?.('Python packages installed successfully!');
              resolve({ success: true });
            } else {
              onProgress?.('Resemblyzer installation had errors, verifying packages...');
              const stillMissing = await checkPythonPackages(pythonCmd);

              if (stillMissing.length === 0) {
                onProgress?.('All required packages are available despite errors!');
                resolve({ success: true });
              } else {
                resolve({ success: false, error: resemblyzerOutput });
              }
            }
          });

          resemblyzerProc.on('error', (err) => {
            resolve({ success: false, error: err.message });
          });
        } else {
          onProgress?.('Installation had errors, verifying packages...');
          const stillMissing = await checkPythonPackages(pythonCmd);

          if (stillMissing.length === 0) {
            onProgress?.('All required packages are available despite build errors!');
            resolve({ success: true });
          } else {
            resolve({ success: false, error: output });
          }
        }
      });

      proc.on('error', (err) => {
        resolve({ success: false, error: err.message });
      });
    });
  });
}

/**
 * Download Vosk model if not present
 */
export async function downloadVoskModel(
  onProgress?: (message: string) => void
): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const modelsDir = app.isPackaged
      ? path.join(process.resourcesPath, '../models')
      : path.join(__dirname, '../models');
    const modelName = 'vosk-model-small-en-us-0.15';
    const modelPath = path.join(modelsDir, modelName);

    // Check if model already exists
    if (fs.existsSync(modelPath)) {
      onProgress?.('Vosk model already downloaded');
      resolve({ success: true });
      return;
    }

    // Create models directory if it doesn't exist
    if (!fs.existsSync(modelsDir)) {
      fs.mkdirSync(modelsDir, { recursive: true });
    }

    onProgress?.('Downloading Vosk model...');

    const modelUrl = `https://alphacephei.com/vosk/models/${modelName}.zip`;
    const zipPath = path.join(modelsDir, `${modelName}.zip`);

    // Try wget first, then curl
    const downloadCmd = spawn('bash', ['-c', `
      cd "${modelsDir}" && \\
      (wget "${modelUrl}" || curl -L -O "${modelUrl}") && \\
      unzip -q "${modelName}.zip" && \\
      rm "${modelName}.zip"
    `]);

    let output = '';

    downloadCmd.stdout?.on('data', (data) => {
      output += data.toString();
      onProgress?.(data.toString().trim());
    });

    downloadCmd.stderr?.on('data', (data) => {
      output += data.toString();
      onProgress?.(data.toString().trim());
    });

    downloadCmd.on('close', (code) => {
      if (code === 0 && fs.existsSync(modelPath)) {
        onProgress?.('Vosk model downloaded successfully!');
        resolve({ success: true });
      } else {
        resolve({ success: false, error: output });
      }
    });

    downloadCmd.on('error', (err) => {
      resolve({ success: false, error: err.message });
    });
  });
}

/**
 * Complete Python setup check and installation
 */
export async function setupPythonEnvironment(
  onProgress?: (message: string) => void
): Promise<PythonSetupResult> {
  try {
    // Step 1: Check Python installation
    onProgress?.('Checking Python installation...');
    const pythonCheck = await checkPythonInstallation();

    if (!pythonCheck.installed) {
      return {
        success: false,
        message: 'Python 3 is not installed. Please install Python 3.10 or higher.'
      };
    }

    onProgress?.(`Found Python ${pythonCheck.version}`);
    const pythonCmd = pythonCheck.path!;

    // Step 2: Check Python packages
    onProgress?.('Checking Python packages...');
    const missingPackages = await checkPythonPackages(pythonCmd);

    if (missingPackages.length > 0) {
      onProgress?.(`Missing packages: ${missingPackages.join(', ')}`);

      // Check if pip is available before attempting installation
      onProgress?.('Checking pip availability...');
      const hasPip = await checkPipInstalled(pythonCmd);

      if (!hasPip) {
        return {
          success: false,
          message: 'pip is not installed. Please install pip for your Python installation.',
          pythonPath: pythonCmd,
          missingPackages
        };
      }

      // Attempt to install missing packages
      const installResult = await installPythonPackages(pythonCmd, onProgress);

      if (!installResult.success) {
        return {
          success: false,
          message: `Failed to install Python packages: ${installResult.error}`,
          pythonPath: pythonCmd,
          missingPackages
        };
      }
    } else {
      onProgress?.('All Python packages are installed');
    }

    // Step 3: Download Vosk model if needed
    const modelResult = await downloadVoskModel(onProgress);

    if (!modelResult.success) {
      return {
        success: false,
        message: `Failed to download Vosk model: ${modelResult.error}`,
        pythonPath: pythonCmd
      };
    }

    return {
      success: true,
      message: 'Python environment is ready',
      pythonPath: pythonCmd
    };

  } catch (error) {
    return {
      success: false,
      message: `Setup error: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}
