class SoundManager {
  constructor() {
    this.muted = false;
    this.sounds = {};
    this.crowdAudio = null;
    this.isInitialized = false;

    // Web Audio API components for crowd volume controls
    this.audioCtx = null;
    this.crowdSource = null;
    this.crowdGain = null;
    this.cheerTimeout = null;
    this.cheerFadeTimeout = null;
    this.fadeInterval = null; // For smooth simple fallback volume fades
    
    // Boundary cheering state (queried by CricketGame to suspend updates)
    this.isBoundaryCheering = false;

    // Master volume controls
    this.masterVolume = typeof window !== 'undefined' ? parseFloat(localStorage.getItem('cricket_master_volume') ?? '1.0') : 1.0;
  }

  init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Initialize the Audio objects safely.
    this.sounds = {
      click: new Audio('/click.mp3'),
      bat: new Audio('/bat.mp3'),
      ball: new Audio('/ball.mp3'),
      wicket: new Audio('/wicket.mp3'),
    };

    this.crowdAudio = new Audio('/crowd.mp3');
    this.crowdAudio.loop = true;
    this.crowdAudio.crossOrigin = 'anonymous';

    // Preload elements
    Object.values(this.sounds).forEach(audio => {
      audio.load();
    });
    this.crowdAudio.load();
  }

  // Set up Web Audio graph specifically for the crowd background noise
  setupCrowdWebAudio() {
    if (this.audioCtx) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      this.audioCtx = new AudioContextClass();
      this.crowdSource = this.audioCtx.createMediaElementSource(this.crowdAudio);
      this.crowdGain = this.audioCtx.createGain();

      // Set up volume: ambient level is 0.07 (no lowpass filter, normal clear sound!)
      this.crowdGain.gain.setValueAtTime(0.07, this.audioCtx.currentTime);

      // Connect nodes
      this.crowdSource.connect(this.crowdGain);
      this.crowdGain.connect(this.audioCtx.destination);

      // Reset crowd element volume to 1.0 since GainNode governs the amplitude
      this.crowdAudio.volume = 1.0;
    } catch (e) {
      console.warn('SoundManager: Failed to set up Web Audio graph for crowd noise, falling back to simple controls.', e);
      this.crowdAudio.volume = 0.07; // Fallback background volume
    }
  }

  play(name, volume = 1.0) {
    this.init();
    if (this.muted) return;
    const audio = this.sounds[name];
    if (audio) {
      try {
        const finalVolume = volume * this.masterVolume;
        if (audio.paused) {
          audio.volume = finalVolume;
          audio.play().catch(e => console.warn(`SoundManager: play failed for ${name}`, e));
        } else {
          // Clone node to allow overlapping playback
          const clone = audio.cloneNode(true);
          clone.volume = finalVolume;
          clone.play().catch(e => console.warn(`SoundManager: play clone failed for ${name}`, e));
        }
      } catch (e) {
        console.warn(`SoundManager: play exception for ${name}`, e);
      }
    }
  }

  playClick() {
    this.play('click');
  }

  playBat() {
    this.play('bat');
  }

  playBall(volume = 1.0) {
    this.play('ball', volume);
  }

  playWicket(volume = 1.0) {
    try {
      if (!this.audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }
      
      if (this.audioCtx) {
        const ctx = this.audioCtx;
        if (ctx.state === 'suspended') {
          ctx.resume();
        }
        
        // Two slightly detuned sawtooth oscillators to create a thick arcade buzz effect
        const osc1 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(120, ctx.currentTime);
        osc1.frequency.linearRampToValueAtTime(80, ctx.currentTime + 0.35);

        const osc2 = ctx.createOscillator();
        osc2.type = 'sawtooth';
        osc2.frequency.setValueAtTime(123, ctx.currentTime);
        osc2.frequency.linearRampToValueAtTime(83, ctx.currentTime + 0.35);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(volume * this.masterVolume * 0.35, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 0.40); // Decay over 0.40s

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start();
        osc2.start();
        osc1.stop(ctx.currentTime + 0.40);
        osc2.stop(ctx.currentTime + 0.40);
        return;
      }
    } catch (e) {
      console.warn('SoundManager: Buzz synthesis failed, falling back to mp3', e);
    }
    this.play('wicket', volume);
  }

  playCrowd() {
    this.init();
    if (this.muted || !this.crowdAudio) return;

    this.setupCrowdWebAudio();

    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      // Reset to ambient baseline if not currently cheering
      if (!this.isBoundaryCheering && this.audioCtx && this.crowdGain) {
        const now = this.audioCtx.currentTime;
        this.crowdGain.gain.setValueAtTime(0.07 * this.masterVolume, now);
      } else if (!this.isBoundaryCheering) {
        this.crowdAudio.volume = 0.07 * this.masterVolume;
      }

      // Pick a random start time if the audio is currently paused (starting/resuming)
      if (this.crowdAudio.paused) {
        if (this.crowdAudio.duration && !isNaN(this.crowdAudio.duration)) {
          this.crowdAudio.currentTime = Math.random() * this.crowdAudio.duration;
        } else {
          // If metadata is not loaded yet, queue it up
          const onMetadata = () => {
            if (this.crowdAudio.duration && !isNaN(this.crowdAudio.duration)) {
              this.crowdAudio.currentTime = Math.random() * this.crowdAudio.duration;
            }
            this.crowdAudio.removeEventListener('loadedmetadata', onMetadata);
          };
          this.crowdAudio.addEventListener('loadedmetadata', onMetadata);
        }
      }

      this.crowdAudio.play().catch(e => console.warn('SoundManager: playCrowd failed', e));
    } catch (e) {
      console.warn('SoundManager: playCrowd exception', e);
    }
  }

  setCrowdVolume(vol) {
    if (this.muted || this.isBoundaryCheering || !this.crowdAudio) return;
    
    // Safety boundaries
    const safeVol = Math.max(0.0, Math.min(1.0, vol * this.masterVolume));

    if (this.audioCtx && this.crowdGain) {
      try {
        const now = this.audioCtx.currentTime;
        this.crowdGain.gain.setValueAtTime(safeVol, now);
      } catch (e) {
        this.crowdAudio.volume = safeVol;
      }
    } else {
      this.crowdAudio.volume = safeVol;
    }
  }

  triggerCheer() {
    this.init();
    if (this.muted || !this.crowdAudio) return;

    this.setupCrowdWebAudio();
    this.isBoundaryCheering = true;

    // Clear any pending timeouts/intervals
    if (this.cheerTimeout) {
      clearTimeout(this.cheerTimeout);
      this.cheerTimeout = null;
    }
    if (this.cheerFadeTimeout) {
      clearTimeout(this.cheerFadeTimeout);
      this.cheerFadeTimeout = null;
    }
    if (this.fadeInterval) {
      clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }

    const peakVolume = 0.70;
    const ambientVolume = 0.12;

    if (this.audioCtx && this.crowdGain) {
      try {
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume();
        }
        const now = this.audioCtx.currentTime;

        // Cancel scheduled values to start transition smoothly
        this.crowdGain.gain.cancelScheduledValues(now);

        // Fade in: rise gain to peak volume over 0.2s (instant response for boundary hits)
        this.crowdGain.gain.linearRampToValueAtTime(peakVolume * this.masterVolume, now + 0.2);

        // Schedule fade out back to ambient background after 4.5 seconds sustain
        this.cheerTimeout = setTimeout(() => {
          try {
            const then = this.audioCtx.currentTime;
            this.crowdGain.gain.cancelScheduledValues(then);

            // Fade out: ramp back to ambient volume over 3.0s (smooth decay)
            this.crowdGain.gain.linearRampToValueAtTime(ambientVolume * this.masterVolume, then + 3.0);
            
            // Turn off the boundary cheering flag after the fade completes
            this.cheerFadeTimeout = setTimeout(() => {
              this.isBoundaryCheering = false;
            }, 3000);
          } catch (e) {
            console.warn('SoundManager: cheer fade out failed', e);
            this.isBoundaryCheering = false;
          }
          this.cheerTimeout = null;
        }, 4500);
      } catch (e) {
        console.warn('SoundManager: Web Audio cheer failed, falling back to volume', e);
        this.fallbackCheer(peakVolume * this.masterVolume, ambientVolume * this.masterVolume);
      }
    } else {
      // Fallback simple volume fade
      this.fallbackCheer(peakVolume * this.masterVolume, ambientVolume * this.masterVolume);
    }
  }

  fallbackCheer(peakVolume, ambientVolume) {
    if (!this.crowdAudio) return;
    try {
      this.crowdAudio.volume = peakVolume;
      this.cheerTimeout = setTimeout(() => {
        const outSteps = 30; // Steps for 3.0s fade-out (100ms intervals)
        let currentOutStep = 0;
        const volumeOutStep = (peakVolume - ambientVolume) / outSteps;

        this.fadeInterval = setInterval(() => {
          if (!this.crowdAudio) return;
          currentOutStep++;
          this.crowdAudio.volume = Math.max(ambientVolume, this.crowdAudio.volume - volumeOutStep);
          if (currentOutStep >= outSteps) {
            clearInterval(this.fadeInterval);
            this.fadeInterval = null;
            this.isBoundaryCheering = false;
          }
        }, 100);
        this.cheerTimeout = null;
      }, 4500);
    } catch (e) {
      console.warn('SoundManager: Fallback cheer failed', e);
      this.crowdAudio.volume = ambientVolume;
      this.isBoundaryCheering = false;
      this.cheerTimeout = null;
    }
  }

  stopCrowd() {
    this.isBoundaryCheering = false;
    if (this.cheerTimeout) {
      clearTimeout(this.cheerTimeout);
      this.cheerTimeout = null;
    }
    if (this.cheerFadeTimeout) {
      clearTimeout(this.cheerFadeTimeout);
      this.cheerFadeTimeout = null;
    }
    if (this.fadeInterval) {
      clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }
    if (this.crowdAudio) {
      try {
        this.crowdAudio.pause();
        this.crowdAudio.currentTime = 0;
      } catch (e) {
        console.warn('SoundManager: stopCrowd failed', e);
      }
    }
  }

  setMasterVolume(val) {
    this.masterVolume = Math.max(0.0, Math.min(1.0, val));
    if (typeof window !== 'undefined') {
      localStorage.setItem('cricket_master_volume', this.masterVolume.toString());
    }
    // Update crowd volume if playing
    if (!this.isBoundaryCheering) {
      this.setCrowdVolume(0.12);
    }
  }

  setMute(isMuted) {
    this.muted = isMuted;
    if (isMuted) {
      this.stopCrowd();
    }
  }
}

export const soundManager = new SoundManager();

// Automatically listen for clicks globally on interactive elements
if (typeof window !== 'undefined') {
  const handleGlobalClick = (e) => {
    const target = e.target;
    if (!target) return;

    // Check if we are currently on the phone controller screen (by checking if the ControllerScreen element is rendered)
    const isPhoneController = document.getElementById('controller-screen-root') !== null;
    if (isPhoneController) {
      return;
    }

    // Find closest interactive element
    const interactive = target.closest('button, a, [role="button"], input[type="button"], input[type="submit"], .menu-mode-card, .pairing-copy-btn');
    if (interactive) {
      soundManager.playClick();
    }
  };

  window.addEventListener('click', handleGlobalClick, { capture: true, passive: true });
}
