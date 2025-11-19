// Wait for DOM to be ready
document.addEventListener('DOMContentLoaded', () => {
  const firstTimeNotice = document.getElementById('firstTimeNotice');
  const errorSection = document.getElementById('errorSection');
  const errorMessage = document.getElementById('errorMessage');
  const statusText = document.getElementById('statusText');
  const retryButton = document.getElementById('retryButton');
  const continueButton = document.getElementById('continueButton');

  const steps = {
    python: document.getElementById('step-python'),
    packages: document.getElementById('step-packages'),
    model: document.getElementById('step-model'),
    database: document.getElementById('step-database')
  };

  // Update step status
  function updateStep(stepId, status, message, progress) {
    const step = steps[stepId];
    if (!step) return;

    const statusIcon = step.querySelector('.status-icon');
    const stepMessage = step.querySelector('.step-message');
    const progressBar = step.querySelector('.progress-bar');
    const progressFill = step.querySelector('.progress-fill');

    // Update icon
    statusIcon.className = `status-icon ${status}`;
    switch (status) {
      case 'loading':
        statusIcon.textContent = '⟳';
        break;
      case 'completed':
        statusIcon.textContent = '✓';
        break;
      case 'error':
        statusIcon.textContent = '✗';
        break;
      default:
        statusIcon.textContent = '○';
    }

    // Update message
    if (message) {
      stepMessage.textContent = message;
    }

    // Update progress bar
    if (progress !== undefined && progress !== null) {
      progressBar.style.display = 'block';
      progressFill.style.width = `${progress}%`;
    } else if (status === 'completed') {
      if (progressBar) progressBar.style.display = 'none';
    }
  }

  // Map generic step names to specific steps
  function mapStepName(step) {
    const stepMap = {
      'python': 'python',
      'pip': 'python',
      'packages': 'packages',
      'package': 'packages',
      'model': 'model',
      'vosk': 'model',
      'database': 'database',
      'db': 'database',
      'settings': 'database'
    };
    return stepMap[step.toLowerCase()] || step.toLowerCase();
  }

  // Listen for first-time setup notification
  if (window.electronAPI) {
    window.electronAPI.onInitFirstRun?.(() => {
      firstTimeNotice.style.display = 'flex';
    });

    // Listen for progress updates
    window.electronAPI.onInitProgress?.((data) => {
      const { step, message, progress } = data;
      const mappedStep = mapStepName(step);

      statusText.textContent = message || 'Processing...';

      // Update the corresponding step
      updateStep(mappedStep, 'loading', message, progress);

      // If progress is 100%, mark as completed
      if (progress === 100) {
        setTimeout(() => {
          updateStep(mappedStep, 'completed', 'Completed');
        }, 300);
      }
    });

    // Listen for errors
    window.electronAPI.onInitError?.((error) => {
      errorSection.style.display = 'flex';
      errorMessage.textContent = error;
      statusText.textContent = 'Setup Error';
    });

    // Listen for completion
    window.electronAPI.onInitComplete?.(() => {
      statusText.textContent = 'Setup complete! Launching application...';
      Object.keys(steps).forEach(stepId => {
        updateStep(stepId, 'completed', 'Completed');
      });
    });
  }

  // Retry button handler
  if (retryButton) {
    retryButton.addEventListener('click', () => {
      if (window.electronAPI?.initRetry) {
        window.electronAPI.initRetry();
        errorSection.style.display = 'none';
        statusText.textContent = 'Retrying setup...';
      }
    });
  }

  // Continue button handler
  if (continueButton) {
    continueButton.addEventListener('click', () => {
      if (window.electronAPI?.initContinue) {
        window.electronAPI.initContinue();
      }
    });
  }

  // Initial state - mark Python step as loading
  updateStep('python', 'loading', 'Checking Python installation...');
});
