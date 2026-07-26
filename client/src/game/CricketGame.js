import * as THREE from 'three';
import { soundManager } from '../utils/soundEffects';
import { debugLog } from '../utils/logger';

// Pre-allocated Vector3 objects to prevent high-frequency garbage collection allocations
const VEC_DOWN = new THREE.Vector3(0, -1, 0);
const VEC_FORWARD = new THREE.Vector3(0, 0, -1);
const VEC_RIGHT = new THREE.Vector3(1, 0, 0);
const VEC_BAT_TIP = new THREE.Vector3(0, -0.95, 0);
const VEC_BAT_HANDLE = new THREE.Vector3(0, 0.16, 0);
const VEC_BAT_SWEETSPOT = new THREE.Vector3(0, -0.59, 0);

export class CricketGame {
  constructor(container, onGameEvent, gameMode = 'practice') {
    this.container = container;
    this.onGameEvent = onGameEvent;
    this.gameMode = gameMode;

    // Bat Feel & Contact Assistance Configuration
    this.batFeelConfig = {
      assistEnabled: false,
      assistRadius: 0.15, // 15 cm maximum search range
      maxAssistStrength: 0.0, // Disable nudge displacement
      assistThreshold: 1.0, // Require perfect score to prevent accidental assistance
      maxPhysicalAssistCap: 0.0, // Disable physical cap
      idealContactPoint: new THREE.Vector3(0, -0.59, 0), // Sweet spot coordinate
      contactWeights: {
        distance: 0.35,
        swing: 0.30,
        direction: 0.20,
        batFace: 0.15
      }
    };

    // Reaction Window Compensation Configuration
    this.reactionWindowCompensationConfig = {
      enabled: false,
      startDistance: 2.75, // meters before the frozen sweet spot Z
      endDistance: 0.0,
      maxCorrection: 0.15, // max ±15% correction
      minTargetTime: 0.30, // seconds
      maxTargetTime: 0.36  // seconds
    };

    // Visual Bat Pipeline Configuration & Execution Timers
    this.visualPipelineConfig = {
      targetBuffer: false,
      stanceTranslation: true,
      positionSmoothing: true,
      followThrough: true
    };

    this.handReachConfig = {
      enabled: true,
      sideReach: 0.18,
      forwardReach: 0.22,
      responseCurve: 1.25,
      workspaceWidth: 0.22,
      workspaceDepth: 0.26,
      workspaceCurve: 1.35,
      stretchStrength: 0.12
    };

    this.smoothedSideOffset = 0.0;
    this.smoothedForwardOffset = 0.0;

    if (typeof window !== 'undefined') {
      window.__handReachConfig = this.handReachConfig;
      window.__kinematicsTuner = {
        workspace: this.handReachConfig
      };
    }

    this.pipelineExecutionTimes = {
      rawQuaternion: 0,
      targetBuffer: 0,
      rotationSmoothing: 0,
      adaptiveRotationSmoothing: 0,
      visualPrediction: 0,
      stanceTranslation: 0,
      positionSmoothing: 0,
      followThrough: 0
    };

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    // Game state
    this.score = 0;
    this.balls = 0;
    this.runsLog = [];
    this.gameStatus = 'ready';
    this.controlMode = 'phone';
    
    // Physics parameters
    this.ball = null;
    this.ballVelocity = new THREE.Vector3();
    this.ballInFlight = false;
    this.ballState = 'none';
    this.ballHasBounced = false;
    this.postStrikeBounced = false;
    this.postStrikeBouncedThisFrame = false;
    this.collisionDetected = false;
    this.gravity = 11.0;
    this.currentBallGravity = this.gravity;
    this.groundFriction = 0.990;
    this.pitchBounceRestitution = 0.82;
    this.grassBounceRestitution = 0.48;
    this.swingSpeedMultiplier = 1.155;
    
    // Quaternion-based calibration anchor
    this.phoneQCalib = new THREE.Quaternion();
    this.calibrateQ = new THREE.Quaternion();
    // null = not yet calibrated; auto-calibrates on first sensor frame
    this.offsetAlpha = this.gameMode === 'calibration' ? 999 : null;

    // Base Batting Stance: Upright/Vertical (0,0,0) centering
    this.baseRotation = new THREE.Euler(0, 0, 0, 'YXZ'); // Must remain THREE.Euler — setFromEuler() and Euler.copy() require it

    // Target rotations from active controller
    this.rawTargetQ = new THREE.Quaternion(); // raw packet destination — updated on each sensor arrival
    this.targetQ = new THREE.Quaternion();    // intermediate buffer — chases rawTargetQ at 12 rad/s
    this.prevBatQ = new THREE.Quaternion();
    this.prevTargetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.swingSpeed = 0;
    
    // Mouse tracking coordinates
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseVelocityX = 0;
    this.mouseVelocityY = 0;
    this.lastRawX = 0;
    this.lastRawY = 0;
    this.mouseBatVelocity = new THREE.Vector3(0, 0, 0);
    this.jumbotronFreezeTimer = 0;
    this.frozenJumbotronDist = 0;
    this.frozenJumbotronSpeed = 0;
    this.confetti3DActive = false;
    this.confettiParticles = [];
    this.confettiMesh = null;
    this.ballMaxHeight = 0;

    // Realistic Arm Swing Arc Configuration
    this.armArcConfig = {
      enabled: true,
      armLength: 0.55,
      strength: 0.8,
      smoothing: 20.0,
      lateralScale: 1.0,
      verticalScale: 0.8,
      forwardScale: 1.1,
      maxReach: 0.30,
      showDebugVisuals: false // Set to true to draw the debug helpers
    };

    // Cached pre-allocated vectors for arm arc calculations
    this._armRest = new THREE.Vector3();
    this._armCurrent = new THREE.Vector3();
    this._armTranslation = new THREE.Vector3();
    this._localY = new THREE.Vector3(0, 1, 0);
    this._rotatedY = new THREE.Vector3();
    this._qSwing = new THREE.Quaternion();
    this._swingCenter = new THREE.Vector3();
    this.smoothedArmTranslation = new THREE.Vector3();

    // Math Object Pool
    this._tmpVec1 = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._tmpVec3 = new THREE.Vector3();
    this._tmpVec4 = new THREE.Vector3();
    this._tmpQuat1 = new THREE.Quaternion();
    this._tmpQuat2 = new THREE.Quaternion();
    this._tmpMat4 = new THREE.Matrix4();
    this._tmpEuler = new THREE.Euler();
    this._tmpBox = new THREE.Box3();
    this._tmpSphere = new THREE.Sphere();

    // Hawk-Eye tracking and pre-bowl preview properties
    this.deliveryPathPoints = [];
    this.hitPathPoints = [];
    this._trajectoryPoints = Array.from({ length: 500 }, () => new THREE.Vector3());
    this.preBounceLine = null;
    this.postBounceLines = [];
    this.hawkEyeMeshes = [];
    this.cameraLookOffsetX = 0;
    this.cameraLookTarget = new THREE.Vector3(0, 0.1, 4.0);
    this.showHitPath = true;
    this.showPreviewPath = true;
    this.jumbotronColor = '#f59e0b';

    // Batting assist properties
    this.battingAssistEnabled = false;
    this.battingAssistStrength = 0.0; // disabled
    this.currentAssistMultiplier = 1.0;
    this.assistSpeedThreshold = 80.0 / 3.6; // 80 km/h in m/s
    this.isFastDelivery = false;

    // Keyboard state
    this.keys = {};

    this.audioCtx = null;

    // Collision counters and debugging config
    this.missCounter = 0;
    this.hitCounter = 0;
    this.collisionDebugConfig = {
      enabled: false,
      freezeOnImpact: false
    };

    this.wicketType = null;
    this.lastDismissalType = null;
    this.catchingFielder = null;

    // ── Replica Mode (Duel RIGHT viewport) ─────────────────────────────────
    // When true this instance NEVER runs collision/physics/scoring.
    // It only renders the opponent's bat, driven by a 100ms interpolation buffer.
    this.isReplica = false;
    this.replicaBuffer   = [];   // [{ qx, qy, qz, qw, timestamp }, ...]
    this.replicaRenderDelay = 30; // ms – how far behind we render (20-40ms spec)
    this._replicaQ0 = new THREE.Quaternion();
    this._replicaQ1 = new THREE.Quaternion();

    // Pre-allocated math objects for Adaptive Motion Reconstruction (zero frame-rate allocations)
    this._predictionQuat = new THREE.Quaternion();
    this._deltaQuat = new THREE.Quaternion();
    this._axis = new THREE.Vector3();
    this._omega = new THREE.Vector3();
    this._predictedTargetQ = new THREE.Quaternion();

    this.lastRawQ = new THREE.Quaternion();
    this.lastPacketTimestamp = 0;
    this.lastPacketReceiveTime = 0;
    this.angularVelocity = new THREE.Vector3();
    this.smoothedAngularVelocity = new THREE.Vector3();
    
    // Telemetry and auto-tuning properties
    this.sensorFrequency = 0; // Hz
    this.packetFrequency = 0; // Hz
    this.packetJitter = 0; // ms
    this.avgPacketDelta = 0; // ms
    this.predictionHorizon = 0; // ms
    this.predictionConfidence = 1.0; // 0.0 to 1.0
    
    // Error tracking
    this.avgPredictionError = 0.0; // degrees
    this.maxPredictionError = 0.0; // degrees
    this.predictionCorrectionsCount = 0;
    this.predictionErrorSum = 0.0;
    this.predictionErrorCount = 0;

    // Rolling averages for auto-tuning
    this.rollingSensorHz = 0.0;
    this.rollingJitter = 0.0;
    this.rollingError = 0.0;
    this.timeConnected = 0.0;

    // Network FPS counter (updated by pushReplicaState)
    this.networkFrameCount = 0;
    this.networkFps = 0;
    this._lastNetworkFpsTime = 0;
    // ───────────────────────────────────────────────────────────────────────

    // Ball meteor trail properties
    this.trailHistory = [];
    this.trailMeshes = [];

    // Tutorial properties
    this.tutorialScene = 1;
    this.ballFrozen = false;
    this.ballVelocitySaved = new THREE.Vector3();

    this.init();
  }

  init() {
    this.scene = new THREE.Scene();
    const isPractice = this.gameMode === 'practice';
    const isCalibration = this.gameMode === 'calibration';
    const bgColor = isCalibration ? '#f1f5f9' : (isPractice ? '#e2e8f0' : '#93c5fd'); // Bright pops of cyan/sky blue
    if (isCalibration) {
      this.scene.background = new THREE.Color(bgColor);
    } else {
      // 7. Gradient sky (deep blue -> light blue -> warm sunset horizon glow)
      const skyCanvas = document.createElement('canvas');
      skyCanvas.width = 512;
      skyCanvas.height = 512;
      const sCtx = skyCanvas.getContext('2d');
      const skyGrad = sCtx.createLinearGradient(0, 0, 0, 512);
      skyGrad.addColorStop(0, '#0a192f');      // Deep night blue at top
      skyGrad.addColorStop(0.35, '#1e3a8a');   // Mid deep blue
      skyGrad.addColorStop(0.70, '#3b82f6');   // Sky blue
      skyGrad.addColorStop(0.92, '#93c5fd');   // Soft horizon blue
      skyGrad.addColorStop(1, '#fef08a');      // Warm yellowish sunset glow at horizon
      sCtx.fillStyle = skyGrad;
      sCtx.fillRect(0, 0, 512, 512);
      const skyTexture = new THREE.CanvasTexture(skyCanvas);
      this.scene.background = skyTexture;
    }
    
    this.scene.fog = new THREE.FogExp2(bgColor, isCalibration ? 0.015 : (isPractice ? 0.012 : 0.011)); // Saturated fog density for realistic stadium depth haze

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Cap DPR — prevents 2×/3× overdraw on HiDPI displays
    this.renderer.setSize(this.width, this.height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft is ~2× more expensive; PCF is visually indistinguishable at gameplay distance
    this.renderer.shadowMap.autoUpdate = false; // Only update shadows on-demand
    this.renderer.shadowMap.needsUpdate = true; // Initial shadow render
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMappingExposure = 0.8; // Calibrated Exposure to match player settings (0.8)
    this.container.appendChild(this.renderer.domElement);

    // Pre-allocate trajectory preview line meshes (zero allocations at runtime)
    const preBounceGeo = new THREE.BufferGeometry();
    const prePositions = new Float32Array(500 * 3); // Max 500 points
    preBounceGeo.setAttribute('position', new THREE.BufferAttribute(prePositions, 3));
    const preMat = new THREE.LineBasicMaterial({
      color: '#2563eb',
      transparent: true,
      opacity: 0.8,
      linewidth: 3
    });
    this.preBounceLine = new THREE.Line(preBounceGeo, preMat);
    this.preBounceLine.visible = false;
    this.scene.add(this.preBounceLine);

    this.postBounceLines = [];
    for (let s = 0; s < 8; s++) {
      const segGeo = new THREE.BufferGeometry();
      const segPositions = new Float32Array(150 * 3); // Max 150 points per segment
      segGeo.setAttribute('position', new THREE.BufferAttribute(segPositions, 3));
      const segMat = new THREE.LineBasicMaterial({
        color: '#2563eb',
        transparent: true,
        opacity: 0.8,
        linewidth: 3
      });
      const segLine = new THREE.Line(segGeo, segMat);
      segLine.visible = false;
      this.scene.add(segLine);
      this.postBounceLines.push(segLine);
    }

    this.camera = new THREE.PerspectiveCamera(70, this.width / this.height, 0.1, 150);
    if (isCalibration) {
      this.cameraBasePos = new THREE.Vector3(0, 1.15, 1.5);
      this.camera.position.copy(this.cameraBasePos);
      this.camera.lookAt(0, 1.15, 0);
    } else {
      this.cameraBasePos = new THREE.Vector3(0.10, 1.55, 12.2); // Matches photo angle: low camera, behind striker stumps looking down
      this.camera.position.copy(this.cameraBasePos);
      this.camera.lookAt(0, 0.45, 2.0);
    }

    // Lighting — Minecraft Shader Style (Golden hour warm sun / cool blue shadows)
    // 2. Better sun + lower ambient: Ambient 0.25, Hemisphere 0.35, Sun 2.0
    const ambientLight = new THREE.AmbientLight('#ffffff', isCalibration ? 0.85 : 0.25);
    this.scene.add(ambientLight);

    const skyColor = isCalibration ? '#ffffff' : (isPractice ? '#cbd5e1' : '#bae6fd'); // Saturated cyan sky blue
    const groundColor = isCalibration ? '#cbd5e1' : (isPractice ? '#334155' : '#22543d'); // Saturated turf green bounce
    const hemiLight = new THREE.HemisphereLight(skyColor, groundColor, isCalibration ? 0.45 : 0.35); // HemisphereLight at 0.35
    this.scene.add(hemiLight);
 
    const sunLight = new THREE.DirectionalLight('#fff5ea', 2.2); // Directional sun light at 2.2
    if (isCalibration) {
      sunLight.position.set(5, 10, 5);
    } else {
      sunLight.position.set(26, 14, 10); // angled side light for late-afternoon long shadows
    }
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;  // 1024 saves 4× shadow map VRAM vs 2048; indistinguishable at this view distance
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 100;
    const d = 25;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0003;
    this.scene.add(sunLight);

    // Environment & Pitch
    if (isCalibration) {
      this.createCalibrationScene();
    } else {
      this.createField();
      this.createWickets();
      this.createBallMaterial();
      this.createBallMachine();
      this.createBowler();
      this.createBat();
    }
    if (!isCalibration) {
      if (this.gameMode !== 'practice') {
        this.createStadium();
      }
      this.createFielders();
      this.createSkyElements();
      if (this.gameMode === 'practice') {
        this.createPracticeNets();
      }
    }

    // Setup input listeners
    this._initTrailMeshes(); // Pre-allocate survival mode trail pool (eliminates per-frame geometry allocation)
    this.setupInputs();

    // Audio Context lazy init
    const initAudio = () => {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      window.removeEventListener('click', initAudio);
      window.removeEventListener('touchstart', initAudio);
    };
    window.addEventListener('click', initAudio);
    window.addEventListener('touchstart', initAudio);

    this.boundOnResize = this.onResize.bind(this);
    window.addEventListener('resize', this.boundOnResize);

    this.clock = new THREE.Clock();
    this.isDestroyed = false;

    // EXPOSE GAME INSTANCE AND INSTRUMENT WRAPPERS
    window.__activeGame = this;

    // Expose bat pipeline testing controls
    window.__batPipeline = {
      enableStage: (name, enabled) => {
        if (name in this.visualPipelineConfig) {
          this.visualPipelineConfig[name] = enabled;
          console.log(`[BAT PIPELINE UPDATE] ${name} -> ${enabled}`);
          console.log("Current Configuration:", JSON.stringify(this.visualPipelineConfig, null, 2));
        }
      },
      reset: () => {
        this.visualPipelineConfig = {
          targetBuffer: false,
          stanceTranslation: true,
          positionSmoothing: true,
          followThrough: true
        };
        console.log("[BAT PIPELINE RESET] Restored default pipeline.");
      },
      getConfig: () => this.visualPipelineConfig,
      getTimings: () => this.pipelineExecutionTimes
    };

    this.animate();
  }

  get graphicsQuality() {
    return this._graphicsQuality || 'high';
  }

  set graphicsQuality(val) {
    this._graphicsQuality = val;
    const isHigh = val === 'high';
    
    // Toggle standard shadows
    if (this.renderer) {
      this.renderer.shadowMap.enabled = isHigh;
      this.renderer.shadowMap.needsUpdate = true;
    }
    
    // Toggle Fog (haze)
    if (this.scene) {
      if (isHigh) {
        const isPractice = this.gameMode === 'practice';
        const isCalibration = this.gameMode === 'calibration';
        const bgColor = isCalibration ? '#f1f5f9' : (isPractice ? '#e2e8f0' : '#93c5fd');
        this.scene.fog = new THREE.FogExp2(bgColor, isCalibration ? 0.015 : (isPractice ? 0.012 : 0.011));
      } else {
        this.scene.fog = null;
      }
      
      this.scene.traverse((child) => {
        // Toggle shadows on standard meshes
        if (child.isMesh) {
          if (isHigh) {
            const isTargetMesh = child.name === 'bat' || child.name === 'ball' || child.name === 'stump' || child.name === 'bail' || child.parent === this.bowlerGroup || (child.parent && child.parent.parent === this.batGroup);
            child.castShadow = isTargetMesh;
            child.receiveShadow = isTargetMesh || child === this.pitch || child.name === 'grass';
          } else {
            child.castShadow = false;
            child.receiveShadow = false;
          }
          if (child.material) {
            child.material.needsUpdate = true;
          }
        }
        
        // Hide/show fake contact shadows, bloom halos, and volumetric beams
        if (child.name === 'contactShadow' || child.name === 'floodlightHalo' || child.name === 'floodlightBeam') {
          child.visible = isHigh;
        }
      });
    }
  }

  get disableShadows() {
    return this.graphicsQuality === 'low';
  }

  set disableShadows(val) {
    this.graphicsQuality = val ? 'low' : 'high';
  }

  createContactShadowTexture() {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const texture = new THREE.Texture(canvas);
    texture.needsUpdate = true;
    return texture;
  }

  createContactShadow(width, height) {
    if (!this.contactShadowMat) {
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: this.createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending
      });
    }
    const shadowGeo = new THREE.PlaneGeometry(width, height);
    const mesh = new THREE.Mesh(shadowGeo, this.contactShadowMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.name = 'contactShadow';
    return mesh;
  }

  createField() {
    // 1. Programmatically generate a realistic lawn-striped turf grass texture
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 1024;
    grassCanvas.height = 1024;
    const gCtx = grassCanvas.getContext('2d');
    
    // Fill base green field
    gCtx.fillStyle = '#1e7531'; // Brighter forest green
    gCtx.fillRect(0, 0, 1024, 1024);
    
    // Draw alternating vertical lawn cuts (mower stripes)
    gCtx.fillStyle = '#2bb845'; // Vibrant turf green mower stripe
    const stripeWidth = 64;
    for (let i = 0; i < 1024; i += stripeWidth * 2) {
      gCtx.fillRect(i, 0, stripeWidth, 1024);
    }
    
    // Draw horizontal cross mower lines
    gCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    const horizontalWidth = 128;
    for (let j = 0; j < 1024; j += horizontalWidth) {
      gCtx.fillRect(0, j, 1024, 6);
    }

    // Add fine blade/speckle noise for organic realism
    for (let k = 0; k < 60000; k++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 1024;
      gCtx.fillStyle = Math.random() > 0.5 ? '#155224' : '#4ade80';
      gCtx.fillRect(x, y, 1, 2 + Math.random() * 3);
    }

    const grassTex = new THREE.CanvasTexture(grassCanvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(8, 8);

    const grassGeo = new THREE.CircleGeometry(60, 64);
    
    // 6. Vertex colors (give grass vertices slightly different greens)
    const positionCount = grassGeo.attributes.position.count;
    const vertexColors = [];
    const tempColor = new THREE.Color();
    for (let i = 0; i < positionCount; i++) {
      const r = 0.95 + Math.random() * 0.08;
      const g = 0.96 + Math.random() * 0.04;
      const b = 0.95 + Math.random() * 0.08;
      tempColor.setRGB(r, g, b);
      vertexColors.push(tempColor.r, tempColor.g, tempColor.b);
    }
    grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));

    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.95,
      metalness: 0.02,
      vertexColors: true
    });

    // 10. Better grass shader using world position variation
    grassMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `
        #include <common>
        varying vec3 vWorldPosition;
        `
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `
        #include <common>
        varying vec3 vWorldPosition;
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Apply world coordinate modulation to make the grass feel organic and alive
        float grassVariation = 0.95 + sin(vWorldPosition.x * 4.0) * 0.03 + cos(vWorldPosition.z * 4.0) * 0.02;
        diffuseColor.rgb *= grassVariation;
        `
      );
    };

    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, 4.0);
    grass.receiveShadow = true;
    grass.matrixAutoUpdate = false;
    grass.updateMatrix();
    if (this.gameMode !== 'practice') {
      this.scene.add(grass);
    }

    // 2. Programmatically generate a realistic straw-colored/beige clay pitch texture
    const pitchCanvas = document.createElement('canvas');
    pitchCanvas.width = 256;
    pitchCanvas.height = 1024;
    const pCtx = pitchCanvas.getContext('2d');

    // Base pitch clay color
    pCtx.fillStyle = '#e5cca0'; // Brighter warm sandy clay
    pCtx.fillRect(0, 0, 256, 1024);

    // Wear and dust patches at crease ends
    const grad1 = pCtx.createRadialGradient(128, 950, 10, 128, 950, 150);
    grad1.addColorStop(0, '#be9d65'); // Brighter warm worn clay
    grad1.addColorStop(1, '#e5cca0');
    pCtx.fillStyle = grad1;
    pCtx.fillRect(0, 800, 256, 224);

    const grad2 = pCtx.createRadialGradient(128, 70, 10, 128, 70, 150);
    grad2.addColorStop(0, '#be9d65');
    grad2.addColorStop(1, '#e5cca0');
    pCtx.fillStyle = grad2;
    pCtx.fillRect(0, 0, 256, 200);

    // Draw white popping creases and bowling creases
    pCtx.strokeStyle = '#ffffff';
    pCtx.lineWidth = 6;
    
    // Striker Popping Crease (approx 1.22m from wickets, mapped to canvas Y coords)
    // Release is at bottom (Y=950), striker is at top (Y=70)
    pCtx.beginPath();
    pCtx.moveTo(0, 890);
    pCtx.lineTo(256, 890);
    pCtx.stroke();

    // Bowler Popping Crease
    pCtx.beginPath();
    pCtx.moveTo(0, 134);
    pCtx.lineTo(256, 134);
    pCtx.stroke();

    // Side return creases
    pCtx.lineWidth = 4;
    pCtx.beginPath();
    pCtx.moveTo(48, 890);
    pCtx.lineTo(48, 950);
    pCtx.moveTo(208, 890);
    pCtx.lineTo(208, 950);
    pCtx.moveTo(48, 134);
    pCtx.lineTo(48, 70);
    pCtx.moveTo(208, 134);
    pCtx.lineTo(208, 70);
    pCtx.stroke();

    const pitchTex = new THREE.CanvasTexture(pitchCanvas);
    const pitchGeo = new THREE.PlaneGeometry(3.05, 22.56);
    const pitchMat = new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.82,
      metalness: 0.02
    });
    this.pitch = new THREE.Mesh(pitchGeo, pitchMat);
    this.pitch.rotation.x = -Math.PI / 2;
    this.pitch.position.set(0, 0.003, 0);
    this.pitch.receiveShadow = true;
    this.pitch.matrixAutoUpdate = false;
    this.pitch.updateMatrix();
    this.scene.add(this.pitch);

    // Target Bowling Region Visualization (sketch mapping)
    const bounds = {
      xMin: -0.3,
      xMax: 1.05,
      zMin: 1.5,
      zMax: 11.01
    };
    
    // 1. Horizontal Orange Plane
    const targetRegionGeo = new THREE.PlaneGeometry(bounds.xMax - bounds.xMin, bounds.zMax - bounds.zMin);
    const targetRegionMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b, // Amber/Orange
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.targetRegionPlane = new THREE.Mesh(targetRegionGeo, targetRegionMat);
    this.targetRegionPlane.rotation.x = -Math.PI / 2;
    this.targetRegionPlane.position.set((bounds.xMin + bounds.xMax) / 2, 0.006, (bounds.zMin + bounds.zMax) / 2);
    // this.scene.add(this.targetRegionPlane);

    // 2. Helper Boundary Lines (Black, Blue, and Red)
    // Left boundary: Black Line
    const leftLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(bounds.xMin, 0.007, bounds.zMin),
      new THREE.Vector3(bounds.xMin, 0.007, bounds.zMax)
    ]);
    const leftLineMat = new THREE.LineBasicMaterial({ color: 0x000000, linewidth: 3 });
    this.targetLeftLine = new THREE.Line(leftLineGeo, leftLineMat);
    // this.scene.add(this.targetLeftLine);

    // Right boundary: Blue Line
    const rightLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(bounds.xMax, 0.007, bounds.zMin),
      new THREE.Vector3(bounds.xMax, 0.007, bounds.zMax)
    ]);
    const rightLineMat = new THREE.LineBasicMaterial({ color: 0x2563eb, linewidth: 3 });
    this.targetRightLine = new THREE.Line(rightLineGeo, rightLineMat);
    // this.scene.add(this.targetRightLine);

    // Near boundary: Red Line
    const nearLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(bounds.xMin, 0.007, bounds.zMin),
      new THREE.Vector3(bounds.xMax, 0.007, bounds.zMin)
    ]);
    const redLineMat = new THREE.LineBasicMaterial({ color: 0xef4444, linewidth: 3 });
    this.targetNearLine = new THREE.Line(nearLineGeo, redLineMat);
    // this.scene.add(this.targetNearLine);

    // Far boundary: Red Line
    const farLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(bounds.xMin, 0.007, bounds.zMax),
      new THREE.Vector3(bounds.xMax, 0.007, bounds.zMax)
    ]);
    this.targetFarLine = new THREE.Line(farLineGeo, redLineMat);
    // this.scene.add(this.targetFarLine);

    // 3. Vertical Hitting Target Crease Plane (strike zone visual)
    const vBounds = {
      yMin: 0.35,
      yMax: 1.00,
      zPos: 8.84 // Crease line where batsman stands
    };
    const vHeight = vBounds.yMax - vBounds.yMin;
    const vWidth = bounds.xMax - bounds.xMin;
    
    // Vertical Plane Mesh (using transparent cyan/blue)
    const targetVertGeo = new THREE.PlaneGeometry(vWidth, vHeight);
    const targetVertMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4, // Cyan/Blue
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.targetVertPlane = new THREE.Mesh(targetVertGeo, targetVertMat);
    // Face along the pitch axis (Z axis)
    this.targetVertPlane.position.set((bounds.xMin + bounds.xMax) / 2, (vBounds.yMin + vBounds.yMax) / 2, vBounds.zPos);
    // this.scene.add(this.targetVertPlane);

    // Vertical Plane Boundaries (Cyan Outline)
    const vOutlinePoints = [
      new THREE.Vector3(bounds.xMin, vBounds.yMin, vBounds.zPos),
      new THREE.Vector3(bounds.xMax, vBounds.yMin, vBounds.zPos),
      new THREE.Vector3(bounds.xMax, vBounds.yMax, vBounds.zPos),
      new THREE.Vector3(bounds.xMin, vBounds.yMax, vBounds.zPos),
      new THREE.Vector3(bounds.xMin, vBounds.yMin, vBounds.zPos)
    ];
    const vOutlineGeo = new THREE.BufferGeometry().setFromPoints(vOutlinePoints);
    const vOutlineMat = new THREE.LineBasicMaterial({ color: 0x06b6d4, linewidth: 3 });
    this.targetVertOutline = new THREE.Line(vOutlineGeo, vOutlineMat);
    // this.scene.add(this.targetVertOutline);

    // Visual Pitch Marker for ball landing prediction
    const markerGeo = new THREE.RingGeometry(0.08, 0.12, 32);
    const markerMat = new THREE.MeshBasicMaterial({
      color: '#3b82f6',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7
    });
    this.pitchMarker = new THREE.Mesh(markerGeo, markerMat);
    this.pitchMarker.rotation.x = -Math.PI / 2;
    this.pitchMarker.position.set(0, 0.005, 0);
    this.pitchMarker.visible = false;
    this.scene.add(this.pitchMarker);
  }

  createWickets() {
    this.wickets = new THREE.Group();
    
    const stumpHeight = 0.71;
    const stumpRadius = 0.012;
    const stumpGeo = new THREE.CylinderGeometry(stumpRadius, stumpRadius, stumpHeight, 8);
    const woodenMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.6 });

    // 1. Striker's End Wickets (at Z = 11.01)
    this.stumps = [];
    const positionsX = [-0.1, 0, 0.1];
    
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, 11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      stump.matrixAutoUpdate = false;
      stump.updateMatrix();
      this.wickets.add(stump);
      this.stumps.push(stump);
    });
 
    const bailLength = 0.11;
    const bailRadius = 0.008;
    const bailGeo = new THREE.CylinderGeometry(bailRadius, bailRadius, bailLength, 8);
    
    this.bail1 = new THREE.Mesh(bailGeo, woodenMat);
    this.bail1.rotation.z = Math.PI / 2;
    this.bail1.position.set(-0.05, stumpHeight + bailRadius, 11.01);
    this.bail1.castShadow = true;
    this.bail1.matrixAutoUpdate = false;
    this.bail1.updateMatrix();
    this.wickets.add(this.bail1);
 
    this.bail2 = new THREE.Mesh(bailGeo, woodenMat);
    this.bail2.rotation.z = Math.PI / 2;
    this.bail2.position.set(0.05, stumpHeight + bailRadius, 11.01);
    this.bail2.castShadow = true;
    this.bail2.matrixAutoUpdate = false;
    this.bail2.updateMatrix();
    this.wickets.add(this.bail2);
 
    // 2. Bowler's End Wickets (at Z = -11.01)
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, -11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      stump.matrixAutoUpdate = false;
      stump.updateMatrix();
      this.wickets.add(stump);
    });
 
    const bowlerBail1 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail1.rotation.z = Math.PI / 2;
    bowlerBail1.position.set(-0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail1.castShadow = true;
    bowlerBail1.matrixAutoUpdate = false;
    bowlerBail1.updateMatrix();
    this.wickets.add(bowlerBail1);
 
    const bowlerBail2 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail2.rotation.z = Math.PI / 2;
    bowlerBail2.position.set(0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail2.castShadow = true;
    bowlerBail2.matrixAutoUpdate = false;
    bowlerBail2.updateMatrix();
    this.wickets.add(bowlerBail2);
 
    this.wickets.frustumCulled = false;
    this.scene.add(this.wickets);

    // 4. Fake contact shadows under wickets (striker and bowler ends)
    const strikerWicketShadow = this.createContactShadow(0.45, 0.25);
    strikerWicketShadow.position.set(0, 0.005, 11.01);
    this.scene.add(strikerWicketShadow);

    const bowlerWicketShadow = this.createContactShadow(0.45, 0.25);
    bowlerWicketShadow.position.set(0, 0.005, -11.01);
    this.scene.add(bowlerWicketShadow);

    this.bailsFlying = false;
    this.bail1Vel = new THREE.Vector3();
    this.bail2Vel = new THREE.Vector3();
  }

  createBallMachine() {
    this.ballMachine = new THREE.Group();

    // Materials
    const metalMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.5, metalness: 0.7 });
    const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 });

    // Tripod legs (Leg 1 front, Leg 2 back-left, Leg 3 back-right)
    const legGeo = new THREE.CylinderGeometry(0.015, 0.015, 2.0, 8);
    
    // Front Leg
    const leg1 = new THREE.Mesh(legGeo, metalMat);
    leg1.position.set(0, 0.95, -11.2);
    leg1.rotation.x = 0.15;
    leg1.castShadow = true;
    this.ballMachine.add(leg1);

    // Back Left Leg
    const leg2 = new THREE.Mesh(legGeo, metalMat);
    leg2.position.set(-0.35, 0.95, -11.6);
    leg2.rotation.z = -0.18;
    leg2.rotation.x = -0.1;
    leg2.castShadow = true;
    this.ballMachine.add(leg2);

    // Back Right Leg
    const leg3 = new THREE.Mesh(legGeo, metalMat);
    leg3.position.set(0.35, 0.95, -11.6);
    leg3.rotation.z = 0.18;
    leg3.rotation.x = -0.1;
    leg3.castShadow = true;
    this.ballMachine.add(leg3);

    // Machine Head / Case
    const headGeo = new THREE.BoxGeometry(0.35, 0.35, 0.35);
    const head = new THREE.Mesh(headGeo, redMat);
    head.position.set(0, 1.9, -11.4);
    head.castShadow = true;
    this.ballMachine.add(head);

    // Dual spinning wheels (left & right)
    const wheelGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.06, 16);
    
    const wheelLeft = new THREE.Mesh(wheelGeo, wheelMat);
    wheelLeft.rotation.z = Math.PI / 2;
    wheelLeft.position.set(-0.16, 1.95, -11.4);
    wheelLeft.castShadow = true;
    this.ballMachine.add(wheelLeft);

    const wheelRight = new THREE.Mesh(wheelGeo, wheelMat);
    wheelRight.rotation.z = Math.PI / 2;
    wheelRight.position.set(0.16, 1.95, -11.4);
    wheelRight.castShadow = true;
    this.ballMachine.add(wheelRight);

    // Launch Tube
    const tubeGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.35, 12);
    const tubeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.6 });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.rotation.x = Math.PI / 2.3; // Pointing slightly down the pitch
    tube.position.set(0, 1.9, -11.2);
    tube.castShadow = true;
    this.ballMachine.add(tube);

    // LED Status Indicator
    const ledGeo = new THREE.SphereGeometry(0.025, 8, 8);
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const led = new THREE.Mesh(ledGeo, this.ledMat);
    led.position.set(0, 2.1, -11.4);
    this.ballMachine.add(led);

    this.scene.add(this.ballMachine);
    if (this.gameMode === 'survival' || this.gameMode === 'duel' || this.gameMode === 'tutorial' || this.gameMode === 'chase') {
      this.ballMachine.visible = false;
    }
  }

  createBowler() {
    this.bowlerGroup = new THREE.Group();
    this.bowlerGroup.position.set(0, 0, -11.8);

    const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
    const trousersMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#ffdbac', roughness: 0.8 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.8 });
    const ballMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.35, metalness: 0.1 });

    const torsoGeo = new THREE.BoxGeometry(0.35, 0.6, 0.2);
    const headGeo = new THREE.BoxGeometry(0.25, 0.25, 0.25);
    const hairGeo = new THREE.BoxGeometry(0.26, 0.08, 0.26);
    const neckGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8);

    const legGeo = new THREE.BoxGeometry(0.12, 0.6, 0.12);
    legGeo.translate(0, -0.3, 0);

    const armGeo = new THREE.BoxGeometry(0.1, 0.5, 0.1);
    armGeo.translate(0, -0.25, 0);

    const torso = new THREE.Mesh(torsoGeo, whiteMat);
    torso.position.y = 0.9;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.bowlerGroup.add(torso);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.35;
    head.castShadow = true;
    this.bowlerGroup.add(head);

    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.y = 1.49;
    this.bowlerGroup.add(hair);

    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.y = 1.195;
    this.bowlerGroup.add(neck);

    this.bowlerLeftLeg = new THREE.Mesh(legGeo, trousersMat);
    this.bowlerLeftLeg.position.set(-0.1, 0.6, 0);
    this.bowlerLeftLeg.castShadow = true;
    this.bowlerGroup.add(this.bowlerLeftLeg);

    this.bowlerRightLeg = new THREE.Mesh(legGeo, trousersMat);
    this.bowlerRightLeg.position.set(0.1, 0.6, 0);
    this.bowlerRightLeg.castShadow = true;
    this.bowlerGroup.add(this.bowlerRightLeg);

    this.bowlerLeftArm = new THREE.Mesh(armGeo, skinMat);
    this.bowlerLeftArm.position.set(-0.23, 1.15, 0);
    this.bowlerLeftArm.castShadow = true;
    this.bowlerGroup.add(this.bowlerLeftArm);

    this.bowlerShoulderPivot = new THREE.Group();
    this.bowlerShoulderPivot.position.set(0.23, 1.15, 0);
    this.bowlerGroup.add(this.bowlerShoulderPivot);

    const bowlingArmMesh = new THREE.Mesh(armGeo, skinMat);
    bowlingArmMesh.castShadow = true;
    this.bowlerShoulderPivot.add(bowlingArmMesh);

    const fakeBallGeo = new THREE.SphereGeometry(0.048, 16, 16);
    this.fakeBall = new THREE.Mesh(fakeBallGeo, this.ballMaterial);
    this.fakeBall.position.set(0, -0.5, 0);
    this.bowlerShoulderPivot.add(this.fakeBall);

    this.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;

    this.scene.add(this.bowlerGroup);
    this.bowlerGroup.visible = (this.gameMode !== 'practice');

    // 4. Fake contact shadow under bowler
    const bowlerShadow = this.createContactShadow(0.6, 0.6);
    bowlerShadow.position.set(0, 0.005, 0);
    this.bowlerGroup.add(bowlerShadow);
  }

  createBat() {
    this.batGroup = new THREE.Group();
    // Position the bat group pivot (Y=1.12) to allow tip to touch the ground
    this.batGroup.position.set(0.0, 1.12, 8.84);
    // Make the bat 5% smaller
    this.batGroup.scale.set(0.95, 0.95, 0.95);

    // 1. Grip Texture for Handle (Vibrant black rubber grip texture)
    const gripCanvas = document.createElement('canvas');
    gripCanvas.width = 64;
    gripCanvas.height = 128;
    const gCtx = gripCanvas.getContext('2d');
    gCtx.fillStyle = '#1e1b18'; // Dark charcoal black
    gCtx.fillRect(0, 0, 64, 128);
    // Draw spiral rubber ridge pattern
    gCtx.strokeStyle = '#2d2d2a'; // Slightly lighter gray spiral lines
    gCtx.lineWidth = 4;
    gCtx.beginPath();
    for (let i = -64; i < 128; i += 16) {
      gCtx.moveTo(0, i);
      gCtx.lineTo(64, i + 24);
    }
    gCtx.stroke();
    
    const gripTex = new THREE.CanvasTexture(gripCanvas);
    gripTex.wrapS = THREE.RepeatWrapping;
    gripTex.wrapT = THREE.RepeatWrapping;
    gripTex.repeat.set(1, 4);

    const handleMat = new THREE.MeshStandardMaterial({
      map: gripTex,
      roughness: 0.75,
      metalness: 0.1
    });

    // 2. Wood Grain Texture for English Willow Blade (Warm Orangish Wood)
    const woodCanvas = document.createElement('canvas');
    woodCanvas.width = 128;
    woodCanvas.height = 512;
    const wCtx = woodCanvas.getContext('2d');
    wCtx.fillStyle = '#d97d24'; // Warm varnished orangish-wood base color
    wCtx.fillRect(0, 0, 128, 512);
    
    // Draw realistic vertical wood grains
    wCtx.strokeStyle = '#8f4f10'; // Darker warm wood grain
    wCtx.lineWidth = 1.0;
    for (let x = 8; x < 128; x += 12) {
      wCtx.beginPath();
      wCtx.moveTo(x + (Math.random() - 0.5) * 2, 0);
      wCtx.bezierCurveTo(
        x + (Math.random() - 0.5) * 4, 170,
        x + (Math.random() - 0.5) * 4, 340,
        x + (Math.random() - 0.5) * 2, 512
      );
      wCtx.stroke();
    }
    const woodTex = new THREE.CanvasTexture(woodCanvas);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.5,
      metalness: 0.02
    });

    // 3. Handle Mesh (Slightly shorter & thinner)
    const handleGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.26, 16);
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.position.y = -0.03;
    handle.castShadow = false;
    this.batGroup.add(handle);

    // 4. Handle Grip Top Cap (Aligned & thinner)
    const capGeo = new THREE.CylinderGeometry(0.016, 0.013, 0.02, 16);
    const cap = new THREE.Mesh(capGeo, handleMat);
    cap.position.y = 0.10;
    this.batGroup.add(cap);

    // 5. Black Rubber Collar at handle base (joint to blade top - thinner)
    const collarGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.04, 16);
    const collarMat = new THREE.MeshStandardMaterial({ color: '#090909', roughness: 0.9 });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.y = -0.18;
    collar.castShadow = false;
    this.batGroup.add(collar);

    // 6. Main Blade (Clean Cuboid) - Flat faces, straight connection at the top (Slightly longer & wider)
    const faceGeo = new THREE.BoxGeometry(0.125, 0.76, 0.048);
    const face = new THREE.Mesh(faceGeo, woodMat);
    face.position.set(0, -0.54, 0.0);
    face.castShadow = false;
    face.receiveShadow = false;
    this.batGroup.add(face);

    this.scene.add(this.batGroup);
    this.batGroup.frustumCulled = false;
    this.bat = face;
 
    // 7. Dynamic 2D Fake Shadow Plane (soft radial gradient stretched to oval with feathered edges)
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128; // Square canvas to map linear/radial stretching
    const shCtx = shadowCanvas.getContext('2d');
     
    // Draw perfect circular radial gradient from center (64, 64)
    const grad = shCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(11, 27, 17, 0.7)'); // Dark center core
    grad.addColorStop(0.4, 'rgba(11, 27, 17, 0.35)');
    grad.addColorStop(0.8, 'rgba(11, 27, 17, 0.1)');
    grad.addColorStop(1, 'rgba(11, 27, 17, 0.0)'); // Fully transparent edges
    shCtx.fillStyle = grad;
    shCtx.fillRect(0, 0, 128, 128);
 
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    shadowTex.needsUpdate = true;
    const shadowGeo = new THREE.PlaneGeometry(0.22, 0.95); // Elongated geometry stretches the circle into a beautiful oval shadow
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.3, // Subtle base opacity
      depthWrite: false
    });
    this.batShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.batShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.batShadow);

    // Diagnostic visual helpers
    const pivotGeo = new THREE.SphereGeometry(0.04, 16, 16);
    const pivotMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, depthTest: false, transparent: true, opacity: 0.9 });
    this.pivotVisual = new THREE.Mesh(pivotGeo, pivotMat);
    this.pivotVisual.renderOrder = 9999;
    this.pivotVisual.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.pivotVisual);

    const sweetGeo = new THREE.SphereGeometry(0.04, 16, 16);
    const sweetMat = new THREE.MeshBasicMaterial({ color: 0xff3300, depthTest: false, transparent: true, opacity: 0.9 });
    this.sweetSpotVisual = new THREE.Mesh(sweetGeo, sweetMat);
    this.sweetSpotVisual.renderOrder = 9999;
    this.sweetSpotVisual.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.sweetSpotVisual);

    // Extra visual debug helpers for the arm swing arc
    const debugSphereGeo = new THREE.SphereGeometry(0.04, 16, 16);
    
    // Cyan sphere = virtual shoulder / swing center
    const shoulderMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, depthTest: false, transparent: true, opacity: 0.9 });
    this.debugShoulderVisual = new THREE.Mesh(debugSphereGeo, shoulderMat);
    this.debugShoulderVisual.renderOrder = 9999;
    this.debugShoulderVisual.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.debugShoulderVisual);

    // Yellow sphere = hand anchor (base stance)
    const anchorMat = new THREE.MeshBasicMaterial({ color: 0xffff00, depthTest: false, transparent: true, opacity: 0.9 });
    this.debugAnchorVisual = new THREE.Mesh(debugSphereGeo, anchorMat);
    this.debugAnchorVisual.renderOrder = 9999;
    this.debugAnchorVisual.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.debugAnchorVisual);

    // Orange sphere = final hand position
    const handMat = new THREE.MeshBasicMaterial({ color: 0xff9900, depthTest: false, transparent: true, opacity: 0.9 });
    this.debugHandVisual = new THREE.Mesh(debugSphereGeo, handMat);
    this.debugHandVisual.renderOrder = 9999;
    this.debugHandVisual.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.debugHandVisual);

    // White line = arm linking shoulder to final hand
    const armLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const armLineMat = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2, depthTest: false });
    this.debugArmLine = new THREE.Line(armLineGeo, armLineMat);
    this.debugArmLine.renderOrder = 9999;
    this.debugArmLine.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.debugArmLine);

    // Dynamic Trail Line
    this.sweetSpotHistory = [];
    this.maxTrailPoints = 120;
    
    const trailPositions = new Float32Array(this.maxTrailPoints * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xffcc00,
      linewidth: 3,
      transparent: true,
      opacity: 0.8,
      depthTest: false
    });
    this.sweetSpotTrailLine = new THREE.Line(trailGeo, trailMat);
    this.sweetSpotTrailLine.renderOrder = 9998;
    this.sweetSpotTrailLine.visible = this.armArcConfig.showDebugVisuals;
    this.scene.add(this.sweetSpotTrailLine);

    // ── Bat Collision Skeleton Wireframe ──
    const batColGeo = new THREE.BoxGeometry(0.185, 0.85, 0.07); // matches updated OBB dimensions
    const batColEdges = new THREE.EdgesGeometry(batColGeo);
    const batColMat = new THREE.LineBasicMaterial({ color: 0x00ff00, linewidth: 2, depthTest: false });
    this.batCollisionSkeleton = new THREE.LineSegments(batColEdges, batColMat);
    this.batCollisionSkeleton.position.set(0, -0.525, 0); // matches updated OBB center
    this.batCollisionSkeleton.renderOrder = 9999;
    this.batCollisionSkeleton.visible = this.armArcConfig.showDebugVisuals;
    this.batGroup.add(this.batCollisionSkeleton);

    // ── Ball Swept Path Debug Line ──
    const sweptPathGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const sweptPathMat = new THREE.LineBasicMaterial({ color: 0xffeb3b, linewidth: 2, depthTest: false });
    this.ballSweptPathLine = new THREE.Line(sweptPathGeo, sweptPathMat);
    this.ballSweptPathLine.renderOrder = 9999;
    this.ballSweptPathLine.visible = false;
    this.scene.add(this.ballSweptPathLine);

    // ── Contact Debug Vectors (Normal, Incoming, Outgoing) ──
    this.contactPointMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x10b981, depthTest: false }) // green
    );
    this.contactPointMesh.renderOrder = 9999;
    this.contactPointMesh.visible = false;
    this.scene.add(this.contactPointMesh);

    // Arrow helpers for normal, incoming, outgoing velocities
    this.normalArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.5, 0x3b82f6, 0.1, 0.05); // blue
    this.incomingArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.5, 0xffeb3b, 0.1, 0.05); // yellow
    this.outgoingArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.5, 0xa855f7, 0.1, 0.05); // purple
    
    this.normalArrow.visible = false;
    this.incomingArrow.visible = false;
    this.outgoingArrow.visible = false;
    
    this.scene.add(this.normalArrow);
    this.scene.add(this.incomingArrow);
    this.scene.add(this.outgoingArrow);
  }

  createCalibrationScene() {
    // Holographic Testing Environment (neon grid stage) - Light Mode
    const size = 20;
    const divisions = 20;
    const gridHelper = new THREE.GridHelper(size, divisions, '#4f46e5', '#cbd5e1');
    gridHelper.position.y = 0.01;
    this.scene.add(gridHelper);

    // Subtle stage platform - Light Mode grey
    const stageGeo = new THREE.CylinderGeometry(1.5, 1.5, 0.1, 32);
    const stageMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.8,
      metalness: 0.2
    });
    const stage = new THREE.Mesh(stageGeo, stageMat);
    stage.position.set(0, 0.05, 0);
    this.scene.add(stage);

    // Glowing circle on stage
    const ringGeo = new THREE.RingGeometry(1.2, 1.3, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.11, 0);
    this.scene.add(ring);

    // Stance: vertically upside-down, screen facing player (+Z facing)
    const baseQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI));
    
    // Renders Reference phone (Holographic target phone)
    // We set isIdealPhone = true and full opacity = 1.0
    this.referencePhone = this.createPhoneMesh('#f59e0b', 1.0, false, true);
    this.referencePhone.position.set(-0.45, 1.15, 0);
    this.referencePhone.quaternion.copy(baseQ);
    this.scene.add(this.referencePhone);

    // Renders Player phone (Solid controlled phone)
    this.playerPhone = this.createPhoneMesh('#22c55e', 1.0, false, false);
    this.playerPhone.position.set(0.45, 1.15, 0);
    this.playerPhone.quaternion.copy(baseQ);
    this.scene.add(this.playerPhone);
  }
  
  createPhoneMesh(color, opacity = 1.0, isWireframe = false, isIdealPhone = false) {
    const phoneGroup = new THREE.Group();
    
    // Phone body: width = 0.28, height = 0.55, depth = 0.04
    const bodyGeo = new THREE.BoxGeometry(0.28, 0.55, 0.04);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isWireframe ? '#94a3b8' : '#cbd5e1', // Greyish silver for solid phone body
      roughness: 0.5,
      metalness: 0.8,
      transparent: opacity < 1.0,
      opacity: opacity,
      wireframe: isWireframe
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    phoneGroup.add(body);
    
    // Screen dimensions: width = 0.24, height = 0.41 (reduced height for classic top/bottom bezels)
    const screenWidth = 0.24;
    const screenHeight = 0.41;
    
    if (!isWireframe) {
      // 1. Black front glass / bezel plate
      const glassGeo = new THREE.PlaneGeometry(0.28, 0.55);
      const glassMat = new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: opacity < 1.0,
        opacity: opacity
      });
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.set(0, 0, 0.0201); // slightly in front of the body
      phoneGroup.add(glass);

      // 2. Active Screen area
      const screenGeo = new THREE.PlaneGeometry(screenWidth, screenHeight);
      let screenMat;
      if (isIdealPhone) {
        const texture = new THREE.TextureLoader().load('/controller_screen.png');
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.flipY = false; // Flip texture vertically to make it right-side up
        screenMat = new THREE.MeshBasicMaterial({
          map: texture,
          transparent: false,
          opacity: 1.0
        });
      } else {
        screenMat = new THREE.MeshBasicMaterial({
          color: color,
          transparent: opacity < 1.0,
          opacity: opacity
        });
      }
      const screen = new THREE.Mesh(screenGeo, screenMat);
      screen.position.set(0, 0, 0.0205); // in front of glass
      phoneGroup.add(screen);

      // 3. Physical Home Button at the bottom bezel (Y = -0.24)
      const buttonRingGeo = new THREE.RingGeometry(0.012, 0.016, 32);
      const buttonRingMat = new THREE.MeshBasicMaterial({
        color: '#cbd5e1', // Silver ring matching the body
        transparent: opacity < 1.0,
        opacity: opacity
      });
      const buttonRing = new THREE.Mesh(buttonRingGeo, buttonRingMat);
      buttonRing.position.set(0, -0.24, 0.021);
      phoneGroup.add(buttonRing);
      
      // 4. Back camera bump on the back (-Z)
      const camGeo = new THREE.BoxGeometry(0.08, 0.08, 0.01);
      const camMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        transparent: opacity < 1.0,
        opacity: opacity
      });
      const cam = new THREE.Mesh(camGeo, camMat);
      cam.position.set(0.06, 0.20, -0.021);
      phoneGroup.add(cam);
    } else {
      // If wireframe/holographic
      const screenGeo = new THREE.PlaneGeometry(screenWidth, screenHeight);
      const screenMat = new THREE.MeshBasicMaterial({
        color: color,
        wireframe: true,
        transparent: true,
        opacity: 0.4
      });
      const screen = new THREE.Mesh(screenGeo, screenMat);
      screen.position.set(0, 0, 0.0205);
      phoneGroup.add(screen);

      // Wireframe Home Button ring at the bottom
      const ringGeo = new THREE.RingGeometry(0.012, 0.016, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: color,
        wireframe: true,
        transparent: true,
        opacity: 0.6
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, -0.24, 0.021);
      phoneGroup.add(ring);
    }
    phoneGroup.scale.set(1.4, 1.4, 1.4);
    return phoneGroup;
  }

  createStadium() {
    // Helper to programmatically generate detailed crowd rows with empty seat slots (prevents "wall of dots" look)
    const createTierTexture = (seatColors, harsherShadow = false) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1024; // Compact texture size for high fidelity memory performance
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
 
      // Concrete stands background (gradient to look 3D and deep)
      const standGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      standGrad.addColorStop(0, '#1e293b'); // dark top
      standGrad.addColorStop(0.35, '#334155'); // steel
      standGrad.addColorStop(0.75, '#64748b'); // concrete gray
      standGrad.addColorStop(1, '#94a3b8'); // base
      ctx.fillStyle = standGrad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
 
      // Draw rows of crowd seats with concrete dividers
      const rows = 10;
      const cols = 64; // Proportional column count to prevent horizontal stretching
      const seatWidth = canvas.width / cols;
      
      // 4 bays per texture tile (results in 32 staircases around the stadium with 8x repeat)
      const numBays = 4;
      const bayWidth = canvas.width / numBays;
      
      // Determine unified clean color scheme for shirt colors per tier (prevents confetti noise)
      let shirtColors;
      if (seatColors[0] === '#cbd5e1') { // Lower grey/white tier
        shirtColors = ['#94a3b8', '#475569', '#cbd5e1', '#ffffff', '#64748b'];
      } else { // Upper tier (blue/yellow elements)
        shirtColors = ['#1d4ed8', '#3b82f6', '#eab308', '#ffffff', '#2563eb', '#f59e0b'];
      }
      
      for (let r = 0; r < rows; r++) {
        const y = 25 + r * 22;
        
        // Horizontal concrete stand shelf
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, y, canvas.width, 4);
 
        for (let c = 0; c < cols; c++) {
          const x = c * seatWidth;
          
          // Check if this falls inside a vertical concrete staircase walkway
          const xInBay = x % bayWidth;
          if (xInBay < 14) {
            // Draw concrete staircase step indicators
            ctx.fillStyle = '#334155';
            ctx.fillRect(x, y - 6, seatWidth, 6);
            ctx.fillStyle = '#475569';
            ctx.fillRect(x + 1, y - 3, seatWidth - 2, 2); // Stair tread lines
            continue;
          }
          
          // Draw empty seat structure first (backrest and brackets)
          ctx.fillStyle = seatColors[Math.floor(Math.random() * seatColors.length)];
          ctx.fillRect(x + 1, y - 5, seatWidth - 2, 5); // seat back
          ctx.fillStyle = '#111827';
          ctx.fillRect(x + 2, y, seatWidth - 4, 2); // support frame
 
          // Place spectator based on capacity (lowered to 0.35 for much cleaner, less crowded look)
          if (Math.random() < 0.35) {
            const spectatorX = x + seatWidth / 2 + (Math.random() - 0.5) * 2;
            
            // Spectator Body (Shirt)
            ctx.fillStyle = shirtColors[Math.floor(Math.random() * shirtColors.length)];
            ctx.fillRect(spectatorX - 4, y - 7, 8, 7);
            
            // Head
            ctx.fillStyle = Math.random() > 0.5 ? '#fbcfe8' : '#fed7aa'; // Skin tones
            ctx.beginPath();
            ctx.arc(spectatorX, y - 10, 2.5, 0, Math.PI * 2);
            ctx.fill();
            
            // Hair or Cap
            ctx.fillStyle = Math.random() > 0.4 ? '#1e293b' : '#b45309';
            ctx.beginPath();
            ctx.arc(spectatorX, y - 11, 2.2, Math.PI, 0); // top half
            ctx.fill();
          }
        }
      }
 
      // Prebake soft drop shadow at the top (cast by the ad rings/canopy above)
      const topShadow = ctx.createLinearGradient(0, 0, 0, 60);
      if (harsherShadow) {
        topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.94)'); // Harsher shadow on the tier below!
        topShadow.addColorStop(0.3, 'rgba(0, 0, 0, 0.75)');
        topShadow.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      } else {
        topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
        topShadow.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      }
      ctx.fillStyle = topShadow;
      ctx.fillRect(0, 0, canvas.width, 60);
 
      // Prebake soft ambient occlusion shadow at the bottom of each tier
      const bottomShadow = ctx.createLinearGradient(0, canvas.height - 35, 0, canvas.height);
      bottomShadow.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
      bottomShadow.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
      ctx.fillStyle = bottomShadow;
      ctx.fillRect(0, canvas.height - 35, canvas.width, 35);
 
      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = THREE.RepeatWrapping;
      texture.repeat.set(8, 1); // Repeat 8 times around the stadium for perfect aspect ratio without stretch
      return texture;
    };
 
    // Instantiate unique textures for each stand tier
    const t1Texture = createTierTexture(['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#cbd5e1'], true); // Colorful jerseys for the lower tier crowd
    const t2Texture = createTierTexture(['#2563eb', '#1d4ed8', '#eab308', '#f59e0b', '#4f46e5'], false); // Blue & Yellow upper tier
 
    const t1Mat = new THREE.MeshStandardMaterial({ map: t1Texture, side: THREE.DoubleSide, roughness: 0.8, metalness: 0.1 });
    const t2Mat = new THREE.MeshStandardMaterial({ map: t2Texture, side: THREE.DoubleSide, roughness: 0.8, metalness: 0.1, color: '#cccccc' }); // Brightened slightly to let crowd colors pop, while retaining depth shade
 
    // 1.3 Stadium Boundary Advertising Boards (at boundary distance of 34.9m)
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 64;
    const bCtx = boardCanvas.getContext('2d');
    
    // Draw repeating colorful neon sponsor LED ribbon blocks (Vibrant blue, green, and yellow text)
    const adColors = ['#1e1b4b', '#0f172a', '#111827']; // Dark neon backgrounds
    const textColors = ['#22c55e', '#3b82f6', '#eab308']; // Neon green, blue, yellow
    const boardSlogans = ['SWING SPORTS', 'PLAY NOW', '★ 6 RUNS! ★'];
    const blockWidth = 512 / 3;
    for (let j = 0; j < 3; j++) {
      bCtx.fillStyle = adColors[j];
      bCtx.fillRect(j * blockWidth, 0, blockWidth, 64);
      
      // Neon glowing border
      bCtx.strokeStyle = textColors[j];
      bCtx.lineWidth = 2;
      bCtx.strokeRect(j * blockWidth + 2, 2, blockWidth - 4, 60);
      
      bCtx.fillStyle = textColors[j];
      bCtx.font = 'bold 20px monospace';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.fillText(boardSlogans[j], j * blockWidth + blockWidth / 2, 32);
    }
 
    // Prebake a soft drop shadow at the bottom of the ad board to anchor it onto the stands below
    const boardShadow = bCtx.createLinearGradient(0, 52, 0, 64);
    boardShadow.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
    boardShadow.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    bCtx.fillStyle = boardShadow;
    bCtx.fillRect(0, 52, 512, 12);
    
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.wrapS = THREE.RepeatWrapping;
    boardTex.repeat.set(16, 1); // Repeat around the circumference
    this.boardTex = boardTex; // Expose on class for scrolling animation
    
    const boardGeo = new THREE.CylinderGeometry(34.9, 34.9, 0.4, 64, 1, true);
    const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, side: THREE.DoubleSide, roughness: 0.7 });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.position.set(0, 0.2, 4.0);
    boardMesh.matrixAutoUpdate = false;
    boardMesh.updateMatrix();
    this.scene.add(boardMesh);
 
    // Two-Tiered Spectator Stands (extremely lightweight, shared geometry/material)
    const standsGroup = new THREE.Group();
 
    // Tier 1 (Lower - Y: 0 to 6)
    const t1Geo = new THREE.CylinderGeometry(39.0, 35.0, 6.0, 64, 1, true);
    const t1 = new THREE.Mesh(t1Geo, t1Mat);
    t1.position.set(0, 3.0, 0); 
    t1.matrixAutoUpdate = false;
    t1.updateMatrix();
    standsGroup.add(t1);
 
    // Intermediate Ad Ring 1 (between Tier 1 and Tier 2)
    const r1Geo = new THREE.CylinderGeometry(39.02, 39.02, 0.6, 64, 1, true);
    const r1 = new THREE.Mesh(r1Geo, boardMat);
    r1.position.set(0, 6.2, 0);
    r1.matrixAutoUpdate = false;
    r1.updateMatrix();
    standsGroup.add(r1);
 
    // Tier 2 (Upper - Y: 6.5 to 12.5)
    const t2Geo = new THREE.CylinderGeometry(46.0, 41.0, 6.0, 64, 1, true);
    const t2 = new THREE.Mesh(t2Geo, t2Mat);
    t2.position.set(0, 9.5, 0); 
    t2.matrixAutoUpdate = false;
    t2.updateMatrix();
    standsGroup.add(t2);
 
    standsGroup.position.set(0, 0, 4.0);
    standsGroup.matrixAutoUpdate = false;
    standsGroup.updateMatrix();
    this.scene.add(standsGroup);
 
    // 1.2 Flat Circular Concrete Canopy Ring over the stands (Y = 12.5, extended width)
    const canopyGeo = new THREE.RingGeometry(42.5, 48.0, 64);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0', // Modern clean concrete/white canopy
      side: THREE.DoubleSide,
      roughness: 0.6
    });
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.rotation.x = Math.PI / 2;
    canopy.position.set(0, 12.5, 4.0);
    canopy.matrixAutoUpdate = false;
    canopy.updateMatrix();
    this.scene.add(canopy);
 
    // Outer structural roof trim beam (aligned to outer edge of wider canopy)
    const roofGeo = new THREE.TorusGeometry(46.3, 0.3, 8, 64);
    const roofMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.5 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, 12.55, 4.0);
    roof.matrixAutoUpdate = false;
    roof.updateMatrix();
    this.scene.add(roof);
 
    // Hanging sponsor/fan banners from the roof torus (adds vibrant professional tournament vibe)
    const slogans = ['★ GO SIX! ★', '★ BOUNDARY! ★', '★ POWERPLAY ★', '★ CRICKET SIM ★', '★ CHASE MODE ★', '★ SURVIVAL ★'];
    for (let i = 0; i < slogans.length; i++) {
      const bAngle = (i / slogans.length) * Math.PI * 2;
      const br = 45.8;
      const bx = br * Math.sin(bAngle);
      const bz = 4.0 + br * Math.cos(bAngle);
 
      const bannerGeo = new THREE.PlaneGeometry(6, 2.5);
      const bCanvas = document.createElement('canvas');
      bCanvas.width = 256;
      bCanvas.height = 128;
      const bCtx = bCanvas.getContext('2d');
 
      // Wacky colorful gradients
      const bGrad = bCtx.createLinearGradient(0, 0, 256, 128);
      if (i % 3 === 0) {
        bGrad.addColorStop(0, '#f59e0b');
        bGrad.addColorStop(1, '#ef4444');
      } else if (i % 3 === 1) {
        bGrad.addColorStop(0, '#3b82f6');
        bGrad.addColorStop(1, '#8b5cf6');
      } else {
        bGrad.addColorStop(0, '#10b981');
        bGrad.addColorStop(1, '#06b6d4');
      }
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(0, 0, 256, 128);
 
      // Fancy neon border
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(4, 4, 248, 120);
 
      // Text
      bCtx.fillStyle = '#ffffff';
      bCtx.font = 'bold 26px sans-serif';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.shadowColor = 'rgba(0,0,0,0.5)';
      bCtx.shadowBlur = 4;
      bCtx.fillText(slogans[i], 128, 64);
 
      const bTex = new THREE.CanvasTexture(bCanvas);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        side: THREE.DoubleSide,
        roughness: 0.5
      });
      const banner = new THREE.Mesh(bannerGeo, bMat);
      banner.position.set(bx, 11.0, bz);
      banner.lookAt(0, 11.0, 4.0); // face towards center
      banner.matrixAutoUpdate = false;
      banner.updateMatrix();
      this.scene.add(banner);
    }
 
    // 1.4 Giant Floodlight Towers at 4 corners
    const towerGroup = new THREE.Group();
    const angles = [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4];
    
    // Pre-allocate instanced mesh for bulbs (80 instances total across 4 towers)
    const bulbGeo = new THREE.SphereGeometry(0.15, 8, 8);
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
    const instancedBulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, 80);
    instancedBulbs.matrixAutoUpdate = false;
    
    let bulbIdx = 0;
    const tempMatrix = new THREE.Matrix4();
    const tempObject = new THREE.Object3D();

    angles.forEach((angle) => {
      const r = 52.5; // Pushed outside stands (stands top is 50.0m)
      const lx = r * Math.sin(angle);
      const lz = 4.0 + r * Math.cos(angle);
      
      // Light Pole structure
      const poleGeo = new THREE.CylinderGeometry(0.18, 0.4, 22, 8);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.3 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(lx, 11, lz);
      pole.matrixAutoUpdate = false;
      pole.updateMatrix();
      towerGroup.add(pole);
      
      // Light Head Grid
      const headGeo = new THREE.BoxGeometry(2.8, 1.8, 0.4);
      const headMat = new THREE.MeshStandardMaterial({ color: '#1e293b' });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(lx, 22, lz);
      head.lookAt(0, 1.5, 4.0);
      head.updateMatrix();
      head.matrixAutoUpdate = false;
      towerGroup.add(head);

      // Volumetric bloom glow halo right in front of the head
      const haloGeo = new THREE.PlaneGeometry(5.0, 4.0);
      const haloMat = new THREE.MeshBasicMaterial({
        map: this.createContactShadowTexture(),
        color: '#ffedd5',
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.name = 'floodlightHalo';
      halo.position.set(0, 0, 0.3);
      head.add(halo);
      
      // Compute world matrices for each bulb in this head's grid (using robust integer steps to avoid float drift)
      for (let col = 0; col < 5; col++) {
        const xOff = -1.0 + col * 0.5;
        for (let row = 0; row < 4; row++) {
          const yOff = -0.6 + row * 0.4;
          tempObject.position.set(xOff, yOff, 0.22);
          tempObject.updateMatrix();
          
          // Multiply head's matrix with bulb's local matrix to get world matrix
          tempMatrix.multiplyMatrices(head.matrix, tempObject.matrix);
          instancedBulbs.setMatrixAt(bulbIdx++, tempMatrix);
        }
      }
 
      // Volumetric light beam pointing from the floodlights down to the ground
      const beamGeo = new THREE.CylinderGeometry(0.5, 12, 28, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#ffedd5',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.name = 'floodlightBeam';
      beam.position.set(lx, 21.5, lz);
      beam.lookAt(0, 0.2, 4.0);
      beam.rotateX(Math.PI / 2);
      beam.matrixAutoUpdate = false;
      beam.updateMatrix();
      towerGroup.add(beam);
    });

    instancedBulbs.instanceMatrix.needsUpdate = true;
    towerGroup.add(instancedBulbs);

    towerGroup.matrixAutoUpdate = false;
    towerGroup.updateMatrix();
    this.scene.add(towerGroup);
 
    // 2. Large Centered background Sponsor LED Video Screen (Stadium Jumbotron)
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 512;
    this.screenCanvas.height = 256;
    this.sCtx = this.screenCanvas.getContext('2d');
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
 
    // Initial draw of the jumbotron
    this.updateJumbotron();
 
    const screenGeo = new THREE.BoxGeometry(16, 7.5, 0.4);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex });
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    // Positioned inside the stadium, centered in front of the lower stand
    screenMesh.position.set(0, 8.0, -32.5);
    screenMesh.matrixAutoUpdate = false;
    screenMesh.updateMatrix();
    this.scene.add(screenMesh);
 
    // Concrete support pillar for the LED board
    const pillarGeo = new THREE.CylinderGeometry(0.5, 0.5, 5, 8);
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#718096', roughness: 0.7 });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(0, 2.5, -32.5);
    pillar.matrixAutoUpdate = false;
    pillar.updateMatrix();
    this.scene.add(pillar);

    // Simple SWING SPORTS banner above the jumbotron
    const bannerCanvas = document.createElement('canvas');
    bannerCanvas.width = 1024;
    bannerCanvas.height = 128;
    const bannerTex = new THREE.CanvasTexture(bannerCanvas);

    const drawBanner = () => {
      const bannerCtx = bannerCanvas.getContext('2d');
      bannerCtx.fillStyle = '#f7333f';
      bannerCtx.fillRect(0, 0, 1024, 128);
      bannerCtx.fillStyle = '#ffffff';
      bannerCtx.font = "bold 80px 'Baloo 2'";
      bannerCtx.textAlign = 'center';
      bannerCtx.textBaseline = 'middle';
      bannerCtx.fillText('SWING SPORTS', 512, 64);
      bannerTex.needsUpdate = true;
    };

    // Draw immediately as placeholder, then redraw once font is confirmed loaded
    drawBanner();
    document.fonts.load("bold 80px 'Baloo 2'").then(() => drawBanner()).catch(() => {});

    const bannerGeo = new THREE.BoxGeometry(16, 2.0, 0.2);
    const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
    const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
    bannerMesh.position.set(0, 12.75, -32.45);
    bannerMesh.matrixAutoUpdate = false;
    bannerMesh.updateMatrix();
    this.scene.add(bannerMesh);
  }

  addRunsLog(value) {
    this.runsLog.push(value);
    this.updateJumbotron();
    if (this.onGameEvent) {
      this.onGameEvent('runs-log', this.runsLog);
    }
    
    // Revert special effects (6, 4, W) back to normal scoreboard after 2 seconds
    if (value === 6 || value === 4 || value === 'W') {
      if (this.jumbotronTimeout) {
        clearTimeout(this.jumbotronTimeout);
      }
      this.jumbotronTimeout = setTimeout(() => {
        this.updateJumbotron(true);
      }, 2000);
    }
  }

  updateJumbotron(forceStandard = false) {
    if (!this.sCtx || !this.screenTex) return;

    // If freeze timer is active, freeze the screen on the final shot distance/speed
    if (this.jumbotronFreezeTimer > 0 && !forceStandard) {
      this.drawJumbotronDistance(this.frozenJumbotronDist, this.frozenJumbotronSpeed);
      return;
    }

    // Get last ball outcome
    const lastOutcome = forceStandard ? null : (this.runsLog.length > 0 ? this.runsLog[this.runsLog.length - 1] : null);

    if (lastOutcome === 6) {
      // Full giant 6 screen with vibrant purple/indigo gradient
      const grad = this.sCtx.createLinearGradient(0, 0, 512, 256);
      grad.addColorStop(0, '#7c3aed'); // Electric Violet
      grad.addColorStop(0.5, '#4f46e5'); // Indigo
      grad.addColorStop(1, '#9333ea'); // Purple
      this.sCtx.fillStyle = grad;
      this.sCtx.fillRect(0, 0, 512, 256);

      // Angled accent stripes
      this.sCtx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      this.sCtx.lineWidth = 24;
      this.sCtx.beginPath();
      this.sCtx.moveTo(-50, 50); this.sCtx.lineTo(300, 300);
      this.sCtx.moveTo(200, -50); this.sCtx.lineTo(550, 300);
      this.sCtx.stroke();

      // Bold yellow border
      this.sCtx.strokeStyle = '#f59e0b';
      this.sCtx.lineWidth = 14;
      this.sCtx.strokeRect(7, 7, 498, 242);

      this.sCtx.textAlign = 'center';
      this.sCtx.textBaseline = 'middle';
      
      // Shadow
      this.sCtx.fillStyle = '#1e1b4b';
      this.sCtx.font = '900 italic 150px sans-serif';
      this.sCtx.fillText('6', 260, 114);
      
      // Foreground
      this.sCtx.fillStyle = '#ffffff';
      this.sCtx.fillText('6', 256, 110);

      this.sCtx.font = 'bold 36px sans-serif';
      this.sCtx.fillStyle = '#fef08a';
      this.sCtx.fillText('SIXER!', 256, 205);
    } else if (lastOutcome === 4) {
      // Full giant 4 screen with vibrant cyan/teal gradient
      const grad = this.sCtx.createLinearGradient(0, 0, 512, 256);
      grad.addColorStop(0, '#06b6d4'); // Cyan
      grad.addColorStop(0.5, '#0891b2'); // Darker Cyan
      grad.addColorStop(1, '#0d9488'); // Teal
      this.sCtx.fillStyle = grad;
      this.sCtx.fillRect(0, 0, 512, 256);

      // Angled accent stripes
      this.sCtx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      this.sCtx.lineWidth = 24;
      this.sCtx.beginPath();
      this.sCtx.moveTo(-50, 50); this.sCtx.lineTo(300, 300);
      this.sCtx.moveTo(200, -50); this.sCtx.lineTo(550, 300);
      this.sCtx.stroke();

      // Bold white border
      this.sCtx.strokeStyle = '#ffffff';
      this.sCtx.lineWidth = 14;
      this.sCtx.strokeRect(7, 7, 498, 242);

      this.sCtx.textAlign = 'center';
      this.sCtx.textBaseline = 'middle';
      
      // Shadow
      this.sCtx.fillStyle = '#083344';
      this.sCtx.font = '900 italic 150px sans-serif';
      this.sCtx.fillText('4', 260, 114);
      
      // Foreground
      this.sCtx.fillStyle = '#ffffff';
      this.sCtx.fillText('4', 256, 110);

      this.sCtx.font = 'bold 36px sans-serif';
      this.sCtx.fillStyle = '#a5f3fc';
      this.sCtx.fillText('FOUR!', 256, 205);
    } else if (lastOutcome === 'W') {
      // Full giant OUT screen with vibrant red/crimson gradient
      const grad = this.sCtx.createLinearGradient(0, 0, 512, 256);
      grad.addColorStop(0, '#dc2626');
      grad.addColorStop(0.5, '#b91c1c');
      grad.addColorStop(1, '#7f1d1d');
      this.sCtx.fillStyle = grad;
      this.sCtx.fillRect(0, 0, 512, 256);

      // Angled accent stripes
      this.sCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      this.sCtx.lineWidth = 24;
      this.sCtx.beginPath();
      this.sCtx.moveTo(-50, 50); this.sCtx.lineTo(300, 300);
      this.sCtx.moveTo(200, -50); this.sCtx.lineTo(550, 300);
      this.sCtx.stroke();

      // Bold white border
      this.sCtx.strokeStyle = '#ffffff';
      this.sCtx.lineWidth = 14;
      this.sCtx.strokeRect(7, 7, 498, 242);

      this.sCtx.textAlign = 'center';
      this.sCtx.textBaseline = 'middle';
      
      // Shadow
      this.sCtx.fillStyle = '#450a0a';
      this.sCtx.font = '900 italic 120px sans-serif';
      this.sCtx.fillText('OUT!', 260, 114);
      
      // Foreground
      this.sCtx.fillStyle = '#ffffff';
      this.sCtx.fillText('OUT!', 256, 110);

      this.sCtx.font = 'bold 36px sans-serif';
      this.sCtx.fillStyle = '#fca5a5';
      this.sCtx.fillText('WICKET', 256, 205);
    } else {
      // Standard scoreboard screen
      this.sCtx.fillStyle = '#0b0f19';
      this.sCtx.fillRect(0, 0, 512, 256);

      // Configurable colored border rim
      this.sCtx.strokeStyle = this.jumbotronColor;
      this.sCtx.lineWidth = 12;
      this.sCtx.strokeRect(6, 6, 500, 244);

      const scoreVal = this.score || 0;
      const wicketsVal = (this.gameMode === 'duel' && typeof this.wicketsCount !== 'undefined')
        ? this.wicketsCount
        : this.runsLog.filter(x => x === 'W').length;
      const bCount = (this.gameMode === 'duel' && typeof this.ballsCount !== 'undefined')
        ? this.ballsCount
        : this.runsLog.length;
      const completedOvers = Math.floor(bCount / 6);
      const remainingBalls = bCount % 6;
      const oversStr = `${completedOvers}.${remainingBalls}`;

      this.sCtx.textAlign = 'center';
      this.sCtx.textBaseline = 'middle';
      this.sCtx.fillStyle = '#ffffff';
      this.sCtx.font = 'bold 72px sans-serif';
      this.sCtx.fillText(`${scoreVal} - ${wicketsVal}`, 256, 95);

      this.sCtx.font = 'bold 26px sans-serif';
      this.sCtx.fillStyle = '#94a3b8';
      this.sCtx.fillText(`Overs: ${oversStr}`, 256, 155);

      // Lower banner for latest event details
      this.sCtx.fillStyle = '#1e293b';
      this.sCtx.fillRect(16, 192, 480, 48);

      if (lastOutcome !== null) {
        this.sCtx.fillStyle = lastOutcome === 0 ? '#64748b' : '#10b981';
        this.sCtx.font = 'bold 22px sans-serif';
        const lastOutcomeText = lastOutcome === 0 ? 'DOT BALL' : `LAST BALL: +${lastOutcome} RUNS`;
        this.sCtx.fillText(lastOutcomeText, 256, 216);
      } else {
        this.sCtx.fillStyle = '#e2e8f0';
        this.sCtx.font = 'bold 20px sans-serif';
        this.sCtx.fillText('READY TO PLAY', 256, 216);
      }
    }

    // Bake soft AO / drop shadow at the bottom and top of the Jumbotron to ground it
    const jGrad = this.sCtx.createLinearGradient(0, 0, 0, 256);
    jGrad.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
    jGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0)');
    jGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0)');
    jGrad.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    this.sCtx.fillStyle = jGrad;
    this.sCtx.fillRect(0, 0, 512, 256);

    // Flag Three.js texture for update
    this.screenTex.needsUpdate = true;
  }

  drawJumbotronDistance(dist) {
    if (!this.sCtx || !this.screenTex) return;

    // Background: dark slate gray
    this.sCtx.fillStyle = '#1e293b';
    this.sCtx.fillRect(0, 0, 512, 256);

    // Glowing border (arcade yellow/cyan)
    this.sCtx.strokeStyle = '#f59e0b';
    this.sCtx.lineWidth = 10;
    this.sCtx.strokeRect(5, 5, 502, 246);

    this.sCtx.textAlign = 'center';
    this.sCtx.textBaseline = 'middle';

    // Title text
    this.sCtx.fillStyle = '#94a3b8';
    this.sCtx.font = 'bold 22px sans-serif';
    this.sCtx.fillText('SHOT DISTANCE', 256, 45);

    // Dynamic counting numbers (Mapped to realistic scale of 2.2x for display)
    const displayDist = dist * 2.2;
    this.sCtx.fillStyle = '#fef08a';
    this.sCtx.font = '900 italic 82px sans-serif';
    this.sCtx.fillText(displayDist.toFixed(1) + ' m', 256, 130);

    // Extra details (speed)
    const speedKmH = this.ballVelocity.length() * 3.6;
    this.sCtx.fillStyle = '#38bdf8';
    this.sCtx.font = 'bold 24px sans-serif';
    this.sCtx.fillText('BALL SPEED: ' + speedKmH.toFixed(1) + ' km/h', 256, 205);

    // AO/Gradient Overlay
    const jGrad = this.sCtx.createLinearGradient(0, 0, 0, 256);
    jGrad.addColorStop(0, 'rgba(0, 0, 0, 0.4)');
    jGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0)');
    jGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0)');
    jGrad.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
    this.sCtx.fillStyle = jGrad;
    this.sCtx.fillRect(0, 0, 512, 256);

    this.screenTex.needsUpdate = true;
  }

  spawnConfetti3D() {
    if (this.confettiMesh) {
      this.scene.remove(this.confettiMesh);
      this.confettiMesh.geometry.dispose();
      this.confettiMesh = null;
    }

    const count = 300;
    const geo = new THREE.PlaneGeometry(0.18, 0.09);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 1.0 });
    this.confettiMesh = new THREE.InstancedMesh(geo, mat, count);

    this.confettiParticles = [];
    const colors = [
      new THREE.Color('#ff007f'),
      new THREE.Color('#00f0ff'),
      new THREE.Color('#00ff66'),
      new THREE.Color('#ffb700'),
      new THREE.Color('#9d00ff'),
      new THREE.Color('#ffffff')
    ];

    const tempObj = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      let px, py, pz;
      let vx, vy, vz;

      // 50% spawn from behind/above Jumbotron; 50% from the side stands
      if (Math.random() > 0.5) {
        // Jumbotron: centered at (0, 8, -32.5). Spawn slightly behind (z = -33.5) and above (y = 11.5)
        px = (Math.random() - 0.5) * 14.0;
        py = 11.5 + Math.random() * 2.0;
        pz = -33.5;

        // Shoot up and forward (towards pitch)
        vx = (Math.random() - 0.5) * 6.0;
        vy = 8.0 + Math.random() * 8.0;
        vz = 12.0 + Math.random() * 12.0;
      } else {
        // From the stands: circle of radius ~34 meters around (0, 0, 4)
        const angle = Math.random() * Math.PI * 2;
        const r = 34.0;
        px = r * Math.sin(angle);
        pz = 4.0 + r * Math.cos(angle);
        py = 4.0 + Math.random() * 8.0;

        // Shoot towards the pitch center (0, 0, 8.84) and upwards
        const dir = new THREE.Vector3(0, 1.5, 8.84).sub(new THREE.Vector3(px, py, pz)).normalize();
        const speed = 10.0 + Math.random() * 10.0;
        vx = dir.x * speed + (Math.random() - 0.5) * 3.0;
        vy = 6.0 + Math.random() * 8.0;
        vz = dir.z * speed + (Math.random() - 0.5) * 3.0;
      }

      this.confettiParticles.push({
        position: new THREE.Vector3(px, py, pz),
        velocity: new THREE.Vector3(vx, vy, vz),
        rotation: new THREE.Vector3(Math.random() * Math.PI, Math.random() * Math.PI, 0),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        color: colors[Math.floor(Math.random() * colors.length)]
      });

      tempObj.position.set(px, py, pz);
      tempObj.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      tempObj.updateMatrix();
      this.confettiMesh.setMatrixAt(i, tempObj.matrix);
      this.confettiMesh.setColorAt(i, this.confettiParticles[i].color);
    }

    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }

    this.scene.add(this.confettiMesh);
    this.confetti3DActive = true;
    this.confetti3DElapsed = 0;
  }

  getAnticipatedTarget(fielderPos, fielderSpeed) {
    if (!this.ball) return new THREE.Vector3();

    const ballPos = this.ball.position;
    const y0 = ballPos.y;
    const vy = this.ballVelocity.y;
    const vx = this.ballVelocity.x;
    const vz = this.ballVelocity.z;

    let tLand = 0;
    const ballRadius = 0.048;

    if (!this.postStrikeBounced && y0 > ballRadius + 0.05) {
      // Ball is in the air before bouncing
      const g = this.currentBallGravity;
      const discriminant = vy * vy + 2 * g * (y0 - ballRadius);
      if (discriminant >= 0) {
        tLand = (vy + Math.sqrt(discriminant)) / g;
      }
    }

    // If tLand is very small or the ball already bounced, use fielder's distance-based anticipation
    if (tLand <= 0.05 || this.postStrikeBounced) {
      const dist = fielderPos.distanceTo(ballPos);
      tLand = Math.min(1.2, dist / fielderSpeed);
    }

    // Apply drag: velocity decays by factor of e^(-0.12 * t)
    const dragFactor = Math.exp(-0.12 * tLand);
    let predX = ballPos.x;
    let predZ = ballPos.z;

    if (Math.abs(vx) > 0.01) {
      predX += vx * (1 - dragFactor) / 0.12;
    }
    if (Math.abs(vz) > 0.01) {
      predZ += vz * (1 - dragFactor) / 0.12;
    }

    // Bound within boundary (34.5 meters)
    const distFromCenter = Math.hypot(predX, predZ - 4.0);
    if (distFromCenter > 34.5) {
      const angle = Math.atan2(predZ - 4.0, predX);
      predX = 34.5 * Math.cos(angle);
      predZ = 4.0 + 34.5 * Math.sin(angle);
    }

    return new THREE.Vector3(predX, 0, predZ);
  }

  createFielders() {
    this.fielders = [];
    if (this.gameMode === 'practice') {
      return;
    }
    
    // Positions relative to batsman at (0, 0, 9.4)
    // Angles: 0 is straight down the pitch (towards negative Z), positive is off-side (positive X)
    const positions = [
      { name: 'Wicketkeeper', angle: Math.PI, radius: 4.2 },
      { name: 'Short Fine Leg', angle: -3 * Math.PI / 4, radius: 9.0 },
      { name: 'Cover Point', angle: Math.PI / 2.3, radius: 12.0 },
      { name: 'Deep Cover', angle: Math.PI / 2.8, radius: 32.0 },
      { name: 'Extra Cover', angle: Math.PI / 4.5, radius: 14.0 },
      { name: 'Long Off', angle: Math.PI / 25, radius: 32.0 },
      { name: 'Mid Wicket', angle: -Math.PI / 2.2, radius: 14.0 },
      { name: 'Mid On', angle: -Math.PI / 4, radius: 17.0 },
      { name: 'Long On', angle: -Math.PI / 6.5, radius: 32.0 },
      { name: 'Deep Square Leg', angle: -Math.PI / 1.9, radius: 32.0 }
    ];

    const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
    const trousersMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#ffdbac', roughness: 0.8 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.8 });

    // Leg geometry with hip pivot at the top of the leg
    const legGeo = new THREE.BoxGeometry(0.12, 0.6, 0.12);
    legGeo.translate(0, -0.3, 0);

    // Arm geometry with shoulder pivot at the top of the arm
    const armGeo = new THREE.BoxGeometry(0.1, 0.5, 0.1);
    armGeo.translate(0, -0.25, 0);

    const torsoGeo = new THREE.BoxGeometry(0.35, 0.6, 0.2);
    const headGeo = new THREE.BoxGeometry(0.25, 0.25, 0.25);
    const hairGeo = new THREE.BoxGeometry(0.26, 0.08, 0.26);
    const neckGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8);

    positions.forEach((pos) => {
      const absX = pos.radius * Math.sin(pos.angle);
      const absZ = 9.4 - pos.radius * Math.cos(pos.angle);

      const fielderGroup = new THREE.Group();
      fielderGroup.position.set(absX, 0.0, absZ); // base at ground level Y=0

      // Torso
      const torso = new THREE.Mesh(torsoGeo, whiteMat);
      torso.position.y = 0.9;
      torso.castShadow = false;
      torso.receiveShadow = false;
      fielderGroup.add(torso);

      // Head
      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.35;
      head.castShadow = false;
      fielderGroup.add(head);

      // Hair
      const hair = new THREE.Mesh(hairGeo, hairMat);
      hair.position.y = 1.49;
      fielderGroup.add(hair);

      // Neck
      const neck = new THREE.Mesh(neckGeo, skinMat);
      neck.position.y = 1.195;
      fielderGroup.add(neck);

      // Left Leg
      const leftLeg = new THREE.Mesh(legGeo, trousersMat);
      leftLeg.position.set(-0.1, 0.6, 0);
      leftLeg.castShadow = false;
      fielderGroup.add(leftLeg);

      // Right Leg
      const rightLeg = new THREE.Mesh(legGeo, trousersMat);
      rightLeg.position.set(0.1, 0.6, 0);
      rightLeg.castShadow = false;
      fielderGroup.add(rightLeg);

      // Left Arm
      const leftArm = new THREE.Mesh(armGeo, skinMat);
      leftArm.position.set(-0.23, 1.15, 0);
      leftArm.castShadow = false;
      fielderGroup.add(leftArm);

      // Right Arm
      const rightArm = new THREE.Mesh(armGeo, skinMat);
      rightArm.position.set(0.23, 1.15, 0);
      rightArm.castShadow = false;
      fielderGroup.add(rightArm);

      // 4. Fake contact shadows under the fielders
      const shadowMesh = this.createContactShadow(0.65, 0.65);
      shadowMesh.position.set(0, 0.005, 0);
      fielderGroup.add(shadowMesh);

      const initialPos = new THREE.Vector3(absX, 0.0, absZ);

      this.scene.add(fielderGroup);
      this.fielders.push({
        name: pos.name,
        mesh: fielderGroup,
        leftLeg: leftLeg,
        rightLeg: rightLeg,
        leftArm: leftArm,
        rightArm: rightArm,
        initialPosition: initialPos,
        position: fielderGroup.position,
        state: 'idle',
        speed: 3.4, // Fielder running speed
        radius: 0.6,
        animationTime: Math.random() * 100,
        wanderTarget: null,
        wanderTimer: 0
      });
    });

    if (this.gameMode === 'survival' && this.bowlerGroup) {
      this.fielders.push({
        name: 'Bowler',
        mesh: this.bowlerGroup,
        leftLeg: this.bowlerLeftLeg,
        rightLeg: this.bowlerRightLeg,
        leftArm: this.bowlerLeftArm,
        rightArm: this.bowlerShoulderPivot,
        initialPosition: new THREE.Vector3(0, 0, -11.8),
        position: this.bowlerGroup.position,
        state: 'idle',
        speed: 3.4, // Bowler fielding speed
        radius: 0.6,
        animationTime: Math.random() * 100,
        wanderTarget: null,
        wanderTimer: 0,
        isBowler: true
      });
    }
  }

  createSkyElements() {
    if (this.gameMode === 'practice') return; // keep indoor nets clean!

    // 1. Voxel Sun
    const sunGeo = new THREE.BoxGeometry(5.0, 5.0, 5.0);
    const sunMat = new THREE.MeshBasicMaterial({ color: '#fef08a' }); // Glowing yellow/amber sun
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    // Align with the directional light direction: position set to (26 * 1.6, 14 * 1.6, 10 * 1.6)
    sunMesh.position.set(41.6, 22.4, 16.0);
    this.scene.add(sunMesh);

    // 2. Voxel Clouds
    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.85
    });

    const cloudConfigs = [
      { x: -35, z: -35, y: 22, scaleX: 14, scaleZ: 7 },
      { x: 28, z: -20, y: 26, scaleX: 12, scaleZ: 9 },
      { x: -22, z: 25, y: 20, scaleX: 9, scaleZ: 9 },
      { x: 32, z: 30, y: 25, scaleX: 16, scaleZ: 7 }
    ];

    cloudConfigs.forEach((cfg) => {
      const cloudGroup = new THREE.Group();
      
      const baseGeo = new THREE.BoxGeometry(cfg.scaleX, 1.6, cfg.scaleZ);
      const base = new THREE.Mesh(baseGeo, cloudMat);
      base.castShadow = true;
      base.receiveShadow = true;
      cloudGroup.add(base);

      // Top block
      const topGeo = new THREE.BoxGeometry(cfg.scaleX * 0.65, 1.2, cfg.scaleZ * 0.7);
      const topMesh = new THREE.Mesh(topGeo, cloudMat);
      topMesh.position.set(cfg.scaleX * 0.1, 1.3, -cfg.scaleZ * 0.05);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      cloudGroup.add(topMesh);

      // Bottom/side extension
      const sideGeo = new THREE.BoxGeometry(cfg.scaleX * 0.5, 1.0, cfg.scaleZ * 0.5);
      const sideMesh = new THREE.Mesh(sideGeo, cloudMat);
      sideMesh.position.set(-cfg.scaleX * 0.2, -0.7, cfg.scaleZ * 0.1);
      sideMesh.castShadow = true;
      sideMesh.receiveShadow = true;
      cloudGroup.add(sideMesh);

      cloudGroup.position.set(cfg.x, cfg.y, cfg.z);
      this.scene.add(cloudGroup);
      
      this.clouds.push({
        mesh: cloudGroup,
        speed: 0.2 + Math.random() * 0.3,
        initialX: cfg.x
      });
    });
 
    // 3. Sky Dome with Beautiful Gradient and Sun Direction Glow
    const skyGeo = new THREE.SphereGeometry(80, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 512;
    skyCanvas.height = 256;
    const sCtx = skyCanvas.getContext('2d');
    
    // Draw sky gradient (Deep blue to light cyan haze at bottom)
    const skyGrad = sCtx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0, '#0a192f');      // Deep night blue at top
    skyGrad.addColorStop(0.35, '#1e3a8a');   // Mid deep blue
    skyGrad.addColorStop(0.70, '#3b82f6');   // Sky blue
    skyGrad.addColorStop(0.92, '#93c5fd');   // Soft horizon blue
    skyGrad.addColorStop(1, '#fef08a');      // Warm yellowish sunset glow at horizon
    sCtx.fillStyle = skyGrad;
    sCtx.fillRect(0, 0, 512, 256);
    
    // Soft sun glow (placed in direction of Voxel Sun: X: 41.6, Z: 16.0)
    const sunGrad = sCtx.createRadialGradient(285, 180, 5, 285, 180, 100);
    sunGrad.addColorStop(0, 'rgba(255, 240, 138, 0.65)');
    sunGrad.addColorStop(1, 'rgba(255, 240, 138, 0.0)');
    sCtx.fillStyle = sunGrad;
    sCtx.fillRect(0, 0, 512, 256);
    
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.position.set(0, -2, 4.0); // Offset slightly below ground
    skyMesh.matrixAutoUpdate = false;
    skyMesh.updateMatrix();
    this.scene.add(skyMesh);
  }

  createBallMaterial() {
    const ballCanvas = document.createElement('canvas');
    ballCanvas.width = 128;
    ballCanvas.height = 128;
    const bCtx = ballCanvas.getContext('2d');
    
    // Fill with a deep red/maroon leather color
    bCtx.fillStyle = '#6e1212';
    bCtx.fillRect(0, 0, 128, 128);
    
    // Add subtle leather texture noise/shading
    for (let i = 0; i < 400; i++) {
      const rx = Math.random() * 128;
      const ry = Math.random() * 128;
      bCtx.fillStyle = Math.random() > 0.5 ? '#530c0c' : '#7d1818';
      bCtx.fillRect(rx, ry, 2, 2);
    }
    
    // Draw white stitched seam in the middle (equator wraps Y=64)
    bCtx.strokeStyle = '#f8fafc'; // white stitches
    bCtx.lineWidth = 3.5;
    bCtx.setLineDash([4, 4]); // stitched dashes
    bCtx.beginPath();
    bCtx.moveTo(0, 64);
    bCtx.lineTo(128, 64);
    bCtx.stroke();

    // Draw dark seam indentations flanking the white stitches
    bCtx.strokeStyle = '#3b0707'; // very dark leather crease
    bCtx.lineWidth = 1.5;
    bCtx.setLineDash([]); // solid line
    bCtx.beginPath();
    bCtx.moveTo(0, 60);
    bCtx.lineTo(128, 60);
    bCtx.moveTo(0, 68);
    bCtx.lineTo(128, 68);
    bCtx.stroke();
    
    const ballTex = new THREE.CanvasTexture(ballCanvas);
    this.ballMaterial = new THREE.MeshStandardMaterial({
      color: '#ff2222', // More vibrant red leather
      map: ballTex,
      roughness: 0.08, // Polish finish for sharper highlights
      metalness: 0.15  // Increased specular highlight reflectivity
    });
    // Pre-create ball geometry once to avoid per-delivery vertex buffer re-allocation
    this.ballGeo = new THREE.SphereGeometry(0.048, 16, 16);
  }

  createPracticeNets() {
    this.practiceNetsGroup = new THREE.Group();

    // Nets geometry dimensions
    const length = 31.8;
    const height = 5.95;
    const width = 9.9;

    // Create indoor room walls (White walls + Blue bowler back wall)
    const whiteWallMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc', // Clean plaster white
      roughness: 0.85,
      metalness: 0.05
    });

    const grayWallMat = new THREE.MeshStandardMaterial({
      color: '#4b5563', // Premium cool gray end wall
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.DoubleSide
    });

    const roomLength = 32.0;
    const roomWidth = 10.0;
    const roomHeight = 6.0;

    // Left wall: X = -roomWidth/2 (White)
    const leftWallGeo = new THREE.PlaneGeometry(roomLength, roomHeight);
    const leftWall = new THREE.Mesh(leftWallGeo, whiteWallMat);
    leftWall.position.set(-roomWidth / 2, roomHeight / 2, 0);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.receiveShadow = true;
    this.practiceNetsGroup.add(leftWall);

    // Right wall: X = roomWidth/2 (White)
    const rightWallGeo = new THREE.PlaneGeometry(roomLength, roomHeight);
    const rightWall = new THREE.Mesh(rightWallGeo, whiteWallMat);
    rightWall.position.set(roomWidth / 2, roomHeight / 2, 0);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.receiveShadow = true;
    this.practiceNetsGroup.add(rightWall);

    // Back wall (behind batsman): Z = roomLength/2 (White)
    const backWallGeo = new THREE.PlaneGeometry(roomWidth, roomHeight);
    const backWall = new THREE.Mesh(backWallGeo, whiteWallMat);
    backWall.position.set(0, roomHeight / 2, roomLength / 2);
    backWall.receiveShadow = true;
    this.practiceNetsGroup.add(backWall);

    // Front wall (behind bowling machine): Z = -roomLength/2 (Gray)
    const frontWallGeo = new THREE.PlaneGeometry(roomWidth, roomHeight);
    const frontWall = new THREE.Mesh(frontWallGeo, grayWallMat);
    frontWall.position.set(0, roomHeight / 2, -roomLength / 2);
    // Removed rotation.y = Math.PI to ensure the wall faces the player camera
    frontWall.receiveShadow = true;
    this.practiceNetsGroup.add(frontWall);

    // Ceiling: Y = roomHeight (White/Light Grey)
    const ceilingGeo = new THREE.PlaneGeometry(roomWidth, roomLength);
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.9,
      metalness: 0.05
    });
    const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
    ceiling.position.set(0, roomHeight, 0);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.receiveShadow = true;
    this.practiceNetsGroup.add(ceiling);

    // Rectangular green turf floor (instead of the round circle grass field)
    const floorGeo = new THREE.PlaneGeometry(roomWidth, roomLength);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#14422b', // Indoor turf dark green
      roughness: 0.9,
      metalness: 0.05
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, 0.001, 0);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.practiceNetsGroup.add(floor);

    // Overhead LED Spotlights in the ceiling
    const ledLightGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.02, 16);
    const ledLightMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' }); // bright warm white glow
    const ledFrameMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.5 });

    // Let's place 4 ceiling lights along the Z axis (e.g. at Z = -10, -3.3, 3.3, 10)
    const ceilingZ = [-10.0, -3.3, 3.3, 10.0];
    ceilingZ.forEach((z, index) => {
      // Light fixture frame
      const frameGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.03, 16);
      const frameMesh = new THREE.Mesh(frameGeo, ledFrameMat);
      frameMesh.position.set(0, roomHeight - 0.015, z);
      this.practiceNetsGroup.add(frameMesh);

      // Glowing LED bulb mesh
      const bulbMesh = new THREE.Mesh(ledLightGeo, ledLightMat);
      bulbMesh.position.set(0, roomHeight - 0.03, z);
      this.practiceNetsGroup.add(bulbMesh);

      // Actual light source pointing down
      const pointLight = new THREE.PointLight('#fffbeb', 1.8, 12);
      pointLight.position.set(0, roomHeight - 0.4, z);
      pointLight.castShadow = index % 2 === 0; // only cast shadow from some lights to save performance
      pointLight.shadow.bias = -0.002;
      this.practiceNetsGroup.add(pointLight);
    });

    // 1. Programmatically generate a wire mesh/net texture using a small canvas
    const netCanvas = document.createElement('canvas');
    netCanvas.width = 64;
    netCanvas.height = 64;
    const nCtx = netCanvas.getContext('2d');
    
    // Clear and draw grid pattern
    nCtx.clearRect(0, 0, 64, 64);
    nCtx.strokeStyle = 'rgba(16, 185, 129, 0.8)'; // green netting color with some alpha
    nCtx.lineWidth = 1.5;
    
    // Diagonal lines (diamond chain-link appearance)
    nCtx.beginPath();
    nCtx.moveTo(0, 0); nCtx.lineTo(64, 64);
    nCtx.moveTo(64, 0); nCtx.lineTo(0, 64);
    nCtx.stroke();
    
    const netTex = new THREE.CanvasTexture(netCanvas);
    netTex.wrapS = THREE.RepeatWrapping;
    netTex.wrapT = THREE.RepeatWrapping;

    // We want the textures to repeat so the pattern looks fine-grained
    // Let's create materials
    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.1,
      alphaTest: 0.05
    });

    // Support poles material (metallic steel cylinders)
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.3,
      metalness: 0.8
    });

    // Set texture repeat based on aspect ratio
    // Left/Right side nets (length = 26.0, height = 4.0)
    const sideNetTex = netTex.clone();
    sideNetTex.repeat.set(length * 5, height * 5);
    const sideNetMat = netMat.clone();
    sideNetMat.map = sideNetTex;

    // Back net (width = 4.5, height = 4.0)
    const backNetTex = netTex.clone();
    backNetTex.repeat.set(width * 5, height * 5);
    const backNetMat = netMat.clone();
    backNetMat.map = backNetTex;

    // Roof net (width = 4.5, length = 26.0)
    const roofNetTex = netTex.clone();
    roofNetTex.repeat.set(width * 5, length * 5);
    const roofNetMat = netMat.clone();
    roofNetMat.map = roofNetTex;

    // Left net plane: at x = -width/2, running along Z from -13.0 to 13.0
    const sideNetGeo = new THREE.PlaneGeometry(length, height);
    const leftNet = new THREE.Mesh(sideNetGeo, sideNetMat);
    leftNet.position.set(-width / 2, height / 2, 0);
    leftNet.rotation.y = Math.PI / 2;
    leftNet.receiveShadow = true;
    leftNet.castShadow = false;
    this.practiceNetsGroup.add(leftNet);

    // Right net plane: at x = width/2, running along Z from -13.0 to 13.0
    const rightNet = new THREE.Mesh(sideNetGeo, sideNetMat);
    rightNet.position.set(width / 2, height / 2, 0);
    rightNet.rotation.y = -Math.PI / 2;
    rightNet.receiveShadow = true;
    rightNet.castShadow = false;
    this.practiceNetsGroup.add(rightNet);

    // Back net plane: at z = 13.0, from x = -width/2 to width/2
    const backNetGeo = new THREE.PlaneGeometry(width, height);
    const backNet = new THREE.Mesh(backWallGeo.geometry, backNetMat); // reuse backWallGeo for proper sizing if desired, or use backNetGeo
    backNet.position.set(0, height / 2, length / 2 - 0.05); // slightly inset from wall
    backNet.receiveShadow = true;
    backNet.castShadow = false;
    this.practiceNetsGroup.add(backNet);

    // Roof net plane: at y = height, from x = -width/2 to width/2, z = -13.0 to 13.0
    const roofNetGeo = new THREE.PlaneGeometry(width, length);
    const roofNet = new THREE.Mesh(roofNetGeo, roofNetMat);
    roofNet.position.set(0, height - 0.05, 0); // slightly under ceiling
    roofNet.rotation.x = Math.PI / 2;
    roofNet.receiveShadow = true;
    roofNet.castShadow = false;
    this.practiceNetsGroup.add(roofNet);

    // Add support poles along the side nets and corners
    const poleRadius = 0.04;
    const poleGeo = new THREE.CylinderGeometry(poleRadius, poleRadius, height, 8);

    // Positions for vertical poles: Left and Right sides at Z = [-13.0, -8.66, -4.33, 0.0, 4.33, 8.66, 13.0]
    const zPositions = [-13.0, -8.66, -4.33, 0.0, 4.33, 8.66, 13.0];
    const xPositions = [-width / 2, width / 2];

    xPositions.forEach(x => {
      zPositions.forEach(z => {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(x, height / 2, z);
        pole.castShadow = true;
        pole.receiveShadow = true;
        this.practiceNetsGroup.add(pole);
      });
    });

    // Add horizontal top bars linking the poles
    const topBarLength = length;
    const topBarGeo = new THREE.CylinderGeometry(poleRadius * 0.8, poleRadius * 0.8, topBarLength, 8);
    
    // Left top bar
    const leftTopBar = new THREE.Mesh(topBarGeo, poleMat);
    leftTopBar.position.set(-width / 2, height, 0);
    leftTopBar.rotation.x = Math.PI / 2;
    leftTopBar.castShadow = true;
    this.practiceNetsGroup.add(leftTopBar);

    // Right top bar
    const rightTopBar = new THREE.Mesh(topBarGeo, poleMat);
    rightTopBar.position.set(width / 2, height, 0);
    rightTopBar.rotation.x = Math.PI / 2;
    rightTopBar.castShadow = true;
    this.practiceNetsGroup.add(rightTopBar);

    // Cross bars linking left and right top corners at each Z pole position
    const crossBarLength = width;
    const crossBarGeo = new THREE.CylinderGeometry(poleRadius * 0.8, poleRadius * 0.8, crossBarLength, 8);
    
    zPositions.forEach(z => {
      const crossBar = new THREE.Mesh(crossBarGeo, poleMat);
      crossBar.position.set(0, height, z);
      crossBar.rotation.z = Math.PI / 2;
      crossBar.castShadow = true;
      this.practiceNetsGroup.add(crossBar);
    });

    this.scene.add(this.practiceNetsGroup);
  }

  setupInputs() {
    this.boundMouseMove = (e) => {
      if (this.controlMode !== 'mouse') return;
      if (this.gameMode === 'calibration') return;

      let x, y;
      let movX = 0;
      let movY = 0;
      if (document.pointerLockElement === this.renderer.domElement) {
        // Pointer is locked: use relative movement with reduced sensitivity
        const sensX = 0.0016;
        const sensY = 0.0016;
        movX = e.movementX;
        movY = -e.movementY; // Positive when moving mouse up
        // Subtract movementX to match absolute mouse behavior
        x = Math.max(-1.0, Math.min(1.0, this.mouseX - e.movementX * sensX));
        y = Math.max(-1.0, Math.min(1.0, this.mouseY - e.movementY * sensY));
      } else {
        // Fallback: use absolute positioning
        const rect = this.renderer.domElement.getBoundingClientRect();
        const rawX = -(((e.clientX - rect.left) / rect.width) * 2 - 1);
        const rawY = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        const sensitivityX = 1.0;
        const sensitivityY = 2.4;
        x = Math.max(-1.0, Math.min(1.0, rawX * sensitivityX));
        y = Math.max(-1.0, Math.min(1.0, rawY * sensitivityY));

        if (this.lastRawX !== undefined) {
          movX = (rawX - this.lastRawX) * 100;
        }
        if (this.lastRawY !== undefined) {
          movY = (rawY - this.lastRawY) * 100;
        }
        this.lastRawX = rawX;
        this.lastRawY = rawY;
      }

      this.mouseX = x;
      this.mouseY = y;

      // Track mouse velocity
      this.mouseVelocityX = (this.mouseVelocityX || 0) * 0.5 + movX * 0.5;
      this.mouseVelocityY = (this.mouseVelocityY || 0) * 0.5 + movY * 0.5;

      // 1. Nonlinear Yaw Curve: sign(x) * |x|^1.4 for fine center precision & fast edge rotation
      const nonlinearX = Math.sign(x) * Math.pow(Math.abs(x), 1.4);

      // 2. Inertial Wrist Roll: smoothly transitions between outward and inward curves
      const rawCurve = 0.38 - (y * 0.65);
      const smoothFactor = Math.max(-0.45, Math.min(0.42, rawCurve)) / 0.38;
      const rollImpulse = movX * 0.014 * smoothFactor;
      const restRoll = nonlinearX * 0.22 * smoothFactor;
      this.mouseRoll = ((this.mouseRoll || 0) + rollImpulse) * 0.84 + restRoll * 0.16;

      this.prevTargetEuler.copy(this.targetEuler);
      this.targetEuler.set(
        this.baseRotation.x + y * 1.0,           // Pitch elevation
        this.baseRotation.y + nonlinearX * 0.85, // Nonlinear Yaw
        this.baseRotation.z + this.mouseRoll,    // Dynamic Inertial Wrist Roll
        'YXZ'
      );
      this.rawTargetQ.setFromEuler(this.targetEuler);
      this.targetQ.copy(this.rawTargetQ); // mouse is polled every frame — no buffering needed
    };

    this.boundCanvasClick = () => {
      if (this.controlMode === 'mouse' && this.renderer && this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock();
      }
    };

    this.boundKeyDown = (e) => {
      this.keys[e.code] = true;

      if (e.code === 'Tab') {
        e.preventDefault();
        if (document.pointerLockElement === this.renderer.domElement) {
          document.exitPointerLock();
        } else if (this.controlMode === 'mouse' && this.renderer && this.renderer.domElement) {
          this.renderer.domElement.requestPointerLock();
        }
      }

      // Debug hooks to toggle arm swing arc settings at runtime:
      // Ctrl + Alt + A toggles visual helpers
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'a') {
        if (this.armArcConfig) {
          this.armArcConfig.showDebugVisuals = !this.armArcConfig.showDebugVisuals;
          console.log(`[ARM ARC] showDebugVisuals set to: ${this.armArcConfig.showDebugVisuals}`);
          if (this.debugShoulderVisual) this.debugShoulderVisual.visible = this.armArcConfig.showDebugVisuals;
          if (this.debugAnchorVisual) this.debugAnchorVisual.visible = this.armArcConfig.showDebugVisuals;
          if (this.debugHandVisual) this.debugHandVisual.visible = this.armArcConfig.showDebugVisuals;
          if (this.debugArmLine) this.debugArmLine.visible = this.armArcConfig.showDebugVisuals;
        }
      }
      // Ctrl + Alt + Z toggles the arm arc physics translation itself
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'z') {
        if (this.armArcConfig) {
          this.armArcConfig.enabled = !this.armArcConfig.enabled;
          console.log(`[ARM ARC] enabled set to: ${this.armArcConfig.enabled}`);
        }
      }
    };

    this.boundKeyUp = (e) => {
      this.keys[e.code] = false;
    };

    window.addEventListener('mousemove', this.boundMouseMove);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.addEventListener('click', this.boundCanvasClick);
    }
  }

  setControlMode(mode) {
    this.controlMode = mode;
    if (mode === 'phone') {
      // Don't reset to baseRotation — the first sensor frame will auto-calibrate
      // from the phone's actual position and fall through to apply it immediately.
      // Just reset the calibration anchor so that happens cleanly.
      this.offsetAlpha = this.gameMode === 'calibration' ? 999 : null;
      this.calibrateQ = new THREE.Quaternion();
    } else {
      // Mouse / keyboard / none — reset bat to neutral stance
      if (mode === 'none') {
        console.trace('[CONTROL MODE -> NONE] setControlMode called with none');
      }
      // baseRotation is a THREE.Euler — safe to pass to setFromEuler and Euler.copy
      this.targetEuler.copy(this.baseRotation);
      this.prevTargetEuler.copy(this.baseRotation);
      this.rawTargetQ.setFromEuler(this.baseRotation);
      this.targetQ.setFromEuler(this.baseRotation);
    }
    debugLog(`Control Mode set to: ${mode}`);
  }

  setSwingSpeedMultiplier(multiplier) {
    this.swingSpeedMultiplier = multiplier;
    debugLog(`Swing Speed Multiplier set to: ${multiplier}`);
  }

  // ── Replica API ─────────────────────────────────────────────────────────

  /**
   * Called by GameScreen when a bat-state-update arrives from the server.
   * Pushes {qx,qy,qz,qw,timestamp} into the interpolation buffer and trims
   * old entries (> 500 ms behind current render target) to keep memory lean.
   */
  pushReplicaState(state) {
    this.replicaBuffer.push(state);
    const cutoff = Date.now() - 500;
    while (this.replicaBuffer.length > 2 && this.replicaBuffer[0].timestamp < cutoff) {
      this.replicaBuffer.shift();
    }
    // Network FPS accounting
    this.networkFrameCount++;
    const now = performance.now();
    if (now - this._lastNetworkFpsTime >= 1000) {
      this.networkFps = Math.round(
        (this.networkFrameCount * 1000) / (now - this._lastNetworkFpsTime)
      );
      this.networkFrameCount = 0;
      this._lastNetworkFpsTime = now;
    }
  }

  /**
   * Returns the current authoritative bat quaternion + metadata for
   * transmission to the server (30 hz loop in GameScreen).
   */
  getBatState(ballIndex) {
    if (!this.batGroup) return null;
    const q = this.batGroup.quaternion;
    const p = this.batGroup.position;
    return {
      qx: q.x, qy: q.y, qz: q.z, qw: q.w,
      px: p.x, py: p.y, pz: p.z,
      swingSpeed: this.swingSpeed,
      ballIndex: ballIndex,
      timestamp: Date.now()
    };
  }

  /**
   * Applies buffered interpolation so the replica bat renders 30 ms behind
   * real-time. This prevents jitter from irregular network delivery.
   * Called every frame from animate() when isReplica === true.
   */
  _applyReplicaInterpolation() {
    const renderTime = Date.now() - this.replicaRenderDelay;
    const buf = this.replicaBuffer;
    if (buf.length === 0) return;

    // Find the two bracket frames
    let prev = null;
    let next = null;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i].timestamp <= renderTime) {
        prev = buf[i];
      } else {
        next = buf[i];
        break;
      }
    }

    let targetQ;
    let targetP = new THREE.Vector3();
    if (prev && next) {
      // Interpolate between prev and next
      const t = (renderTime - prev.timestamp) / (next.timestamp - prev.timestamp);
      const clampedT = Math.max(0, Math.min(1, t));
      this._replicaQ0.set(prev.qx, prev.qy, prev.qz, prev.qw);
      this._replicaQ1.set(next.qx, next.qy, next.qz, next.qw);
      targetQ = this._replicaQ0.slerp(this._replicaQ1, clampedT);
      
      if (prev.px !== undefined && next.px !== undefined) {
        targetP.set(prev.px, prev.py, prev.pz).lerp(new THREE.Vector3(next.px, next.py, next.pz), clampedT);
      } else {
        targetP.set(0.0, 1.18, 8.84);
      }
    } else if (prev) {
      this._replicaQ0.set(prev.qx, prev.qy, prev.qz, prev.qw);
      targetQ = this._replicaQ0;
      if (prev.px !== undefined) {
        targetP.set(prev.px, prev.py, prev.pz);
      } else {
        targetP.set(0.0, 1.18, 8.84);
      }
    } else {
      this._replicaQ0.set(buf[0].qx, buf[0].qy, buf[0].qz, buf[0].qw);
      targetQ = this._replicaQ0;
      if (buf[0].px !== undefined) {
        targetP.set(buf[0].px, buf[0].py, buf[0].pz);
      } else {
        targetP.set(0.0, 1.18, 8.84);
      }
    }

    // Apply smoothly (light slerp to avoid teleporting on sudden network bursts)
    this.batGroup.quaternion.slerp(targetQ, 0.25);
    this.batGroup.position.lerp(targetP, 0.25);
  }

  applyOpponentShot({ launchVelocity, launchPosition, spin, loft, power, playerId, timestamp, ballIndex }) {
    if (!this.isReplica) return;
    if (ballIndex !== undefined) {
      this.currentBallIndex = ballIndex;
    }
    /* Muted [BALL OWNER] log */

    if (!this.ball) return;
    // console.log(`[RECONSTRUCT] Applying shot hit by player: ${playerId} at timestamp ${timestamp}`);
    this.collisionDetected = true;
    this.playSound('hit');

    // Clear preview path
    if (this.previewPathMesh) {
      this.scene.remove(this.previewPathMesh);
      this.previewPathMesh = null;
    }

    this.currentBallGravity = this.gravity;
    this.hitPathPoints.push(this.ball.position.clone());

    // Position & velocity snap for opponent ball flight
    if (launchPosition) {
      this.ball.position.set(launchPosition.x, launchPosition.y, launchPosition.z);
    }
    if (launchVelocity) {
      this.ballVelocity.set(launchVelocity.x, launchVelocity.y, launchVelocity.z);
    }

    this.gameStatus = 'hit';
    
    // Limit camera shake to a subtle rumble
    this.screenShake = 0.02;
  }

  // ────────────────────────────────────────────────────────────────────────

  calibrate(alpha, beta, gamma) {
    if (alpha === null || beta === null || gamma === null ||
        isNaN(alpha) || isNaN(beta) || isNaN(gamma)) return;

    const rad = Math.PI / 180;
    const euler = new THREE.Euler(beta * rad, alpha * rad, -gamma * rad, 'YXZ');
    console.log('[ORIENTATION][calibrate] pre-setFromEuler', { alpha, beta, gamma, eulerOrder: euler.order, x: euler.x, y: euler.y, z: euler.z });
    const phoneQ = new THREE.Quaternion().setFromEuler(euler);
    console.log('[ORIENTATION][calibrate] post-setFromEuler quaternion', { qx: phoneQ.x, qy: phoneQ.y, qz: phoneQ.z, qw: phoneQ.w });

    this.calibrateWithQ(phoneQ);
    this.offsetAlpha = alpha;
  }

  updateOrientation(alpha, beta, gamma) {
    if (this.controlMode !== 'phone') return;

    if (alpha === null || beta === null || gamma === null ||
        isNaN(alpha) || isNaN(beta) || isNaN(gamma)) {
      return;
    }

    const rad = Math.PI / 180;
    const euler = new THREE.Euler(beta * rad, alpha * rad, -gamma * rad, 'YXZ');
    if (!this._orientDbgCount) this._orientDbgCount = 0;
    this._orientDbgCount++;
    if (this._orientDbgCount <= 5 || this._orientDbgCount % 300 === 0) {
      console.log('[ORIENTATION][updateOrientation] pre-setFromEuler', { alpha, beta, gamma, eulerOrder: euler.order, x: euler.x.toFixed(4), y: euler.y.toFixed(4), z: euler.z.toFixed(4), controlMode: this.controlMode });
    }
    const phoneQ = new THREE.Quaternion().setFromEuler(euler);
    if (this._orientDbgCount <= 5 || this._orientDbgCount % 300 === 0) {
      console.log('[ORIENTATION][updateOrientation] post-setFromEuler quaternion', { qx: phoneQ.x.toFixed(4), qy: phoneQ.y.toFixed(4), qz: phoneQ.z.toFixed(4), qw: phoneQ.w.toFixed(4) });
    }

    this.updateOrientationQ(phoneQ);
  }

  calibrateWithQ(phoneQ) {
    if (!phoneQ) return;
    
    // Apply 180 degree flip around local X axis (pitch) to map upright scanning phone pose to neutral playing pose
    const flipQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    this.phoneQCalib.copy(phoneQ).multiply(flipQ);
    
    this.offsetAlpha = 9999; // mark as calibrated with a dummy value
    debugLog(`Calibrated with relative Quaternion (vertically inverted). Anchor set.`);
  }

  updateOrientationQ(phoneQ, packetTimestamp) {
    if (packetTimestamp) {
      this.latestPacketTimestamp = packetTimestamp;
    }
    this.appliedCount = (this.appliedCount || 0) + 1;


    if (this.controlMode !== 'phone') {
      console.warn('[ORIENTATION][updateOrientationQ] BLOCKED — controlMode is not phone, it is:', this.controlMode);
      return;
    }

    if (!phoneQ || isNaN(phoneQ.x) || isNaN(phoneQ.y) || isNaN(phoneQ.z) || isNaN(phoneQ.w)) {
      console.warn('[ORIENTATION][updateOrientationQ] BLOCKED — phoneQ is null or NaN', phoneQ);
      return;
    }

    // First frame: silently calibrate and return.
    if (this.offsetAlpha === null) {
      this.calibrateWithQ(phoneQ);
      return;
    }

    if (!this.phoneQCalib) {
      this.phoneQCalib = phoneQ.clone();
    }

    // 1. Calculate relative rotation in the phone's local frame since calibration:
    // L_local = phoneQCalib^-1 * phoneQ
    const L_local = this.phoneQCalib.clone().invert().multiply(phoneQ);

    if (!isNaN(L_local.x) && !isNaN(L_local.y) && !isNaN(L_local.z) && !isNaN(L_local.w)) {
      // Align to bat's coordinate system:
      // Phone local X (pitch) -> Bat local X (pitch)
      // Phone local Z (twist/roll) -> Bat local Y (twist)
      // Phone local Y (yaw/swing) -> Bat local Z (yaw/swing, negated to preserve direction)
      const x_aligned = L_local.x;
      const y_aligned = L_local.z;
      const z_aligned = -L_local.y;

      const alignedQ = this._tmpQuat2.set(x_aligned, y_aligned, z_aligned, L_local.w).normalize();

      // Estimate angular velocity from consecutive raw sensor packets
      if (this.lastPacketTimestamp > 0 && packetTimestamp) {
        const packetDt = (packetTimestamp - this.lastPacketTimestamp) / 1000;
        if (packetDt > 0.002 && packetDt < 1.0) {
          // deltaQ = lastRawQ^-1 * alignedQ
          this._deltaQuat.copy(this.lastRawQ).invert().multiply(alignedQ);

          // Get axis-angle representing delta rotation
          let angle = 2 * Math.acos(Math.min(1, Math.max(-1, this._deltaQuat.w)));
          let denom = Math.sqrt(1 - this._deltaQuat.w * this._deltaQuat.w);
          if (denom > 0.0001) {
            this._axis.set(this._deltaQuat.x / denom, this._deltaQuat.y / denom, this._deltaQuat.z / denom);
            this._omega.copy(this._axis).multiplyScalar(angle / packetDt);
          } else {
            this._omega.set(0, 0, 0);
          }

          // Apply exponential smoothing: ω = lerp(previous ω, measured ω, 0.2)
          this.smoothedAngularVelocity.lerp(this._omega, 0.2);
          this.angularVelocity.copy(this._omega); // raw measured ω

          // Calculate prediction error (compare current alignedQ with prediction from last frame)
          if (this._predictedTargetQ && this.predictionHorizon > 0) {
            const errorAngle = alignedQ.angleTo(this._predictedTargetQ) * (180 / Math.PI); // degrees
            this.predictionCorrectionsCount++;
            this.predictionErrorSum += errorAngle;
            this.predictionErrorCount++;
            this.avgPredictionError = this.predictionErrorSum / this.predictionErrorCount;
            this.maxPredictionError = Math.max(this.maxPredictionError, errorAngle);
            
            // Rolling average of error
            this.rollingError = this.rollingError * 0.95 + errorAngle * 0.05;
          }
        }
      }

      // Reset / Update state
      this.rawTargetQ.copy(alignedQ);
      this.lastRawQ.copy(alignedQ);
      this.lastPacketTimestamp = packetTimestamp || Date.now();
      this.lastPacketReceiveTime = Date.now();

      // Update targetEuler for positional stance shifting
      this.targetEuler.setFromQuaternion(this.rawTargetQ, 'YXZ');
    }
  }

  // Pre-start the bowler run-up animation independently of the actual bowl params.
  // Call this when the countdown begins so the animation is in sync with the 3-2-1.
  startRunup() {
    if (this.ballInFlight || this.bowlerRunupActive) return;
    if (!this.bowlerGroup || this.gameMode === 'practice') return;

    this.bowlerRunupActive = true;
    this.bowlerRunupTime = 0.0;
    this.bowlerRunupParams = null; // params will be supplied later via bowl()
    this.bowlerRunupPreloaded = true; // flag: run-up was pre-triggered by countdown
    this.bowlerGroup.position.set(0, 0, -14.8);
    if (this.fakeBall) this.fakeBall.visible = true;
    this.onGameEvent('status', 'Bowler running in...');
  }

  bowl(speedParam, targetYParam, targetXParam, spinTypeParam = 'none', spinValParam = 0, lengthParam = 'random') {
    if (this.ballInFlight) return;

    // Reset flags for new delivery
    this.currentDeliveryEval = null;
    this.sweetSpotHistory = [];
    this.planeCrossedLogged = false;
    this.statsRecorded = false;

    // If run-up was pre-started by the countdown signal, store params and let the
    // animation finish naturally (it will call realBowl on completion).
    if (this.bowlerRunupActive && this.bowlerRunupPreloaded) {
      // Overwrite params so the right delivery is bowled when animation ends
      this.bowlerRunupParams = { speedParam, targetYParam, targetXParam, spinTypeParam, spinValParam, lengthParam };
      this.bowlerRunupPreloaded = false;
      return;
    }

    // Standard path: run-up hasn't started yet (manual/keyboard bowl)
    if (this.bowlerRunupActive) return;

    if (this.bowlerGroup && this.gameMode !== 'practice') {
      this.bowlerRunupActive = true;
      this.bowlerRunupTime = 0.0;
      this.bowlerRunupParams = { speedParam, targetYParam, targetXParam, spinTypeParam, spinValParam, lengthParam };
      this.bowlerRunupPreloaded = false;
      this.bowlerGroup.position.set(0, 0, -14.8);
      if (this.fakeBall) this.fakeBall.visible = true;
      this.onGameEvent('status', 'Bowler running in...');
      return;
    }

    this.realBowl(speedParam, targetYParam, targetXParam, spinTypeParam, spinValParam, lengthParam);
  }

  realBowl(speedParam, targetYParam, targetXParam, spinTypeParam = 'none', spinValParam = 0, lengthParam = 'random') {
    if (this.ballInFlight) return;

    // Reset collision state and compile delivery description
    this.planeCrossedLogged = false;
    this.worldContactNormal = null;
    this.worldContactPoint = null;

    // Freeze sweet spot world Z position on release
    if (this.batGroup && this.batFeelConfig) {
      const sweetSpotWorld = this.batGroup.localToWorld(this.batFeelConfig.idealContactPoint.clone());
      this.reactionTargetZ = sweetSpotWorld.z;
    } else {
      this.reactionTargetZ = 9.40; // fallback
    }

    this.compEntryVz = null;
    this.compExitVz = null;
    this.compSimulatedTime = 0.0;
    this.compOriginalSimulatedTime = 0.0;
    this.compMaxAdjustment = 1.0;

    let lineStr = "Middle stump";
    if (targetXParam > 0.45) lineStr = "Wide outside off";
    else if (targetXParam > 0.15) lineStr = "Outside off";
    else if (targetXParam < -0.45) lineStr = "Wide down leg";
    else if (targetXParam < -0.15) lineStr = "Leg stump";
    
    this.currentDeliveryLine = `${lineStr} (${Math.round(speedParam)} km/h)`;

    // Hide old contact debug visuals
    if (this.contactPointMesh) this.contactPointMesh.visible = false;
    if (this.normalArrow) this.normalArrow.visible = false;
    if (this.incomingArrow) this.incomingArrow.visible = false;
    if (this.outgoingArrow) this.outgoingArrow.visible = false;
    if (this.ballSweptPathLine) this.ballSweptPathLine.visible = false;
    // Unfreeze ball
    this.ballFrozen = false;

    // Clear preview path mesh and segments
    this.clearPreviewPath();

    // Clear previous Hawk-Eye meshes
    if (this.hawkEyeMeshes) {
      this.hawkEyeMeshes.forEach(mesh => this.scene.remove(mesh));
      this.hawkEyeMeshes = [];
    }

    // Clear previous meteor trail
    if (this.trailMeshes) {
      this.trailMeshes.forEach(mesh => { mesh.visible = false; });
    }
    this.trailHistory = [];

    this.deliveryPathPoints = [];
    this.hitPathPoints = [];

    this.lastLaunchVelocity = null;
    this.lastLaunchPosition = null;

    this.gameStatus = 'bowling';
    this.onGameEvent('status', 'Ball released...');

    this.ledMat.color.set('#22c55e');

    this.bowlerAnimTime = 0.0;
    if (this.fakeBall) this.fakeBall.visible = true;

     this.ballState = 'delivered';
     this.retrievingFielder = null;
      this.wicketType = null;
      this.lastDismissalType = null;
      if (this.batGroup) this.batGroup.visible = true;
      this.catchingFielder = null;

    // Reset fielders to initial positions for the new delivery
    if (this.fielders) {
      this.fielders.forEach(f => {
        f.state = 'idle';
        f.position.copy(f.initialPosition);
        f.leftLeg.rotation.x = 0;
        f.rightLeg.rotation.x = 0;
        f.leftArm.rotation.x = 0;
        if (f.isBowler) {
          f.rightArm.rotation.x = Math.PI * 0.8;
          f.mesh.rotation.set(0, 0, 0); // Face the batsman
        } else {
          f.rightArm.rotation.x = 0;
        }
      });
    }

    // Explicitly reset the bowler group position and leg/arm rotations on release
    if (this.bowlerGroup) {
      this.bowlerGroup.position.set(0, 0, -11.8);
      if (this.bowlerLeftLeg) this.bowlerLeftLeg.rotation.x = 0;
      if (this.bowlerRightLeg) this.bowlerRightLeg.rotation.x = 0;
      if (this.bowlerLeftArm) this.bowlerLeftArm.rotation.x = 0;
      if (this.bowlerShoulderPivot) this.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
    }

    this.removeBall();

    // Reuse pre-created geometry (avoids per-delivery vertex buffer allocation)
    this.ball = new THREE.Mesh(this.ballGeo, this.ballMaterial);
    this.ball.frustumCulled = false;
    
    // Add wireframe sphere helper for ball hitbox if debug is enabled
    if (this.collisionDebugConfig && this.collisionDebugConfig.enabled) {
      const ballColGeo = new THREE.SphereGeometry(0.048, 8, 8);
      const ballColEdges = new THREE.EdgesGeometry(ballColGeo);
      const ballColMat = new THREE.LineBasicMaterial({ color: 0x00ffff, linewidth: 1.5, depthTest: false });
      const ballColSkeleton = new THREE.LineSegments(ballColEdges, ballColMat);
      ballColSkeleton.renderOrder = 9999;
      this.ball.add(ballColSkeleton);
    }

    this.ball.position.set(0, 2.0, -11.2); // Released from top of realistic tripod machine
    this.ball.castShadow = false; // Disable sun/offset shadow casting on the ball
    this.scene.add(this.ball);

    // Initialize contact shadow mesh directly beneath the ball
    if (!this.ballShadow) {
      const shadowGeo = new THREE.RingGeometry(0, 0.08, 32);
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x050505,
        transparent: true,
        opacity: 0.0,
        depthWrite: false
      });
      this.ballShadow = new THREE.Mesh(shadowGeo, shadowMat);
      this.ballShadow.rotation.x = -Math.PI / 2;
    }
    this.ballShadow.position.set(0, 0.005, -11.2);
    this.ballShadow.material.opacity = 0;
    this.scene.add(this.ballShadow);

    // Seed the delivery path points with the initial position
    this.deliveryPathPoints.push(this.ball.position.clone());

    // Initial parameters from args
    let speed = speedParam !== undefined ? speedParam : 22.2;
    this.isFastDelivery = speed >= this.assistSpeedThreshold;
    this.currentAssistMultiplier = 1.0;
    let targetX = targetXParam !== undefined ? targetXParam : 0.0;
    let targetY = targetYParam !== undefined ? targetYParam : 0.65;
    let spinType = spinTypeParam;
    let spinVal = spinValParam;
    let length = lengthParam;

    const ballRadius = 0.048;
    let attempts = 0;
    let isValid = false;
    let vx = 0, vy = 0, vz = 0;
    let bounceZ = 2.0;

    while (!isValid && attempts < 25) {
      attempts++;
      
      // Determine pitching length target Z coordinates (release Z is -11.2, batsman crease is 8.84)
      if (length === 'short') {
        bounceZ = -2.5 + Math.random() * 2.0; // short bouncer
      } else if (length === 'good') {
        bounceZ = 1.0 + Math.random() * 2.5;  // good length
      } else if (length === 'full') {
        bounceZ = 4.5 + Math.random() * 2.0;  // full length
      } else if (length === 'yorker') {
        bounceZ = 7.2 + Math.random() * 0.8;  // yorker
      } else {
        bounceZ = 1.5 + Math.random() * 2.0;
      }

      vz = speed;
      const t1 = (bounceZ - (-11.2)) / speed;
      vy = (-(2.0 - ballRadius) + 0.5 * this.gravity * t1 * t1) / t1;

      let ax = 0;
      if (spinType === 'swing') {
        ax = spinVal;
      }
      vx = (targetX - 0.5 * ax * t1 * t1) / t1;

      // Run pre-simulation to check for dead-ball outcomes (bouncing off pitch or double-bounce before crease)
      let simPos = new THREE.Vector3(0, 2.0, -11.2);
      let simVel = new THREE.Vector3(vx, vy, vz);
      let simHasBounced = false;
      let simDead = false;
      const simDt = 0.01;

      for (let i = 0; i < 500; i++) {
        this._previewSpinType = spinType;
        this._previewSpinVal = spinVal;
        this._previewHasBounced = simHasBounced;
        this.integrateBallPhysics(simPos, simVel, simDt, true);

        if (simPos.y <= ballRadius && simVel.y < 0) {
          const onPitch = Math.abs(simPos.x) < 1.5 && Math.abs(simPos.z) < 11;
          if (!onPitch) {
            simDead = true;
            break;
          }

          if (simHasBounced) {
            if (simPos.z < 11.0) {
              simDead = true;
              break;
            }
          }

          this.handleBallBounce(simPos, simVel, targetY, bounceZ, true);
          simHasBounced = true;
        }

        if (simPos.z > 11.5) {
          break;
        }
      }

      if (!simDead) {
        isValid = true;
      } else {
        // Heal delivery: adjust parameters to avoid dead-ball
        if (length === 'short') {
          length = 'good';
        } else if (length === 'good') {
          length = 'full';
        }
        speed = Math.min(27.8, speed + 1.5); // speed up ball so it doesn't drop twice
        spinVal *= 0.8; // reduce swing/spin to avoid going off-pitch
        targetX *= 0.8; // move target closer to stumps
      }
    }

    // Assign final valid/healed properties
    this.targetY = targetY;
    this.ballVelocity.set(vx, vy, vz);
    this.currentBallGravity = this.gravity;
    this.spinType = spinType;
    this.spinVal = spinVal;

    // Run one final simulation pass to set the pitch marker visual
    let finalSimPos = new THREE.Vector3(0, 2.0, -11.2);
    let finalSimVel = new THREE.Vector3(vx, vy, vz);
    let foundBounce = false;
    const simDt = 0.01;
    for (let i = 0; i < 500; i++) {
      if (finalSimPos.y <= 0.048 && finalSimVel.y < 0) {
        if (this.pitchMarker) {
          this.pitchMarker.position.set(finalSimPos.x, 0.005, finalSimPos.z);
          this.pitchMarker.visible = true;
          this.pitchMarker.material.opacity = 0.7;
        }
        foundBounce = true;
        break;
      }

      if (spinType === 'swing') {
        finalSimVel.x += spinVal * simDt;
      }
      finalSimVel.y -= this.gravity * simDt;
      finalSimVel.multiplyScalar(1 - 0.12 * simDt);
      finalSimPos.addScaledVector(finalSimVel, simDt);
    }

    if (!foundBounce && this.pitchMarker) {
      this.pitchMarker.visible = false;
    }

    // Regenerate preview trajectory with the final resolved parameters so it stays visible during flight
    this.predictTrajectory(vx, vy, vz, targetY, bounceZ);

    this.ballInFlight = true;
    this.ballFlightTime = 0;
    this.ballHasBounced = false;
    this.postStrikeBounced = false;
    this.postStrikeBouncedThisFrame = false;
    this.collisionDetected = false;
    this.ballFrozen = false;
    this.prevBallPos = this.ball.position.clone();

    this.bailsFlying = false;
    this.bail1.position.set(-0.05, 0.718, 11.01);
    this.bail1.rotation.set(0, 0, Math.PI / 2);
    this.bail1.matrixAutoUpdate = false;
    this.bail1.updateMatrix();
    this.bail2.position.set(0.05, 0.718, 11.01);
    this.bail2.rotation.set(0, 0, Math.PI / 2);
    this.bail2.matrixAutoUpdate = false;
    this.bail2.updateMatrix();

    this.balls += 1;
    this.onGameEvent('balls', this.balls);
    this.onGameEvent('hit-speed', (speed * 3.6).toFixed(1) + ' km/h');
  }

  playSound(type, volume = 1.0) {
    if (type === 'hit') {
      soundManager.playBat();
      return;
    }
    if (type === 'bounce') {
      soundManager.playBall(volume);
      return;
    }
    if (type === 'wicket' || type === 'wickets') {
      soundManager.playWicket(volume);
      return;
    }

    if (!this.audioCtx) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start();
      osc.stop(this.audioCtx.currentTime + 0.05);
    } catch (e) {}
  }

  triggerCosmeticOutcome(lastBallOutcome) {
    if (!lastBallOutcome) return;
    const { runs, wicket, outcomeType, dismissalType } = lastBallOutcome;

    // 1. Update LED color mat
    if (wicket) {
      this.ledMat.color.set('#ef4444');
    } else if (outcomeType === 'SIX' || outcomeType === 'FOUR') {
      this.ledMat.color.set('#22c55e');
    } else {
      this.ledMat.color.set('#eab308');
    }

    // 2. Set game status & wicket parameters
    if (wicket) {
      this.gameStatus = 'wicket';
      this.wicketType = dismissalType || 'bowled';
      
      if (dismissalType === 'bowled') {
        if (!this.bailsFlying) {
          this.bailsFlying = true;
          this.bail1Vel.set(-1.2 - Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
          this.bail2Vel.set(1.2 + Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
        }
        if (this.batGroup) this.batGroup.visible = false;
      }
    } else {
      if (outcomeType === 'SIX') {
        this.gameStatus = 'six';
      } else if (outcomeType === 'FOUR') {
        this.gameStatus = 'boundary';
      } else if (outcomeType === 'DOT') {
        this.gameStatus = 'missed';
      } else {
        this.gameStatus = 'completed';
      }
    }

    // 3. Update runsLog for local display
    const runsLogValue = wicket ? 'W' : runs;
    if (this.runsLog.length <= this.ballsCount - 1) {
      this.runsLog.push(runsLogValue);
    } else {
      this.runsLog[this.runsLog.length - 1] = runsLogValue;
    }

    // 4. Update Jumbotron
    this.updateJumbotron();
  }

  prepareForNewBall() {
    this.wicketType = null;
    this.lastDismissalType = null;
    this.catchingFielder = null;
    this.retrievingFielder = null;
    this.ledMat.color.set('#22c55e');

    // Reset bails position and rotation
    this.bailsFlying = false;
    if (this.bail1 && this.bail2) {
      this.bail1.position.set(-0.05, 0.718, 11.01);
      this.bail1.rotation.set(0, 0, Math.PI / 2);
      this.bail1.matrixAutoUpdate = false;
      this.bail1.updateMatrix();
      this.bail2.position.set(0.05, 0.718, 11.01);
      this.bail2.rotation.set(0, 0, Math.PI / 2);
      this.bail2.matrixAutoUpdate = false;
      this.bail2.updateMatrix();
    }

    // Reset fielders to initial positions
    if (this.fielders) {
      this.fielders.forEach(f => {
        f.state = 'idle';
        f.position.copy(f.initialPosition);
        f.leftLeg.rotation.x = 0;
        f.rightLeg.rotation.x = 0;
        f.leftArm.rotation.x = 0;
        if (f.isBowler) {
          f.rightArm.rotation.x = Math.PI * 0.8;
          f.mesh.rotation.set(0, 0, 0); // Face the batsman
        } else {
          f.rightArm.rotation.x = 0;
        }
      });
    }

    // Explicitly reset the bowler group position and leg/arm rotations
    if (this.bowlerGroup) {
      this.bowlerGroup.position.set(0, 0, -11.8);
      if (this.bowlerLeftLeg) this.bowlerLeftLeg.rotation.x = 0;
      if (this.bowlerRightLeg) this.bowlerRightLeg.rotation.x = 0;
      if (this.bowlerLeftArm) this.bowlerLeftArm.rotation.x = 0;
      if (this.bowlerShoulderPivot) this.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
    }

    this.removeBall();

    if (this.pitchMarker) {
      this.pitchMarker.visible = false;
    }

    // Clear preview path mesh
    if (this.previewPathMesh) {
      this.scene.remove(this.previewPathMesh);
      this.previewPathMesh = null;
    }

    // Clear previous Hawk-Eye meshes
    if (this.hawkEyeMeshes) {
      this.hawkEyeMeshes.forEach(mesh => this.scene.remove(mesh));
      this.hawkEyeMeshes = [];
    }

    // Clear previous meteor trail
    if (this.trailMeshes) {
      this.trailMeshes.forEach(mesh => { mesh.visible = false; });
    }
    this.trailHistory = [];

    this.deliveryPathPoints = [];
    this.hitPathPoints = [];

    this.lastLaunchVelocity = null;
    this.lastLaunchPosition = null;
    this.ballMaxHeight = 0;

    this.updateJumbotron(true);
  }

  applyOpponentCatch(catchFielderId, catchPosition) {
    if (!this.isReplica) return;

    // 1. Stop any active replay physics.
    this.ballInFlight = false;
    this.ballVelocity.set(0, 0, 0);

    // 2. Find the fielder by catchFielderId (name). Fallback to nearest if not found.
    let fielder = null;
    if (this.fielders && this.fielders.length > 0) {
      if (catchFielderId) {
        fielder = this.fielders.find(f => f.name === catchFielderId);
      }
      if (!fielder && catchPosition) {
        let minDist = Infinity;
        const targetVec = new THREE.Vector3(catchPosition.x, catchPosition.y, catchPosition.z);
        for (const f of this.fielders) {
          const dist = f.position.distanceTo(targetVec);
          if (dist < minDist) {
            minDist = dist;
            fielder = f;
          }
        }
      }
    }

    // 3. Snap replay ball to that fielder.
    if (fielder && this.ball) {
      // 4. Play catch animation (set celebrating state)
      fielder.state = 'celebrating';
      
      const dirToPitch = new THREE.Vector3(0, 0, 8.84).sub(fielder.position).normalize();
      this.ball.position.copy(fielder.position).addScaledVector(dirToPitch, 0.28);
      this.ball.position.y = 1.55; // Place at hands level
      this.catchingFielder = fielder;
    }

    // 5. Play catch sound.
    this.playSound('bounce');

    // 6. Trigger wicket sound.
    this.playSound('wicket');

    // 7. Show: CAUGHT!
    this.onGameEvent('status', `CAUGHT OUT! (${fielder ? fielder.name : ''})`);

    // 8. Update visual state only.
    this.gameStatus = 'wicket';
    this.wicketType = 'caught';
    this.lastDismissalType = 'caught';
    this.ledMat.color.set('#ef4444');

    const runsLogValue = 'W';
    if (this.runsLog.length <= this.ballsCount - 1) {
      this.runsLog.push(runsLogValue);
    } else {
      this.runsLog[this.runsLog.length - 1] = runsLogValue;
    }

    this.updateJumbotron();
  }

  _isValidVector3(v) {
    return v && !isNaN(v.x) && !isNaN(v.y) && !isNaN(v.z);
  }

  _safeSetArrowDirection(arrow, dir) {
    if (!arrow || !dir || isNaN(dir.x) || isNaN(dir.y) || isNaN(dir.z)) return;
    const len = dir.length();
    if (len > 0.0001) {
      const normalizedDir = dir.clone().divideScalar(len);
      arrow.setDirection(normalizedDir);
    }
  }

  _getDistanceToBatLocal(P) {
    let xHalf = 0.0925; // Rendered blade half-width is 0.0625 + 30mm tolerance (wider hitbox)
    const yMin = -0.95;   // Extended tip slightly lower
    const yMax = -0.10;   // Extended shoulder slightly higher
    let zHalf = 0.035;  // Slightly thicker (from 0.029 to 0.035) for better contact reliability

    if (this.controlMode === 'mouse') {
      xHalf = 0.16; // Expand horizontal hit window for mouse
      zHalf = 0.14; // Expand contact depth/timing window for mouse (total 28cm thickness)
    }

    // Closest point on the AABB to P
    const cx = Math.max(-xHalf, Math.min(xHalf, P.x));
    const cy = Math.max(yMin, Math.min(yMax, P.y));
    const cz = Math.max(-zHalf, Math.min(zHalf, P.z));

    const dx = P.x - cx;
    const dy = P.y - cy;
    const dz = P.z - cz;

    return {
      distance: Math.sqrt(dx * dx + dy * dy + dz * dz),
      closestLocal: new THREE.Vector3(cx, cy, cz)
    };
  }

  checkCollisions(dt) {
    if (this.isReplica) return;
    if (!this.ball || !this.ballInFlight || this.collisionDetected) return;

    const pPrev = this.batGroup.worldToLocal(this.prevBallPos.clone());
    const pCurr = this.batGroup.worldToLocal(this.ball.position.clone());
    const rBall = 0.048; // ball radius

    // Update ball swept line helper geometry if debug mode is active
    if (this.collisionDebugConfig && this.collisionDebugConfig.enabled) {
      this.ballSweptPathLine.geometry.setFromPoints([this.prevBallPos.clone(), this.ball.position.clone()]);
      this.ballSweptPathLine.visible = true;
    }

    // 1. Calculate minimum distance to sweet spot (local (0, -0.59, 0)) along the swept path
    const Q = this.batFeelConfig.idealContactPoint;
    const D = pCurr.clone().sub(pPrev);
    const lenSq = D.lengthSq();
    let tIdeal = 0.0;
    if (lenSq > 0.0001) {
      tIdeal = Math.max(0.0, Math.min(1.0, Q.clone().sub(pPrev).dot(D) / lenSq));
    }
    const closestPointOnSegment = pPrev.clone().lerp(pCurr, tIdeal);
    const minDistanceToSweetSpot = closestPointOnSegment.distanceTo(Q);

    // 2. Calculate minimum distance from the ball trajectory to the OBB collision volume
    let minDistanceToOBB = Infinity;
    for (let step = 0; step <= 20; step++) {
      const t = step / 20;
      const p = pPrev.clone().lerp(pCurr, t);
      const dist = this._getDistanceToBatLocal(p).distance;
      if (dist < minDistanceToOBB) {
        minDistanceToOBB = dist;
      }
    }

    // 3. Continuous Collision Detection (CCD) bisection search
    let hitDetected = false;
    let intersectT = 1.0;
    let localContactPoint = null;
    let localContactNormal = null;

    const numSamples = 11;
    for (let i = 0; i < numSamples; i++) {
      const t = i / (numSamples - 1);
      const p = pPrev.clone().lerp(pCurr, t);
      const res = this._getDistanceToBatLocal(p);
      if (res.distance <= rBall) {
        hitDetected = true;
        
        // Find exact TOI using bisection search
        let tMin = 0.0;
        let tMax = t;
        for (let step = 0; step < 12; step++) {
          const tMid = (tMin + tMax) * 0.5;
          const pMid = pPrev.clone().lerp(pCurr, tMid);
          const resMid = this._getDistanceToBatLocal(pMid);
          if (resMid.distance <= rBall) {
            tMax = tMid;
          } else {
            tMin = tMid;
          }
        }
        intersectT = tMax;
        const pMid = pPrev.clone().lerp(pCurr, intersectT);
        const resMid = this._getDistanceToBatLocal(pMid);
        localContactPoint = resMid.closestLocal.clone();
        const normalDir = pMid.clone().sub(localContactPoint);
        const normalDirLen = normalDir.length();
        if (normalDirLen > 0.0001) {
          localContactNormal = normalDir.divideScalar(normalDirLen);
        } else {
          localContactNormal = new THREE.Vector3(0, 0, 1);
        }
        break;
      }
    }

    // 4. Log Rejection / Miss on Z-plane crossing
    let planeCrossed = false;
    let pInt = null;
    if ((pPrev.z >= 0 && pCurr.z <= 0) || (pPrev.z <= 0 && pCurr.z >= 0)) {
      const denom = pPrev.z - pCurr.z;
      if (Math.abs(denom) > 0.0001) {
        const tPlane = pPrev.z / denom;
        if (tPlane >= 0 && tPlane <= 1) {
          pInt = pPrev.clone().lerp(pCurr, tPlane);
          planeCrossed = true;
        }
      }
    }

    if (planeCrossed && !hitDetected && !this.collisionDetected && !this.planeCrossedLogged) {
      this.planeCrossedLogged = true;
      this.missCounter = (this.missCounter || 0) + 1;
      
      const euler = new THREE.Euler().setFromQuaternion(this.batGroup.quaternion, 'YXZ');
      const faceAngleDeg = Math.round(euler.y * 180 / Math.PI);
      const batNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();

      console.log(`%c=== MISS #${this.missCounter} ===`, "color: #ef4444; font-weight: bold; font-size: 11px;");
      console.log(`Minimum distance ball -> sweet spot: ${(minDistanceToSweetSpot * 100).toFixed(1)} cm`);
      console.log(`Minimum distance ball -> collision volume: ${(minDistanceToOBB * 100).toFixed(1)} cm`);
      console.log(`Swing speed: ${this.swingSpeed.toFixed(2)}`);
      console.log(`Face angle: ${faceAngleDeg}°`);
      console.log(`Bat normal: (${batNormal.x.toFixed(3)}, ${batNormal.y.toFixed(3)}, ${batNormal.z.toFixed(3)})`);
      console.log(`Delivery: ${this.currentDeliveryLine || 'Practice delivery'}`);
      console.log(`Reason: Outside collision bounds`);
      console.log("=====================");

      this.recordGameplayStats({
        contactScore: 0,
        assistWeight: 0,
        physicalAssistCm: 0,
        swingSpeed: this.swingSpeed,
        batFaceScore: 0,
        directionScore: 0,
        distanceScore: 0,
        runs: 0,
        wicket: true,
        timingMessage: 'Missed'
      });
    }

    // 5. Strike Physics Resolution
    let isPrevInside = false;
    let isCurrInside = false;
    let isPlaneCrossing = false;

    if (hitDetected) {
      isPlaneCrossing = true;

      // Transform normal and point to world coordinates
      const rawWorldNormal = localContactNormal.clone().applyQuaternion(this.batGroup.quaternion).normalize();
      if (rawWorldNormal.dot(this.ballVelocity) > 0) {
        rawWorldNormal.negate();
      }
      const rawWorldPoint = this.batGroup.localToWorld(localContactPoint.clone());

      if (this._isValidVector3(rawWorldNormal) && this._isValidVector3(rawWorldPoint)) {
        this.worldContactNormal = rawWorldNormal;
        this.worldContactPoint = rawWorldPoint;
      } else {
        this.worldContactNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
        if (this.worldContactNormal.dot(this.ballVelocity) > 0) {
          this.worldContactNormal.negate();
        }
        this.worldContactPoint = this.batGroup.localToWorld(new THREE.Vector3(0, -0.54, 0)); // fallback to center
      }

      let ballLocal = localContactPoint;
      const actualBallLocal = ballLocal.clone();
      const cfg = this.batFeelConfig;

      // Calculate connection metrics
      const ideal = cfg.idealContactPoint;
      const dist = Math.sqrt(ballLocal.x * ballLocal.x + (ballLocal.y - ideal.y) * (ballLocal.y - ideal.y));
      const distanceScore = Math.max(0, Math.min(1.0, 1.0 - (dist / cfg.assistRadius)));
      const scoresBreakdown = { distance: distanceScore, swing: 0, direction: 0, batFace: 0 };

      let effectiveSwingSpeed = this.swingSpeed;
      // Backswing & Arc Length Multiplier: rewards longer preparation swings over small wiggles
      const rawArc = this.swingArcAccumulator || 0;
      // Arc multiplier ranges from 0.45x (small twitch/wiggle) to 1.25x (full backswing & swing arc)
      const arcMultiplier = Math.max(0.45, Math.min(1.25, 0.45 + (rawArc / 0.75) * 0.80));

      if (this.controlMode === 'mouse') {
        effectiveSwingSpeed = this.swingSpeed * 0.50 * arcMultiplier;
      } else {
        effectiveSwingSpeed = this.swingSpeed * arcMultiplier;
      }
      const swingScore = Math.max(0, Math.min(1.0, (effectiveSwingSpeed - 1.2) / 2.8));
      scoresBreakdown.swing = swingScore;

      const ballVelNorm = this.ballVelocity.clone().normalize();
      const directionScore = Math.max(0, -ballVelNorm.dot(this.worldContactNormal));
      scoresBreakdown.direction = directionScore;

      const batFaceScore = Math.max(0, Math.min(1.0, 1.0 - Math.abs(this.worldContactNormal.x)));
      scoresBreakdown.batFace = batFaceScore;

      const w = cfg.contactWeights;
      const contactScore = w.distance * distanceScore + w.swing * swingScore + w.direction * directionScore + w.batFace * batFaceScore;
      let assistWeight = 0;
      let physicalAssistCm = 0;

      // Disable assist/nudge displacement cleanly
      let adjustedBallLocal = ballLocal.clone();

      this.hitCounter = (this.hitCounter || 0) + 1;
      const euler = new THREE.Euler().setFromQuaternion(this.batGroup.quaternion, 'YXZ');
      const faceAngleDeg = Math.round(euler.y * 180 / Math.PI);

      console.log(`%c=== HIT #${this.hitCounter} ===`, "color: #10b981; font-weight: bold; font-size: 11px;");
      console.log(`Contact Point (local): (${localContactPoint.x.toFixed(3)}, ${localContactPoint.y.toFixed(3)}, ${localContactPoint.z.toFixed(3)})`);
      console.log(`Contact Normal (world): (${this.worldContactNormal.x.toFixed(3)}, ${this.worldContactNormal.y.toFixed(3)}, ${this.worldContactNormal.z.toFixed(3)})`);
      console.log(`Swing speed: ${this.swingSpeed.toFixed(2)}`);
      console.log(`Face angle: ${faceAngleDeg}°`);
      console.log(`Delivery: ${this.currentDeliveryLine || 'Practice delivery'}`);
      console.log("====================");

      // Pre-populate stats payload (will be finalized when the ball stops)
      this.currentDeliveryEval = {
        contactScore,
        assistWeight: 0,
        physicalAssistCm: 0,
        swingSpeed: this.swingSpeed,
        batFaceScore: scoresBreakdown.batFace,
        directionScore: scoresBreakdown.direction,
        distanceScore: scoresBreakdown.distance
      };

      ballLocal = adjustedBallLocal;

      /* Muted [BALL OWNER] log */
      
      this.collisionDetected = true;
      this.playSound('hit');
      this.onGameEvent('haptic', 'hit');
      
      this.clearPreviewPath();
      
      this.currentBallGravity = 17.0; // Set gravity to 17.0 after hit as requested
      this.hitPathPoints.push(this.ball.position.clone());



      const batNormal = this.worldContactNormal || new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
      const incomingVel = this.ballVelocity.clone();
      
      // Ensure the bat normal points against the incoming ball velocity for symmetrical front/back faces
      if (incomingVel.dot(batNormal) > 0) {
        batNormal.negate();
      }

      // Snap ball world position to exact contact point (offset by normal to prevent penetration)
      const hitWorldPos = this.batGroup.localToWorld(ballLocal.clone());
      this.ball.position.copy(hitWorldPos);
      const ballRadius = 0.048;
      this.ball.position.addScaledVector(batNormal, ballRadius);
      
      const loftFactor = Math.max(-0.2, Math.min(1.2, batNormal.y * 2.5));

      const distX = Math.abs(ballLocal.x);
      const distY = ballLocal.y; // note: y ranges from 0.0 to -1.0
      
      const incomingSpeed = this.ballVelocity.length();
      const speedRatio = Math.max(0.3, Math.min(1.0, incomingSpeed / 32.0));
      
      // Classify the hit zone based on ballLocal position
      let hitZone = 'decent'; // default
      let connectionQuality = 0.8;
      let powerScale = 1.0;
      let lateralDeflection = 0.0;
      let timingMsg = 'Decent Connection';
      
      const isEdge = distX > 0.0625; // Edge zone near sides of visual blade (width 0.125, half-width 0.0625)
      const isTop = distY > -0.24; // Handle or top/shoulder of the blade (above -0.24)
      const isSweetSpot = !isEdge && (distY <= -0.46 && distY >= -0.72) && distX < 0.041;

      if (isEdge) {
        hitZone = 'edge';
        connectionQuality = 0.2 + 0.3 * (1.0 - Math.min(1.0, (distX - 0.0625) / 0.076)); // poor quality
        powerScale = 0.35; // edge reduces power significantly
        
        // Deflect the ball left or right based on which edge was hit, scaled by speed ratio
        const edgeSide = ballLocal.x > 0 ? 1.0 : -1.0;
        lateralDeflection = edgeSide * (4.0 + Math.random() * 8.0) * speedRatio;
        
        timingMsg = Math.random() > 0.5 ? 'Thick Edge!' : 'Thin Edge!';
      } else if (isTop) {
        hitZone = 'top';
        const topFactor = Math.max(0, Math.min(1.0, (distY - (-0.44)) / ((0.01) - (-0.44)))); // 0.0 to 1.0
        connectionQuality = 0.4 + 0.2 * topFactor;
        powerScale = 0.50; // top of the blade has 50% power
        timingMsg = 'Off the Toe/Top';
      } else if (isSweetSpot) {
        hitZone = 'sweet';
        const xFactor = Math.max(0, 1.0 - (distX / 0.20));
        const yDistFromSweetCenter = Math.abs(distY - (-0.59)); // center of sweet spot is at y=-0.59
        const yFactor = Math.max(0, 1.0 - (yDistFromSweetCenter / 0.40));
        connectionQuality = 0.9 + 0.1 * (xFactor * yFactor);
        
        // Relate sweet spot powerScale to swing speed: if not swung, no sweet spot multiplier boost.
        const sweetSpotSwingFactor = Math.max(0.0, Math.min(1.0, (effectiveSwingSpeed - 1.0) / 3.0));
        powerScale = 1.0 + 0.25 * sweetSpotSwingFactor;
        
        timingMsg = 'Sweet Spot!';
      } else {
        // Standard decent hit
        const xFactor = Math.max(0, 1.0 - (distX / 0.25));
        const distYFromCenter = Math.abs(distY - (-0.59));
        const yFactor = Math.max(0, 1.0 - (distYFromCenter / 0.60));
        connectionQuality = 0.6 + 0.3 * (xFactor * yFactor);
        powerScale = 0.90;
        timingMsg = 'Decent Connection';
      }

      // Binomial distribution simulation (sum of 6 coin tosses)
      let binomialSum = 0;
      for (let i = 0; i < 6; i++) {
        if (Math.random() > 0.5) binomialSum++;
      }
      const binomialNoise = (binomialSum - 3) / 6; // range [-0.5, 0.5], peaking at 0

      // Combine connectionQuality (70% weight) and binomial luck (30% weight)
      const hitValue = connectionQuality * 0.7 + (binomialNoise + 0.5) * 0.3;
      
      // Calculate continuous timing multiplier on a quadratic curve
      let timingMultiplier = 1.1 + 0.3 * Math.pow(hitValue, 2.0);
      
      // Determine timing HUD message based on resulting multiplier (made harder/rarer)
      if (timingMultiplier >= 1.37) {
        timingMsg = 'Sweet Spot!';
      } else if (timingMultiplier >= 1.28) {
        timingMsg = 'Decent Connection';
      } else {
        timingMsg = 'Leading Edge!';
      }

      if (this.onGameEvent) {
        // Calculate timingOffset directly from connectionQuality error so it matches gameplay runs/speed
        const timingOffsetValue = (1.0 - connectionQuality) * (ballLocal.z > 0 ? 0.15 : -0.15);
        this.onGameEvent('shot-timing', {
          timingMsg,
          connectionQuality,
          timingOffset: timingOffsetValue,
          timingMultiplier
        });
      }

      // Clamp swing power to realistic levels (8 m/s to 22 m/s)
      const normalizedSwing = Math.min(1.0, this.swingSpeed / 8.0); 
      const basePushSpeed = 8.0 + normalizedSwing * 14.0; 
      
      // Scaling swing push speed by timing-based multiplier and overall swing speed multiplier
      // If timing is exceptional ("Sweet Spot!"), use a 1.32 multiplier; otherwise use the standard 1.05 multiplier.
      let speedMult = (timingMultiplier >= 1.37) ? 1.32 : this.swingSpeedMultiplier;
      if (this.controlMode === 'mouse') {
        speedMult *= 1.50; // Increased mouse speed boost from 1.20 to 1.50 to make boundaries more reachable
      }
      const swingPushSpeed = basePushSpeed * timingMultiplier * speedMult;
      const swingPush = batNormal.clone().multiplyScalar(swingPushSpeed);

      const reflectedVel = incomingVel.clone().reflect(batNormal).multiplyScalar(0.25);
      
      let finalVel = reflectedVel.add(swingPush).multiplyScalar(0.99); // Increased power imparted by 10% (0.90 * 1.1 = 0.99)
      
      // Classifications (Lowered speed thresholds for mouse play to make Sixes achievable)
      const wellSwungThreshold = this.controlMode === 'mouse' ? 3.0 : 4.75;
      const veryWellSwungThreshold = this.controlMode === 'mouse' ? 4.0 : 5.9;
      const perfectMiddleThreshold = this.controlMode === 'mouse' ? 2.2 : 3.5;

      const isWellSwung = effectiveSwingSpeed >= wellSwungThreshold;
      const isMediumSwing = effectiveSwingSpeed >= (wellSwungThreshold * 0.5) && effectiveSwingSpeed < wellSwungThreshold;
      const isVeryWellSwung = effectiveSwingSpeed >= veryWellSwungThreshold;
      const isSuperSweet = hitZone === 'sweet' && distX < 0.032 && distY <= -0.40 && distY >= -0.58;
      const isPerfectMiddle = hitZone === 'sweet' && distX < 0.022 && distY <= -0.43 && distY >= -0.55;
      
      const isSix = (isVeryWellSwung && isSuperSweet) || (isPerfectMiddle && effectiveSwingSpeed >= perfectMiddleThreshold) || (isWellSwung && hitZone === 'sweet');

      if (hitZone === 'edge') {
        const edgeSide = ballLocal.x > 0 ? 1.0 : -1.0;
        const batSide = new THREE.Vector3(1, 0, 0).applyQuaternion(this.batGroup.quaternion).normalize();
        
        // Determine edge thickness (distX ranges from 0.054 to 0.12)
        // Near 0.054 is thick, near 0.12 is thin
        const edgeThickness = Math.max(0.0, Math.min(1.0, (0.12 - distX) / 0.066)); 
        
        // Soft or hard swing impact
        const swingImpact = Math.max(0.1, Math.min(1.5, effectiveSwingSpeed / 4.0));
        
        // Local contact normal of the edge (blend of batNormal and batSide)
        const sideBlend = 0.15 + (1.0 - edgeThickness) * 0.45; // 0.15 (thick) to 0.60 (thin)
        const edgeNormal = new THREE.Vector3()
          .addScaledVector(batNormal, 1.0 - sideBlend)
          .addScaledVector(batSide, edgeSide * sideBlend)
          .normalize();
        
        // Deflection logic for Caught Behind edges
        const stationaryFactor = Math.max(0.0, 1.0 - (effectiveSwingSpeed / 3.0));
        const deflectionWeight = stationaryFactor * (1.0 - edgeThickness * 0.5); 
        
        // 1. Standard Reflection (pushing the ball away, used heavily if swinging actively)
        const reflected = incomingVel.clone().reflect(edgeNormal).multiplyScalar(0.30);
        const pushEfficiency = 0.15 + edgeThickness * 0.45; 
        const edgeSwingPush = edgeNormal.clone().multiplyScalar(swingPushSpeed * pushEfficiency * (1.0 - deflectionWeight));
        const standardVel = reflected.add(edgeSwingPush);
        standardVel.y += (0.4 + edgeThickness * 1.2) * swingImpact * Math.max(0.1, 1.0 + loftFactor);
        
        // 2. Deflection (glancing off the edge, maintaining forward momentum to the keeper)
        const deflectionVel = incomingVel.clone();
        deflectionVel.x += edgeSide * 3.0 * (1.0 - edgeThickness); // Mild lateral deflection
        deflectionVel.y += 1.5 + (1.0 - edgeThickness) * 2.0; // Slight upward bounce so the keeper can catch it
        deflectionVel.z *= 0.85; // Continues backwards towards the keeper
        
        // Blend standard reflection and deflection
        finalVel.copy(standardVel).lerp(deflectionVel, deflectionWeight);
        
        // Deduct some energy due to off-center contact
        finalVel.multiplyScalar(0.85);
        
        // Safety limits to prevent anomalous behavior
        if (finalVel.length() > 0.0001) {
          finalVel.setLength(Math.max(4.0, Math.min(28.0, finalVel.length())));
        }
        
        if (deflectionWeight > 0.6) {
          timingMsg = 'Snick! Edged behind!';
        } else {
          timingMsg = edgeThickness > 0.6 ? 'Thick Edge!' : 'Thin Edge!';
        }
      } else if (hitZone === 'top') {
        finalVel.x += (Math.random() - 0.5) * 3.0;
        finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
        finalVel.z *= 0.70;
      } else if (isVeryWellSwung && isSuperSweet) {
        // MONSTER SIX! Ball flies extremely high and far
        if (this.controlMode === 'phone') {
          if (loftFactor < 0.15) {
            timingMsg = 'Bullet Ground Drive! FOUR!';
            const speed = Math.max(15.0, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          } else if (loftFactor >= 0.35) {
            timingMsg = 'MONSTER SIX! Out of the park!';
            // TIER C: Out of the Stadium
            finalVel.y = Math.max(8.5, finalVel.y);
            finalVel.setLength(Math.max(17.5, finalVel.length()));
          } else {
            timingMsg = 'Flat Bullet Tracer! Line Drive!';
            const speed = Math.max(15.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          }
        } else {
          timingMsg = 'MONSTER SIX! Out of the park!';
          // TIER C (Mouse fallback - Boosted Vertical)
          finalVel.y = Math.max(14.5, finalVel.y);
          finalVel.setLength(Math.max(24.0, finalVel.length()));
        }
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) {
        // Perfectly Middled! SIX!
        if (this.controlMode === 'phone') {
          if (loftFactor < 0.15) {
            timingMsg = 'Middled Ground Drive! FOUR!';
            const speed = Math.max(13.0, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          } else if (loftFactor >= 0.35) {
            timingMsg = 'Perfectly Middled! SIX!';
            // TIER B: Mid-Stands
            finalVel.y = Math.max(5.5, finalVel.y);
            finalVel.setLength(Math.max(13.5, finalVel.length()));
          } else {
            timingMsg = 'Flat Tracer Line Drive!';
            const speed = Math.max(13.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          }
        } else {
          timingMsg = 'Perfectly Middled! SIX!';
          // TIER B (Mouse fallback - Boosted Vertical)
          finalVel.y = Math.max(11.5, finalVel.y);
          finalVel.setLength(Math.max(19.0, finalVel.length()));
        }
      } else if (isWellSwung && hitZone === 'sweet') {
        // Guarantee SIX
        if (this.controlMode === 'phone') {
          if (loftFactor < 0.15) {
            timingMsg = 'Sweet Spot Ground Drive! FOUR!';
            const speed = Math.max(11.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          } else if (loftFactor >= 0.35) {
            timingMsg = 'Sweet Spot! SIX!';
            // TIER A: Lower Stands / Rope Skimmer
            finalVel.y = Math.max(4.2, finalVel.y);
            finalVel.setLength(Math.max(11.5, finalVel.length()));
          } else {
            timingMsg = 'Low Sweet Spot Drive!';
            const speed = Math.max(12.0, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          }
        } else {
          timingMsg = 'Sweet Spot! SIX!';
          // TIER A (Mouse fallback - Boosted Vertical)
          finalVel.y = Math.max(9.0, finalVel.y);
          finalVel.setLength(Math.max(16.0, finalVel.length()));
        }
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        if (this.controlMode === 'phone') {
          if (loftFactor < 0.15) {
            timingMsg = 'Middled Ground Drive! FOUR!';
            const speed = Math.max(9.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
            finalVel.y = -1.0;
          } else if (loftFactor >= 0.35) {
            timingMsg = 'Middled for Four! High Chip!';
            const speed = Math.max(9.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
            finalVel.y = Math.max(3.0, finalVel.y);
          } else {
            timingMsg = 'Infield Chip / Line Drive!';
            const speed = Math.max(9.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          }
        } else {
          timingMsg = 'Middled for Four!';
          const speed = Math.max(9.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(1.5, Math.min(4.5, finalVel.y)); // modest loft
        }
      } else if (connectionQuality < 0.6 || effectiveSwingSpeed < 3.24) {
        const penalty = (1.0 - connectionQuality);
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
        finalVel.z *= (0.45 + 0.55 * connectionQuality); // Less sticky/reduced decay for slow/poor connections
      }

      // ── Physics-Based Composite Launch Angle System ──
      // Combines 5 physical factors: Backswing, Bat Pitch, Contact Height below ball, Upward Follow-Through, and Power.
      if (this.controlMode === 'mouse' && hitZone !== 'edge') {
        // 1. Backswing Arc Contribution (0° to 22°)
        const rawArc = this.swingArcAccumulator || 0;
        const backswingContribDeg = Math.min(22.0, (rawArc / 0.85) * 16.0);

        // 2. Bat Face Pitch Angle Contribution (-8° to +20°)
        const visualPitchDeg = (this.targetEuler.x - this.baseRotation.x) * (180 / Math.PI);
        const exaggeratedPitchDeg = visualPitchDeg * 1.5;
        const pitchContribDeg = Math.max(-8.0, Math.min(20.0, exaggeratedPitchDeg * 0.75));

        // 3. Contact Height Below Ball (getting underneath the ball adds launch angle + reduces flat power)
        const idealY = -0.59;
        const deltaY = idealY - ballLocal.y; // Positive if contact is BELOW the sweet spot center
        let contactHeightContribDeg = 0.0;
        if (deltaY > 0) {
          contactHeightContribDeg = Math.min(16.0, deltaY * 42.0); // +0° to +16° boost
          finalVel.z *= (1.0 - Math.min(0.20, deltaY * 0.35)); // slightly reduce horizontal flat speed
        }

        // 4. Upward Follow-Through (vertical mouse movement during recent frames)
        const upwardVelocity = Math.max(0, this.mouseVelocityY || 0);
        const upwardFinishContribDeg = Math.min(14.0, upwardVelocity * 0.22 + Math.max(0, this.mouseY) * 7.0);

        // 5. Automatic Power Loft Curve
        const powerLoftContribDeg = Math.min(9.0, (effectiveSwingSpeed / 5.0) * 7.0);

        // Composite Launch Angle sum
        const compositeLaunchDeg = Math.max(4.0, Math.min(50.0, 
          pitchContribDeg + backswingContribDeg + contactHeightContribDeg + upwardFinishContribDeg + powerLoftContribDeg
        ));

        // Re-orient finalVel.y based on composite launch angle
        const horizSpeed = Math.sqrt(finalVel.x * finalVel.x + finalVel.z * finalVel.z);
        if (horizSpeed > 0.001) {
          const launchRad = compositeLaunchDeg * (Math.PI / 180);
          finalVel.y = horizSpeed * Math.tan(launchRad);
        }
      }

      if (isNaN(finalVel.x) || isNaN(finalVel.y) || isNaN(finalVel.z)) {
        console.warn("[PHYSICS] Outgoing finalVel contains NaN! Resetting to safe fallback along batNormal.");
        finalVel.copy(batNormal).multiplyScalar(15.0);
      }

      this.ballVelocity.copy(finalVel);

      if (this.collisionDebugConfig && this.collisionDebugConfig.enabled) {
        // Show contact point green sphere
        if (this._isValidVector3(this.worldContactPoint)) {
          this.contactPointMesh.position.copy(this.worldContactPoint);
          this.contactPointMesh.visible = true;
        }

        // Show normal blue arrow
        if (this._isValidVector3(this.worldContactNormal) && this._isValidVector3(this.worldContactPoint)) {
          this.normalArrow.position.copy(this.worldContactPoint);
          this._safeSetArrowDirection(this.normalArrow, this.worldContactNormal);
          this.normalArrow.setLength(0.8, 0.15, 0.08);
          this.normalArrow.visible = true;
        }

        // Show incoming speed yellow arrow
        if (this._isValidVector3(this.worldContactPoint)) {
          this.incomingArrow.position.copy(this.worldContactPoint);
          this._safeSetArrowDirection(this.incomingArrow, incomingVel);
          this.incomingArrow.setLength(0.8, 0.15, 0.08);
          this.incomingArrow.visible = true;
        }

        // Show outgoing launch purple arrow
        if (this._isValidVector3(this.worldContactPoint)) {
          this.outgoingArrow.position.copy(this.worldContactPoint);
          this._safeSetArrowDirection(this.outgoingArrow, finalVel);
          this.outgoingArrow.setLength(0.8, 0.15, 0.08);
          this.outgoingArrow.visible = true;
        }

        // Freeze-frame mode
        if (this.collisionDebugConfig.freezeOnImpact) {
          this.ballFrozen = true;
          this.ballInFlight = false;
        }
      }
      
      // Swept Collision Resolution: Integrate remaining frame time
      const remainingFraction = 1.0 - intersectT;
      const remainingDt = Math.max(0, dt * remainingFraction);
      if (remainingDt > 0.0001) {
        this.ball.position.addScaledVector(this.ballVelocity, remainingDt);
      }

      // Store launch parameters for replay reconstruction
      this.lastLaunchVelocity = finalVel.clone();
      this.lastLaunchPosition = this.ball.position.clone();
      
      // Trigger a very satisfying camera rumble upon bat-ball contact (disabled for mouse batting)
      this.screenShake = this.controlMode === 'mouse' ? 0 : (normalizedSwing * 0.03);

      this.gameStatus = 'hit';
      this.onGameEvent('status', timingMsg);
      
      // Convert true ball velocity from m/s to km/h for the HUD display
      const speedKmH = this.ballVelocity.length() * 3.6;
      this.onGameEvent('hit-speed', speedKmH.toFixed(1) + ' km/h');

      if (this.onGameEvent) {
        console.log(
          "[SHOT RESULT SOURCE]",
          {
            isReplica: this.isReplica,
            outcome: timingMsg
          }
        );
        this.onGameEvent('shot-result', {
          launchVelocity: { x: this.ballVelocity.x, y: this.ballVelocity.y, z: this.ballVelocity.z },
          launchPosition: { x: this.ball.position.x, y: this.ball.position.y, z: this.ball.position.z },
          loft: loftFactor,
          power: timingMultiplier,
          spin: this.spinVal,
          timingMsg: timingMsg
        });
      }
    }
  }

  calculateRuns() {
    if (this.isReplica) return;
    /* Muted [BALL OWNER] log */

    const dX = this.ball.position.x;
    const dZ = this.ball.position.z - 4.0;
    const distance = Math.sqrt(dX * dX + dZ * dZ);

    if (distance >= 35) {
      const isSix = !this.postStrikeBounced;
      this.ballInFlight = false;

      if (isSix) {
        this.gameStatus = 'six';
        this.spawnConfetti3D(); // Trigger the 3D confetti blast!
        
        // Freeze the Jumbotron showing the final distance and speed for 1.0 seconds
        this.frozenJumbotronDist = distance;
        this.frozenJumbotronSpeed = this.ballVelocity.length() * 3.6;
        this.jumbotronFreezeTimer = 1.0;

        if (this.gameMode !== 'duel') {
          this.score += 6;
        }
        console.log(
          "[SCORE SOURCE]",
          {
            isReplica: this.isReplica,
            score: this.score,
            runs: 6
          }
        );
        this.addRunsLog(6);
        this.onGameEvent('status', 'SIXER!');
        this.onGameEvent('score', this.score);
        this.onGameEvent('runs-log', this.runsLog);
      } else {
        this.gameStatus = 'boundary';
        if (this.gameMode !== 'duel') {
          this.score += 4;
        }
        console.log(
          "[SCORE SOURCE]",
          {
            isReplica: this.isReplica,
            score: this.score,
            runs: 4
          }
        );
        this.addRunsLog(4);
        this.onGameEvent('status', 'FOUR!');
        this.onGameEvent('score', this.score);
        this.onGameEvent('runs-log', this.runsLog);
      }
      this.ledMat.color.set('#ef4444');
    } else if (this.ballVelocity.length() < 0.50 && this.ball.position.y < 0.25) {
      this.ballStoppedDelayTimer = (this.ballStoppedDelayTimer || 0) + 0.016; // Increment by frame time (~16ms)
      if (this.ballStoppedDelayTimer >= 1.0) {
        this.ballInFlight = false;
        this.ledMat.color.set('#ef4444');

        let runs = 0;
        if (distance > 22) runs = 2; // Moved closer to 35m boundary
        else if (distance > 6) runs = 1;

        if (this.gameMode !== 'duel') {
          this.score += runs;
        }
        console.log(
          "[SCORE SOURCE]",
          {
            isReplica: this.isReplica,
            score: this.score,
            runs
          }
        );
        this.addRunsLog(runs);
        
        const runsStr = runs === 0 ? 'Dot Ball' : `${runs} Run${runs > 1 ? 's' : ''}`;
        this.onGameEvent('status', runsStr);
        this.onGameEvent('score', this.score);
        this.onGameEvent('runs-log', this.runsLog);
        this.ballStoppedDelayTimer = 0;
      }
    } else {
      this.ballStoppedDelayTimer = 0;
    }
  }

  animate() {
    if (this.isDestroyed) return;
    requestAnimationFrame(this.animate.bind(this));

    if ((this.gameMode === 'survival' && this.gameStatus === 'wicket' && (!this.survivalWicketTime ? true : performance.now() - this.survivalWicketTime > 2500)) || this.gameStatus === 'finished') {
      if (this.gameMode === 'survival' && this.gameStatus === 'wicket' && !this.survivalWicketTime) {
        this.survivalWicketTime = performance.now();
      }
      if (this.gameStatus === 'finished' || (performance.now() - this.survivalWicketTime > 2500)) {
        // Freeze everything but still render the scene so it remains on screen
        this.camera.lookAt(this.cameraLookTarget);
        this.renderer.render(this.scene, this.camera);
        return;
      }
    } else {
      this.survivalWicketTime = null;
    }

    const wasBallInFlight = this.ballInFlight;

    // Calculate rendering FPS
    this.frameCount = (this.frameCount || 0) + 1;
    const now = performance.now();
    this.lastFpsUpdate = this.lastFpsUpdate || now;
    if (now - this.lastFpsUpdate >= 1000) {
      const fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsUpdate));
      this.onGameEvent('fps', fps);
      this.frameCount = 0;
      this.lastFpsUpdate = now;
    }

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // 3D Confetti Particle Physics Update
    if (this.confetti3DActive && this.confettiMesh) {
      this.confetti3DElapsed += dt;
      const tempObj = new THREE.Object3D();
      let active = false;

      for (let i = 0; i < this.confettiParticles.length; i++) {
        const p = this.confettiParticles[i];
        
        p.velocity.y -= this.gravity * 0.4 * dt; // slightly floaty gravity
        p.velocity.x *= Math.exp(-0.8 * dt);
        p.velocity.z *= Math.exp(-0.8 * dt);
        p.velocity.y *= Math.exp(-0.8 * dt);

        p.position.addScaledVector(p.velocity, dt);

        p.rotation.x += p.rotVel.x * dt;
        p.rotation.y += p.rotVel.y * dt;
        p.rotation.z += p.rotVel.z * dt;

        tempObj.position.copy(p.position);
        tempObj.rotation.set(p.rotation.x, p.rotation.y, p.rotation.z);
        tempObj.updateMatrix();
        this.confettiMesh.setMatrixAt(i, tempObj.matrix);

        if (p.position.y > 0.05) {
          active = true;
        }
      }

      this.confettiMesh.instanceMatrix.needsUpdate = true;

      // Fade out opacity at the end of the duration
      if (this.confetti3DElapsed > 2.5) {
        const opacity = Math.max(0, 1.0 - (this.confetti3DElapsed - 2.5) / 1.0);
        this.confettiMesh.material.opacity = opacity;
      }

      if (!active || this.confetti3DElapsed > 3.5) {
        this.confetti3DActive = false;
        this.scene.remove(this.confettiMesh);
        this.confettiMesh.geometry.dispose();
        this.confettiMesh = null;
      }
    }

    // Decrement Jumbotron freeze timer
    if (this.jumbotronFreezeTimer > 0) {
      this.jumbotronFreezeTimer -= dt;
      if (this.jumbotronFreezeTimer <= 0) {
        this.jumbotronFreezeTimer = 0;
        this.updateJumbotron(); // Show the giant "6" celebration screen now
      }
    }
 
    // Animate LED ribbon boards scrolling over time (costs zero compile/render overhead)
    if (this.boardTex) {
      this.boardTex.offset.x += 0.008 * dt; // Decreased scrolling speed for premium feel
    }

    // Update bowler run-up if active
    if (this.bowlerRunupActive && this.bowlerGroup) {
      this.bowlerRunupTime += dt;

      const duration = 1.0; // 1.0 second run-up (matches the 1-second countdown trigger)
      const progress = Math.min(1.0, this.bowlerRunupTime / duration);

      // Animate Z position from -14.8 to -11.8
      const startZ = -14.8;
      const endZ = -11.8;
      const currentZ = startZ + progress * (endZ - startZ);
      this.bowlerGroup.position.set(0, 0, currentZ);

      // Swing legs/arms to simulate running
      const runFreq = 12; // steps per second (slightly faster to match the shorter run-up)
      const swingAmplitude = 0.6;
      const legSwing = Math.sin(this.bowlerRunupTime * runFreq) * swingAmplitude;

      if (this.bowlerLeftLeg) this.bowlerLeftLeg.rotation.x = legSwing;
      if (this.bowlerRightLeg) this.bowlerRightLeg.rotation.x = -legSwing;
      if (this.bowlerLeftArm) this.bowlerLeftArm.rotation.x = -legSwing;

      if (progress >= 1.0) {
        // Run-up complete! If params are ready, bowl now. Otherwise wait at crease.
        if (!this.bowlerRunupParams) {
          // Params haven't arrived yet — hold the bowler at the crease and keep waiting
          this.bowlerGroup.position.set(0, 0, endZ);
          if (this.bowlerLeftLeg) this.bowlerLeftLeg.rotation.x = 0;
          if (this.bowlerRightLeg) this.bowlerRightLeg.rotation.x = 0;
          if (this.bowlerLeftArm) this.bowlerLeftArm.rotation.x = 0;
          // Don't set bowlerRunupActive = false yet; bowl() will handle it when params arrive
        } else {
          // Reset legs/arms and trigger the actual pitch/bowl release
          this.bowlerRunupActive = false;
          this.bowlerRunupPreloaded = false;
          if (this.bowlerLeftLeg) this.bowlerLeftLeg.rotation.x = 0;
          if (this.bowlerRightLeg) this.bowlerRightLeg.rotation.x = 0;
          if (this.bowlerLeftArm) this.bowlerLeftArm.rotation.x = 0;

          // Call the inner release logic (which is the actual physics setup)
          const p = this.bowlerRunupParams;
          this.bowlerRunupParams = null;
          this.realBowl(p.speedParam, p.targetYParam, p.targetXParam, p.spinTypeParam, p.spinValParam, p.lengthParam);
        }
      }
    }

    if (this.gameMode === 'calibration') {
      if (this.controlMode === 'keyboard') {
        const rotSpeed = 2.0;
        if (this.keys['ArrowLeft'] || this.keys['KeyA']) this.targetEuler.y += rotSpeed * dt;
        if (this.keys['ArrowRight'] || this.keys['KeyD']) this.targetEuler.y -= rotSpeed * dt;
        if (this.keys['ArrowUp'] || this.keys['KeyW']) this.targetEuler.x -= rotSpeed * dt;
        if (this.keys['ArrowDown'] || this.keys['KeyS']) this.targetEuler.x += rotSpeed * dt;
        this.rawTargetQ.setFromEuler(this.targetEuler);
        this.targetQ.copy(this.rawTargetQ); // calibration path — snap immediately, no lag needed
      }
      
      const slerpFactor = 1 - Math.exp(-15 * dt);
      if (this.playerPhone) {
        const baseQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI));
        const finalQ = new THREE.Quaternion().multiplyQuaternions(this.targetQ, baseQ);
        this.playerPhone.quaternion.slerp(finalQ, slerpFactor);
      }
      
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.controlMode === 'mouse') {
      // Decay velocity over time when mouse stops moving
      this.mouseVelocityX *= Math.exp(-15 * dt);
      this.mouseVelocityY *= Math.exp(-15 * dt);

      let autoTilt = 0;
      const isMoving = Math.abs(this.mouseVelocityX) > 0.05 || Math.abs(this.mouseVelocityY) > 0.05;
      if (this.ball && this.ballInFlight && !this.collisionDetected && isMoving) {
        const dist = this.batGroup.position.distanceTo(this.ball.position);
        if (dist < 4.0) {
          const blend = 1.0 - (dist / 4.0);
          const relX = this.ball.position.x - this.batGroup.position.x;
          // Apply auto-tilt: positive relX (ball to the right of bat) -> positive tilt (roll right)
          autoTilt = relX * 1.6 * blend;
        }
      }

      // Calculate dynamic swing tilt based on mouse velocity
      const dynamicTiltLimit = 0.8;
      const tiltSensitivity = 0.015;
      const dynamicTilt = Math.max(-dynamicTiltLimit, Math.min(dynamicTiltLimit, this.mouseVelocityX * tiltSensitivity));

      // Calculate dynamic loft based on vertical velocity (pitch axis)
      const dynamicLoftLimit = 0.6;
      const loftSensitivity = 0.015;
      const dynamicLoft = Math.max(-dynamicLoftLimit, Math.min(dynamicLoftLimit, this.mouseVelocityY * loftSensitivity));

      this.prevTargetEuler.copy(this.targetEuler);
      this.targetEuler.set(
        this.baseRotation.x + this.mouseY * 1.0 - dynamicLoft, // Pitch (base + mouse position - dynamic loft)
        this.baseRotation.y + this.mouseX * 0.8, // Yaw
        this.baseRotation.z - this.mouseX * 0.2 + autoTilt + dynamicTilt, // Roll
        'YXZ'
      );
      this.rawTargetQ.setFromEuler(this.targetEuler);
      this.targetQ.copy(this.rawTargetQ);
    }

    if (this.controlMode === 'keyboard') {
      const rotSpeed = 2.0;
      this.prevTargetEuler.copy(this.targetEuler);
      if (this.keys['ArrowLeft'] || this.keys['KeyA']) {
        this.targetEuler.y += rotSpeed * dt;
      }
      if (this.keys['ArrowRight'] || this.keys['KeyD']) {
        this.targetEuler.y -= rotSpeed * dt;
      }
      if (this.keys['ArrowUp'] || this.keys['KeyW']) {
        this.targetEuler.x -= rotSpeed * dt;
      }
      if (this.keys['ArrowDown'] || this.keys['KeyS']) {
        this.targetEuler.x += rotSpeed * dt;
      }
      if (this.keys['KeyQ']) {
        this.targetEuler.z += rotSpeed * dt;
      }
      if (this.keys['KeyE']) {
        this.targetEuler.z -= rotSpeed * dt;
      }

      this.targetEuler.x = Math.max(-1.5, Math.min(0.5, this.targetEuler.x));
      this.targetEuler.y = Math.max(-1.5, Math.min(1.5, this.targetEuler.y));
      this.targetEuler.z = Math.max(-1.0, Math.min(1.0, this.targetEuler.z));
      this.targetQ.setFromEuler(this.targetEuler);
      this.rawTargetQ.copy(this.targetQ);
    }

    // Double check that targetEuler and prevTargetEuler never harbor NaNs
    if (isNaN(this.targetEuler.x)) this.targetEuler.x = this.baseRotation.x;
    if (isNaN(this.targetEuler.y)) this.targetEuler.y = this.baseRotation.y;
    if (isNaN(this.targetEuler.z)) this.targetEuler.z = this.baseRotation.z;
    if (isNaN(this.prevTargetEuler.x)) this.prevTargetEuler.x = this.baseRotation.x;
    if (isNaN(this.prevTargetEuler.y)) this.prevTargetEuler.y = this.baseRotation.y;
    if (isNaN(this.prevTargetEuler.z)) this.prevTargetEuler.z = this.baseRotation.z;

    // stabilizedQ is already stabilized directly at the input level inside updateOrientationQ()
    let stabilizedQ = this.rawTargetQ.clone();

    // 1. Bat rotation — replica uses interpolation buffer; local uses direct slerp
    if (this.isReplica) {
      this._applyReplicaInterpolation();
    } else {
      const cfg = this.visualPipelineConfig;

      // 1. Predict current orientation using dead reckoning
      const now = Date.now();
      const packetAgeMs = now - this.lastPacketReceiveTime;
      
      // Calculate dynamic prediction horizon:
      // a) Quality Auto-Tuning / Device Learning over the first 5 seconds
      if (this.lastPacketReceiveTime > 0) {
        this.timeConnected += dt;
        
        // Update rolling averages
        this.rollingSensorHz = this.rollingSensorHz * 0.98 + this.sensorFrequency * 0.02;
        this.rollingJitter = this.rollingJitter * 0.98 + this.packetJitter * 0.02;
        
        // Base prediction horizon from learned quality
        if (this.rollingSensorHz >= 70) {
          // Flagship: Disable prediction
          this.predictionHorizon = 0;
        } else if (this.rollingSensorHz >= 40) {
          // Mid-range: Minimal prediction (capped at 5ms)
          this.predictionHorizon = 5;
        } else {
          // Cheap/Low-rate device: Full adaptive prediction based on Hz and jitter
          // Max prediction 22ms. We scale it: e.g. lower Hz -> higher prediction horizon.
          const hzFactor = Math.max(0, Math.min(1, (40 - this.rollingSensorHz) / 20)); // 0 at 40Hz, 1 at 20Hz
          let targetHorizon = 10 + hzFactor * 12; // 10ms to 22ms
          
          // Adjust based on jitter
          if (this.rollingJitter > 20) {
            targetHorizon = Math.max(5, targetHorizon - 5); // reduce prediction if jitter is very high to avoid noise
          }
          
          // Adjust based on prediction error
          if (this.rollingError > 15) {
            targetHorizon = Math.max(5, targetHorizon - 8); // reduce horizon if error is high
          }
          
          this.predictionHorizon = Math.round(targetHorizon);
        }
      } else {
        this.predictionHorizon = 0;
      }

      // b) Apply Angular Speed modulation (swings predict less, aims predict more)
      const omegaSpeed = this.smoothedAngularVelocity.length(); // rad/s
      let finalPredictionHorizon = this.predictionHorizon;
      
      if (omegaSpeed > 6.0) {
        finalPredictionHorizon = Math.min(5, finalPredictionHorizon);
      } else if (omegaSpeed > 3.0) {
        finalPredictionHorizon = Math.min(10, finalPredictionHorizon);
      } else if (omegaSpeed > 1.0) {
        finalPredictionHorizon = Math.min(16, finalPredictionHorizon);
      }
      
      // c) Prediction Confidence Fade
      let confidence = 1.0;
      if (packetAgeMs > 80) {
        // Fade to 0 by 150ms
        confidence = Math.max(0, 1 - (packetAgeMs - 80) / 70);
      }
      if (omegaSpeed > 12.0) {
        // High angular velocity noise limit
        confidence = Math.max(0, confidence * (1 - Math.min(1, (omegaSpeed - 12.0) / 6.0)));
      }
      this.predictionConfidence = confidence;

      // 2. Extrapolate orientation: Q_pred = Q_latest * IntegrateQuat(smoothed_omega, predictionTime)
      if (finalPredictionHorizon > 0 && confidence > 0 && this.lastPacketReceiveTime > 0 && this.controlMode === 'phone') {
        // Time to predict = packetAgeMs (since packet arrival) + finalPredictionHorizon
        // Convert to seconds
        const predictTimeSec = (packetAgeMs + finalPredictionHorizon) / 1000;
        
        // Integrate quaternion: dq = exp(0.5 * omega * dt)
        // For small angles: dq = [sin(theta/2) * axis, cos(theta/2)]
        const halfAngle = (omegaSpeed * predictTimeSec) / 2;
        if (omegaSpeed > 0.0001 && halfAngle < Math.PI / 2) {
          const sinHalf = Math.sin(halfAngle);
          const cosHalf = Math.cos(halfAngle);
          this._predictionQuat.set(
            (this.smoothedAngularVelocity.x / omegaSpeed) * sinHalf,
            (this.smoothedAngularVelocity.y / omegaSpeed) * sinHalf,
            (this.smoothedAngularVelocity.z / omegaSpeed) * sinHalf,
            cosHalf
          ).normalize();
          
          // Q_pred = Q_latest * dq
          this._predictedTargetQ.copy(this.rawTargetQ).multiply(this._predictionQuat).normalize();
        } else {
          this._predictedTargetQ.copy(this.rawTargetQ);
        }
        
        // Blend prediction with raw target based on confidence
        if (confidence < 1.0) {
          this._predictedTargetQ.copy(this.rawTargetQ).slerp(this._predictedTargetQ, confidence);
        }
      } else {
        if (this.controlMode === 'mouse') {
          const mY = this.mouseY || 0;
          const mX = this.mouseX || 0;
          const nonlinearX = Math.sign(mX) * Math.pow(Math.abs(mX), 1.4);
          const rawCurve = 0.38 - (mY * 0.65);
          const smoothFactor = Math.max(-0.45, Math.min(0.42, rawCurve)) / 0.38;
          const restRoll = nonlinearX * 0.22 * smoothFactor;
          this.mouseRoll = ((this.mouseRoll || 0) * 0.88) + restRoll * 0.12;

          this.targetEuler.set(
            this.baseRotation.x + (this.mouseY || 0) * 1.0,
            this.baseRotation.y + nonlinearX * 0.85,
            this.baseRotation.z + this.mouseRoll,
            'YXZ'
          );
          this.rawTargetQ.setFromEuler(this.targetEuler);
        }
        this._predictedTargetQ.copy(this.rawTargetQ);
      }

      // Stage 1: Target Buffer
      if (cfg.targetBuffer) {
        this.targetQ.slerp(this._predictedTargetQ, 1 - Math.exp(-40 * dt));
      } else {
        this.targetQ.copy(this._predictedTargetQ);
      }

      // Smoothly slerp local bat rotation toward target pose to remove jitter
      const slerpFactor = 1 - Math.exp(-18.0 * dt);
      this.batGroup.quaternion.slerp(this.targetQ, slerpFactor);
    }

    // 2. Calculate swing speed based on the change in the bat's actual quaternion
    const angleDiff = this.batGroup.quaternion.angleTo(this.prevBatQ);
    if (dt > 0.001) {
      const instantSpeed = (angleDiff / dt) * 1.54; // Boosted from 1.4x to 1.54x (10% increase) to make batting swings more lenient
      this.swingSpeed = this.swingSpeed * 0.75 + instantSpeed * 0.25;

      // Track backswing & swing arc travel accumulator over recent movement window
      if (instantSpeed > 0.6) {
        this.swingArcAccumulator = Math.min(2.5, (this.swingArcAccumulator || 0) + angleDiff);
      } else {
        this.swingArcAccumulator = (this.swingArcAccumulator || 0) * 0.86;
      }
    }
    this.prevBatQ.copy(this.batGroup.quaternion);

    // 3. Position displacement
    const deltaX = this.targetEuler.x - this.baseRotation.x;
    const deltaZ = this.targetEuler.z - this.baseRotation.z;

    // Dynamic stance shifting: velocity-based reach for off-side cover drives (max 12cm reach on fast swings)
    let targetPosX = 0.0;
    if (this.swingSpeed > 2.5 && deltaZ > 0) {
      const reachFactor = Math.min(1.0, (this.swingSpeed - 2.5) / 5.0);
      targetPosX = reachFactor * 0.12;
    }

    // ── Continuous Asymmetric Elliptical Workspace Model (Lateral Only) ──
    if (this.handReachConfig && this.handReachConfig.enabled) {
      const localLongitudinal = this._tmpVec1.set(0, -1, 0);
      if (this.bat) {
        localLongitudinal.copy(this.bat.position).normalize();
      }
      const inputDir = this._tmpVec2.copy(localLongitudinal).applyQuaternion(this.rawTargetQ);

      const forwardProj = inputDir.dot(VEC_FORWARD);
      const rightProj = inputDir.dot(VEC_RIGHT);

      const responseCurve = this.handReachConfig.workspaceCurve || 1.35;
      const rx_max = this.handReachConfig.sideReach;
      const rx = rightProj >= 0 ? rx_max : rx_max * 0.35; // 35% on leg-side
      const rz_max = this.handReachConfig.forwardReach;
      const rz = forwardProj >= 0 ? rz_max : rz_max * 0.25;

      const length = Math.sqrt(rightProj * rightProj + forwardProj * forwardProj);
      let targetSide = 0;

      if (length > 0.001) {
        const dirX = rightProj / length;
        const dirZ = forwardProj / length;
        const limit = 1.0 / Math.sqrt((dirX / rx) ** 2 + (dirZ / rz) ** 2);
        const rawMag = Math.pow(Math.min(1.0, length), responseCurve);
        targetSide = dirX * limit * rawMag;
      }

      this.smoothedSideOffset = this.smoothedSideOffset || 0;
      this.smoothedSideOffset += (targetSide - this.smoothedSideOffset) * (1 - Math.exp(-30 * dt));

      targetPosX += this.smoothedSideOffset;
    }
    
    // 1. Define base stance position (independent of lateral offsets or follow-throughs)
    const baseStanceY = 1.12 + (deltaX * 0.03);
    const baseStanceZ = 9.40 - (deltaX * 0.12);
    const baseStance = this._tmpVec4.set(0.0, baseStanceY, baseStanceZ);

    // Compute final target position starting from base stance
    const targetHandPos = this._tmpVec3.copy(baseStance);

    // 2. Compute Arm Arc Translation if enabled (Bypassed in mouse mode to keep movement strictly on the XZ parabolic arc)
    if (this.controlMode === 'mouse') {
      const xRange = 1.30;
      
      // Nonlinear S-curve shaping: high center precision, full reach at edges
      const shapedX = Math.pow(Math.abs(this.mouseX), 1.4) * Math.sign(this.mouseX);
      const mouseXOffset = -shapedX * xRange;
      
      // Dynamic Trajectory Curvature:
      // Pushing forward (mouseY > 0) -> Inward Convex Curve (left magenta line, extending into drive)
      // Pulling back/neutral (mouseY <= 0) -> Outward Concave Curve (right magenta line, sweeping around batter)
      const curveDirection = (0.38 - (this.mouseY * 0.65));
      const mouseZOffset = Math.pow(Math.abs(shapedX), 1.6) * curveDirection;

      targetHandPos.x = mouseXOffset;
      targetHandPos.z += mouseZOffset;

      // Vertical drive parabolic translation
      if (this.mouseY > 0) {
        // Drive handle further forward (Z axis) and upward (Y axis) in a smooth arc
        const forwardDriveZ = -this.mouseY * 1.25; // Increased forward reach from 0.65 to 1.25
        const forwardDriveY = Math.sin(this.mouseY * (Math.PI / 2)) * 0.25; // Slightly higher vertical rise
        
        targetHandPos.z += forwardDriveZ;
        targetHandPos.y += forwardDriveY;
      } else {
        // Pulling bat back for wind-up
        targetHandPos.z -= this.mouseY * 0.25; // Pull back slightly
        targetHandPos.y -= this.mouseY * 0.15; // Raise hands slightly during backlift
      }

      // 1. Dynamic Follow-Through & Lunge based on swing velocity
      if (this.swingSpeed > 2.0) {
        const mouseSwingPower = Math.min(1.0, (this.swingSpeed - 2.0) / 6.0);
        targetHandPos.z -= mouseSwingPower * 0.45; // Increased swing lunge forward from 0.25 to 0.45
        targetHandPos.y += (this.mouseY > 0 ? 1 : -0.5) * mouseSwingPower * 0.15; // Lift/drop bat into swing path
      }

      // 2. Position Magnetism (Aim Assist) to pull bat into ball path (only active when bat is moving)
      const isMoving = Math.abs(this.mouseVelocityX) > 0.05 || Math.abs(this.mouseVelocityY) > 0.05;
      if (this.ball && this.ballInFlight && !this.collisionDetected && isMoving) {
        const distZ = Math.abs(this.ball.position.z - targetHandPos.z);
        if (distZ < 3.0) {
          const magnetismWeight = 1.0 - (distZ / 3.0);
          
          const idealX = this.ball.position.x;
          // The bat blade sweet spot is at y = -0.54 relative to hand pivot
          const idealY = this.ball.position.y + 0.54;

          const diffX = idealX - targetHandPos.x;
          const diffY = idealY - targetHandPos.y;

          const maxAssist = 0.18; // Max nudge range of 18cm
          const assistX = Math.max(-maxAssist, Math.min(maxAssist, diffX)) * magnetismWeight * 0.7;
          const assistY = Math.max(-maxAssist, Math.min(maxAssist, diffY)) * magnetismWeight * 0.7;

          targetHandPos.x += assistX;
          targetHandPos.y += assistY;
        }
      }
      
      this.smoothedArmTranslation.set(0, 0, 0);
    } else {
      if (this.armArcConfig && this.armArcConfig.enabled) {
        // Define rest vector pointing down
        this._armRest.set(0, -this.armArcConfig.armLength, 0);

        // Rotate twist axis (local Y) using target orientation to extract swing-twist
        this._rotatedY.copy(this._localY).applyQuaternion(this.targetQ);
        this._qSwing.setFromUnitVectors(this._localY, this._rotatedY);

        // Rotate arm rest by swing-only orientation
        this._armCurrent.copy(this._armRest).applyQuaternion(this._qSwing);

        // Get translation from rest state
        this._armTranslation.copy(this._armCurrent).sub(this._armRest);

        // Scale along individual axes
        this._armTranslation.x *= this.armArcConfig.lateralScale;
        this._armTranslation.y *= this.armArcConfig.verticalScale;
        this._armTranslation.z *= this.armArcConfig.forwardScale;

        // Clamp total translation to maximum reach
        if (this._armTranslation.length() > this.armArcConfig.maxReach) {
          this._armTranslation.setLength(this.armArcConfig.maxReach);
        }

        // Smooth the translation
        const alpha = 1 - Math.exp(-this.armArcConfig.smoothing * dt);
        this.smoothedArmTranslation.lerp(this._armTranslation, alpha);

        // Add to target position
        targetHandPos.addScaledVector(this.smoothedArmTranslation, this.armArcConfig.strength);

        // Update stable swing center (Shoulder) for debugging
        this._swingCenter.copy(baseStance).add(new THREE.Vector3(0, this.armArcConfig.armLength, 0));
      } else {
        this.smoothedArmTranslation.set(0, 0, 0);
      }
    }

    // 3. Add Workspace Translations (lateral movement / stance shifting)
    if (this.controlMode !== 'mouse') {
      targetHandPos.x += targetPosX;
    }

    // 4. Add Follow-through / loft offsets (from high speed swing release)
    if (this.swingSpeed > 3.2) {
      const swingPower = Math.min(1.0, (this.swingSpeed - 3.2) / 8.0);
      targetHandPos.z -= swingPower * 0.35;
      targetHandPos.y += swingPower * 0.10;
    }

    // Position Smoothing: critically damped spring-damper (inertia) for mouse; exponential decay for others
    const decaySpeed = 15.0; // Set to 15.0 for all modes (mouse and phone) for smooth visual follow
    const posLerpFactor = 1 - Math.exp(-decaySpeed * dt);
    this.batGroup.position.x += (targetHandPos.x - this.batGroup.position.x) * posLerpFactor;
    this.batGroup.position.y += (targetHandPos.y - this.batGroup.position.y) * posLerpFactor;
    this.batGroup.position.z += (targetHandPos.z - this.batGroup.position.z) * posLerpFactor;

    // Prevent clipping into the ground dynamically (restored to legacy -0.95)
    const batTipY = this._tmpVec1.copy(VEC_BAT_TIP).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
    const batHandleY = this._tmpVec2.copy(VEC_BAT_HANDLE).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
    const lowestY = Math.min(batTipY, batHandleY);
    if (lowestY < 0.01) {
      this.batGroup.position.y += (0.01 - lowestY);
    }
 
    // ── Dynamic Bat Fake Shadow Update ─────────────────────────────────────
    if (this.batShadow) {
      this.batShadow.position.x = this.batGroup.position.x;
      this.batShadow.position.z = this.batGroup.position.z;
      this.batShadow.position.y = 0.015; // Just above turf to prevent Z-fighting
 
      this._tmpEuler.setFromQuaternion(this.batGroup.quaternion, 'YXZ');
      this.batShadow.rotation.z = -this._tmpEuler.y; // Align shadow rotation with bat swing
 
      const height = this.batGroup.position.y;
      const maxShadowHeight = 2.5;
      const factor = Math.max(0, 1.0 - height / maxShadowHeight);
      this.batShadow.material.opacity = 0.3 * factor;
 
      const scaleX = 1.0 + height * 0.35;
      const scaleY = 1.0 + height * 0.35;
      this.batShadow.scale.set(scaleX, scaleY, 1.0);
    }

    // ── Diagnostic Visual Helpers Update ───────────────────────────────────
    if (this.pivotVisual) {
      this.pivotVisual.position.copy(this.batGroup.position);
    }
    if (this.sweetSpotVisual) {
      const sweetWorld = this._tmpVec1.copy(VEC_BAT_SWEETSPOT).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position);
      this.sweetSpotVisual.position.copy(sweetWorld);

      // Update Arm Arc Debug Helpers
      if (this.armArcConfig && this.armArcConfig.showDebugVisuals) {
        if (this.debugShoulderVisual) {
          this.debugShoulderVisual.position.copy(this._swingCenter);
          this.debugShoulderVisual.visible = true;
        }
        if (this.debugAnchorVisual) {
          this.debugAnchorVisual.position.copy(baseStance);
          this.debugAnchorVisual.visible = true;
        }
        if (this.debugHandVisual) {
          // Show hand position before final workspace/follow-through translations are added
          const preOffsetHand = baseStance.clone().addScaledVector(this.smoothedArmTranslation, this.armArcConfig.strength);
          this.debugHandVisual.position.copy(preOffsetHand);
          this.debugHandVisual.visible = true;
        }
        if (this.debugArmLine) {
          const preOffsetHand = baseStance.clone().addScaledVector(this.smoothedArmTranslation, this.armArcConfig.strength);
          this.debugArmLine.geometry.setFromPoints([this._swingCenter, preOffsetHand]);
          this.debugArmLine.geometry.attributes.position.needsUpdate = true;
          this.debugArmLine.visible = true;
        }
        if (this.pivotVisual) this.pivotVisual.visible = true;
        if (this.sweetSpotVisual) this.sweetSpotVisual.visible = true;
        if (this.sweetSpotTrailLine) this.sweetSpotTrailLine.visible = true;
        if (this.batCollisionSkeleton) this.batCollisionSkeleton.visible = true;
      } else {
        if (this.debugShoulderVisual) this.debugShoulderVisual.visible = false;
        if (this.debugAnchorVisual) this.debugAnchorVisual.visible = false;
        if (this.debugHandVisual) this.debugHandVisual.visible = false;
        if (this.debugArmLine) this.debugArmLine.visible = false;
        if (this.pivotVisual) this.pivotVisual.visible = false;
        if (this.sweetSpotVisual) this.sweetSpotVisual.visible = false;
        if (this.sweetSpotTrailLine) this.sweetSpotTrailLine.visible = false;
        if (this.batCollisionSkeleton) this.batCollisionSkeleton.visible = false;
      }

      // Track history of the sweet spot trajectory
      this.sweetSpotHistory.push(sweetWorld.clone());
      if (this.sweetSpotHistory.length > this.maxTrailPoints) {
        this.sweetSpotHistory.shift();
      }

      // Update BufferAttribute of the trail line
      if (this.sweetSpotTrailLine) {
        const positions = this.sweetSpotTrailLine.geometry.attributes.position.array;
        const len = this.sweetSpotHistory.length;
        for (let i = 0; i < this.maxTrailPoints; i++) {
          // If history doesn't fill the buffer, repeat the oldest element or current point
          const pt = i < len ? this.sweetSpotHistory[i] : sweetWorld;
          positions[i * 3] = pt.x;
          positions[i * 3 + 1] = pt.y;
          positions[i * 3 + 2] = pt.z;
        }
        this.sweetSpotTrailLine.geometry.attributes.position.needsUpdate = true;
      }
    }

    // Ball physics — replica instances have no authoritative physics
    if (this.isReplica && (!this.ball || !this.ballInFlight)) {
      // Still render bails / screen shake / camera for visual realism
      // but skip all collision, scoring and flight physics
      if (this.screenShake > 0.01) {
        this.camera.position.x = this.cameraBasePos.x + (Math.random() - 0.5) * this.screenShake;
        this.camera.position.y = this.cameraBasePos.y + (Math.random() - 0.5) * this.screenShake;
        this.screenShake *= 0.88;
      } else {
        this.camera.position.x = this.cameraBasePos.x;
        this.camera.position.y = this.cameraBasePos.y;
        this.camera.position.z = this.cameraBasePos.z;
      }
      const lookTargetR = new THREE.Vector3(0, 0.1, 4.0);
      lookTargetR.x += this.cameraLookOffsetX || 0;
      this.camera.lookAt(lookTargetR);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ── Authoritative ball physics (local game only) ──────────────────────
    if (this.ball && this.ballInFlight) {
      if (this.ballState === 'snapped-to-fielder') {
        const f = this.retrievingFielder;
        if (f) {
          this.fielderRetrieveTimer += dt;
          f.rightArm.rotation.x = -Math.PI * 0.8;
          const localHand = new THREE.Vector3(0.23, 1.15, 0).add(
            new THREE.Vector3(0, -0.5, 0).applyQuaternion(f.rightArm.quaternion)
          );
          const worldHand = localHand.applyMatrix4(f.mesh.matrixWorld);
          this.ball.position.copy(worldHand);

          if (this.fielderRetrieveTimer >= 0.6) {
            this.ballState = 'thrown-to-bowler';
            this.throwProgress = 0.0;
            this.throwStartPos = this.ball.position.clone();
          }
        }
      } else if (this.ballState === 'thrown-to-bowler') {
        const f = this.retrievingFielder;
        this.throwProgress += dt * 1.25;
        const t = Math.min(1.0, this.throwProgress);

        if (f) {
          f.rightArm.rotation.x = -Math.PI * 0.8 * (1.0 - t);
        }

        if (this.bowlerShoulderPivot && this.bowlerGroup) {
          this.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;

          let targetHandPos;
          if (f && f.isBowler) {
            // Ball is thrown to the crease itself, not to the bowler's current moving position
            targetHandPos = new THREE.Vector3(0.23, 0.65, -11.8);
          } else {
            const localBowlerHand = new THREE.Vector3(0.23, 1.15, 0).add(
              new THREE.Vector3(0, -0.5, 0).applyQuaternion(this.bowlerShoulderPivot.quaternion)
            );
            targetHandPos = localBowlerHand.applyMatrix4(this.bowlerGroup.matrixWorld);
          }

          this.ball.position.lerpVectors(this.throwStartPos, targetHandPos, t);
          const arcHeight = 3.0 * Math.sin(t * Math.PI);
          this.ball.position.y += arcHeight;

          if (t >= 1.0) {
            this.ballState = 'snapped-to-bowler';
            this.ballInFlight = false;
            this.ball.position.copy(targetHandPos);
            if (this.fakeBall) this.fakeBall.visible = true;
            this.removeBall();
          }
        } else {
          this.ballInFlight = false;
          this.removeBall();
        }
      } else {
        if (this.gameMode === 'tutorial' && this.tutorialScene === 2) {
          if (this.ball.position.z >= 7.0 && !this.ballFrozen && !this.collisionDetected) {
            this.ballFrozen = true;
            this.ball.position.z = 8.0; // snap to exact position just before bat
            this.ballVelocitySaved.copy(this.ballVelocity);
            this.ballVelocity.set(0, 0, 0);
            this.onGameEvent('tutorial-freeze');
          }

          if (this.ballFrozen) {
            const isSwinging = this.swingSpeed >= 1.5 || 
                               (this.controlMode === 'mouse' && this.swingSpeed >= 0.8) || 
                               this.keys['Space'];
            if (isSwinging) {
              this.ballFrozen = false;
              this.collisionDetected = true;
              this.playSound('hit');
              this.onGameEvent('haptic', 'hit');
              
              this.currentBallGravity = this.gravity;
              this.hitPathPoints.push(this.ball.position.clone());

              // Get swing direction from bat normal
              const batNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
              
              // Force forward flight (negative Z) if normal is pointing backwards/weirdly
              if (batNormal.z > -0.2) {
                batNormal.z = -0.5;
                batNormal.normalize();
              }
              
              const hitDir = new THREE.Vector3(batNormal.x, 0.0, batNormal.z).normalize();
              
              // Rigged SIX in swing direction!
              const riggedSpeed = 26.0 + Math.random() * 4.0;
              const riggedVel = new THREE.Vector3(
                hitDir.x * riggedSpeed * 0.75,
                11.0 + Math.random() * 2.0, // high launch angle
                hitDir.z * riggedSpeed * 0.75
              );
              this.ballVelocity.copy(riggedVel);

              this.gameStatus = 'hit';
              this.onGameEvent('status', 'Sweet Spot! SIX!');
              this.onGameEvent('hit-speed', '102.5 km/h');
              this.onGameEvent('tutorial-swing');
            }
            this.renderer.render(this.scene, this.camera);
            return;
          }
        }

      // Safety out-of-bounds and time limit checks to prevent soft-locks (NaN or out of range)
      // Since boundary distance is 50, safety limits should be wider (e.g. 65)
      this.ballFlightTime = (this.ballFlightTime || 0) + dt;
      if (this.ballFlightTime > 6.0 ||
          this.ball.position.z < -35 ||
          this.ball.position.z > 35 ||
          Math.abs(this.ball.position.x) > 35 ||
          isNaN(this.ball.position.x)) {
        this.ballInFlight = false;
        this.ballFlightTime = 0;
        if (this.pitchMarker) this.pitchMarker.visible = false;

        if (!this.isReplica) {
          /* Muted [BALL OWNER] log */
          if (this.collisionDetected) {
            // Calculate runs based on final position
            const dX = this.ball.position.x;
            const dZ = this.ball.position.z - 4.0;
            const distance = Math.sqrt(dX * dX + dZ * dZ);
            let runs = 0;
            if (distance >= 35) {
              const isSix = !this.postStrikeBounced;
              runs = isSix ? 6 : 4;
            } else if (distance > 22) runs = 2; // Moved closer to 35m boundary
            else if (distance > 6) runs = 1;

            if (this.gameMode !== 'duel') {
              this.score += runs;
            }
            console.log(
              "[SCORE SOURCE]",
              {
                isReplica: this.isReplica,
                score: this.score,
                runs
              }
            );
            this.addRunsLog(runs);

            let statusStr = runs === 6 ? 'SIXER!' : runs === 4 ? 'FOUR!' : runs === 0 ? 'Dot Ball' : `${runs} Run${runs > 1 ? 's' : ''}`;
            this.onGameEvent('status', statusStr);
            this.onGameEvent('score', this.score);
            this.onGameEvent('runs-log', this.runsLog);
          } else {
            this.gameStatus = 'missed';
            this.addRunsLog(0);
            this.onGameEvent('status', 'Missed (Dead Ball)');
            this.onGameEvent('runs-log', this.runsLog);
          }
        }
      }

      if (!this.ballInFlight) return;

      // Calculate batting assist multiplier (time dilation factor) - DEACTIVATED
      let ballDt = dt;
      this.currentAssistMultiplier = 1.0;

      if (!this.prevBallPos) {
        this.prevBallPos = new THREE.Vector3();
      }
      this.prevBallPos.copy(this.ball.position);

      this.integrateBallPhysics(this.ball.position, this.ballVelocity, ballDt, false, true);
      this.ballMaxHeight = Math.max(this.ballMaxHeight || 0, this.ball.position.y);

      if (this.collisionDetected && this.ballInFlight && this.controlMode === 'mouse' && !this.postStrikeBounced) {
        // Only activate if the ball has climbed high in the air (height >= 2.0m), indicating a likely six
        if (this.ball.position.y >= 2.0) {
          const dX = this.ball.position.x;
          const dZ = this.ball.position.z - 4.0;
          const dist = Math.sqrt(dX * dX + dZ * dZ);
          this.drawJumbotronDistance(dist);
        }
      }

      // Dynamic Readability Adjustments (Contact Shadow & Proximity Scaling)
      if (this.ballShadow && this.ball) {
        this.ballShadow.position.x = this.ball.position.x;
        this.ballShadow.position.z = this.ball.position.z;
        this.ballShadow.position.y = 0.005; // slightly above pitch surface

        const zVal = this.ball.position.z;
        let battingZoneOpacity = 0.0;
        if (zVal >= 2.8 && zVal <= 9.5) {
          if (zVal < 4.8) {
            battingZoneOpacity = (zVal - 2.8) / 2.0; // fade in over 2m
          } else if (zVal <= 8.84) {
            battingZoneOpacity = 1.0;
          } else {
            battingZoneOpacity = Math.max(0.0, 1.0 - (zVal - 8.84) / 0.66); // quick fade out past wickets
          }
        }

        const heightVal = Math.max(0.0, this.ball.position.y);
        const heightFactorVal = Math.max(0.0, Math.min(1.0, heightVal / 2.0)); // 0 at ground, 1 at 2m high

        const baseOpacityVal = 0.72 - heightFactorVal * 0.52; // darker closer to ground (0.72 vs 0.20)
        const finalOpacityVal = baseOpacityVal * battingZoneOpacity;

        const baseRadiusVal = 0.05 + heightFactorVal * 0.11; // smaller closer to ground (5cm vs 16cm)
        this.ballShadow.material.opacity = finalOpacityVal;
        this.ballShadow.scale.set(baseRadiusVal / 0.08, baseRadiusVal / 0.08, 1);
      }

      // Far-distance readability scale boost (larger when far, scaling to normal near bat)
      if (this.ball) {
        const zVal = this.ball.position.z;
        let distScale = 1.0;
        if (zVal < 7.0) {
          const t = Math.max(0.0, Math.min(1.0, (zVal - (-11.2)) / (7.0 - (-11.2))));
          distScale = 1.8 - t * 0.8; // 1.8x at release, 1.0x at Z=7.0
        } else {
          distScale = 1.0 + Math.max(0.0, Math.min(1.0, (zVal - 7.0) / 2.0)) * 0.22;
        }
        this.ball.scale.set(distScale, distScale, distScale);
      }

      // Rotate the ball in flight to make the seam spin dynamically
      this.ball.rotation.x += 15 * ballDt; // forward roll
      if (this.spinVal) {
        this.ball.rotation.y += this.spinVal * 5 * ballDt; // spin deflection roll
      } else {
        this.ball.rotation.y += 3 * ballDt; // default wobble
      }

      // Practice Nets Cage Collisions
      if (this.gameMode === 'practice') {
        const ballRadius = 0.048;
        const netWidth = 2.25;
        const netHeight = 4.0;
        const netLength = 13.0;

        // Collision with Left/Right side nets
        if (Math.abs(this.ball.position.x) >= netWidth - ballRadius && Math.abs(this.ball.position.z) <= netLength) {
          this.ball.position.x = Math.sign(this.ball.position.x) * (netWidth - ballRadius);
          this.ballVelocity.x = -this.ballVelocity.x * 0.35; // Bounce with dampening
          this.ballVelocity.z *= 0.85; // Sliding friction
          this.ballVelocity.y *= 0.85;
          const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
          const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
          this.playSound('bounce', bounceVol);
          this.postStrikeBounced = true;
        }

        // Collision with Back net behind stumps
        if (this.ball.position.z >= netLength - ballRadius && Math.abs(this.ball.position.x) <= netWidth) {
          this.ball.position.z = netLength - ballRadius;
          this.ballVelocity.z = -this.ballVelocity.z * 0.35;
          this.ballVelocity.x *= 0.85;
          this.ballVelocity.y *= 0.85;
          const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
          const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
          this.playSound('bounce', bounceVol);
          this.postStrikeBounced = true;
        }

        // Collision with Front net (by the bowling machine)
        if (this.ball.position.z <= -netLength + ballRadius && Math.abs(this.ball.position.x) <= netWidth) {
          this.ball.position.z = -netLength + ballRadius;
          this.ballVelocity.z = -this.ballVelocity.z * 0.35;
          this.ballVelocity.x *= 0.85;
          this.ballVelocity.y *= 0.85;
          const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
          const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
          this.playSound('bounce', bounceVol);
          this.postStrikeBounced = true;
        }

        // Collision with Roof net
        if (this.ball.position.y >= netHeight - ballRadius && Math.abs(this.ball.position.x) <= netWidth && Math.abs(this.ball.position.z) <= netLength) {
          this.ball.position.y = netHeight - ballRadius;
          this.ballVelocity.y = -this.ballVelocity.y * 0.35;
          this.ballVelocity.x *= 0.85;
          this.ballVelocity.z *= 0.85;
          const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
          const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
          this.playSound('bounce', bounceVol);
          this.postStrikeBounced = true;
        }
      }

      if (this.collisionDetected) {
        this.hitPathPoints.push(this.ball.position.clone());
      } else {
        this.deliveryPathPoints.push(this.ball.position.clone());
      }

      // 2. Pitch Marker fade out as the ball approaches it
      if (this.pitchMarker && this.pitchMarker.visible) {
        if (this.ball.position.z >= this.pitchMarker.position.z) {
          this.pitchMarker.visible = false;
        } else {
          // Fade out based on distance to bounce point
          const dist = this.pitchMarker.position.z - this.ball.position.z;
          this.pitchMarker.material.opacity = Math.max(0, Math.min(0.7, dist / 4.0));
        }
      }

      const ballRadius = 0.048;
      if (this.ball.position.y <= ballRadius && this.ballVelocity.y < 0) {
        if (this.collisionDetected) {
          // Post-strike hit physics: let the ball bounce and roll naturally
          this.ball.position.y = ballRadius;
          this.postStrikeBouncedThisFrame = true; // Set bounce flag to be applied after catch checks this frame
          // Ground rolling friction (normalized to 60fps baseline)
          const frictionScale = Math.pow(this.groundFriction, ballDt * 60);
          this.ballVelocity.x *= frictionScale;
          this.ballVelocity.z *= frictionScale;
          if (Math.abs(this.ballVelocity.y) > 0.5) {
            this.ballVelocity.y = -this.ballVelocity.y * this.grassBounceRestitution; // Dampened grass bounce
            const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
            const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
            this.playSound('bounce', bounceVol);
          } else {
            this.ballVelocity.y = 0; // Roll on ground
          }
        } else {
          // Pre-strike delivery bounce logic
          const onPitch = Math.abs(this.ball.position.x) < 1.5 && Math.abs(this.ball.position.z) < 11;
          if (onPitch) {
            if (this.ballHasBounced) {
              // Already bounced once! A second bounce before the crease is a dead ball/double bounce.
              if (this.ball.position.z < 11.0) {
                this.ballInFlight = false;
                if (this.pitchMarker) this.pitchMarker.visible = false;
                if (!this.isReplica) {
                  this.ledMat.color.set('#ef4444');
                  this.addRunsLog(0);
                  this.onGameEvent('status', 'Dead Ball (Double Bounce)');
                  this.onGameEvent('runs-log', this.runsLog);
                }
                return;
              }
            }
            this.handleBallBounce(this.ball.position, this.ballVelocity, this.targetY, this.pitchMarker ? this.pitchMarker.position.z : 2.5, false);
            this.ballHasBounced = true;
            const bounceDist = this.ball.position.distanceTo(new THREE.Vector3(0, 0.048, 8.84));
            const bounceVol = Math.max(0.05, Math.min(1.0, 1.0 - bounceDist / 35.0));
            this.playSound('bounce', bounceVol);

            // Restore normal gravity after bounce to ensure the ball carries smoothly and doesn't double-bounce
            this.currentBallGravity = this.gravity;

            if (this.pitchMarker) {
              this.pitchMarker.visible = false;
            }
          } else {
            // Bounced off pitch before strike -> Dead Ball
            this.ballInFlight = false;
            if (this.pitchMarker) this.pitchMarker.visible = false;
            if (!this.isReplica) {
              this.ledMat.color.set('#ef4444');
              this.addRunsLog(0);
              this.onGameEvent('status', 'Dead Ball (Off Pitch)');
              this.onGameEvent('runs-log', this.runsLog);
            }
            return;
          }
        }
      }

      if (!this.isReplica) {
        this.checkCollisions(dt);

        if (this.collisionDetected) {
          let wasCaught = false;
          if (!this.postStrikeBounced) {
            for (const fielder of this.fielders) {
              let canCatch = false;
              
              if (fielder.name === 'Wicketkeeper' || fielder.name === 'First Slip') {
                // Keeper and Slip catching check (minimum height 0.9m for waist-height catches)
                const diffX = Math.abs(this.ball.position.x - fielder.position.x);
                const diffZ = Math.abs(this.ball.position.z - fielder.position.z);
                if (diffX < 0.85 && diffZ < 1.1 && this.ball.position.y >= 0.9 && this.ball.position.y < 3.5) {
                  canCatch = true;
                }
              } else {
                // Standard fielders catch checking (wider catch radius 1.3m and vertical range for waist-height catches, min height 0.9m)
                const distXZ = Math.sqrt(
                  Math.pow(this.ball.position.x - fielder.position.x, 2) +
                  Math.pow(this.ball.position.z - fielder.position.z, 2)
                );
                if (distXZ < 1.3 && this.ball.position.y >= 0.9 && this.ball.position.y < 3.5) {
                  canCatch = true;
                }
              }

              if (canCatch) {
                this.ballInFlight = false;
                this.gameStatus = 'wicket';
                /* Muted [BALL OWNER] log */
                /* Muted [WICKET SOURCE] log */
                this.ledMat.color.set('#ef4444');
                this.playSound('wickets');
                this.onGameEvent('haptic', 'wicket');
                this.addRunsLog('W');
                if (this.gameMode === 'duel') {
                  console.log(
                    "[SCORE SOURCE]",
                    {
                      isReplica: this.isReplica,
                      score: this.score,
                      runs: -5
                    }
                  );
                } else {
                  this.onGameEvent('score', this.score);
                }
                this.onGameEvent('status', `CAUGHT OUT! (${fielder.name})`);
                this.onGameEvent('runs-log', this.runsLog);
                
                // Set the catching fielder's state to celebrating and freeze the ball in their hands
                fielder.state = 'celebrating';
                
                // Calculate direction from fielder to batsman to offset the ball in front of them (so it doesn't render inside their head/body)
                const dirToPitch = new THREE.Vector3(0, 0, 8.84).sub(fielder.position).normalize();
                this.ball.position.copy(fielder.position).addScaledVector(dirToPitch, 0.28);
                this.ball.position.y = 1.55; // Place at hands level
                this.ballVelocity.set(0, 0, 0);
                // Keeping the ball visible so the fielder is seen holding it.

                this.wicketType = 'caught';
                this.lastDismissalType = 'caught';
                this.catchingFielder = fielder;
                this.onGameEvent('wicket-type', { type: 'caught', fielder: fielder.name });

                wasCaught = true;
                break;
              }
            }
          }
          
          // Apply ground bounce state after the catch checks for this frame are completed
          if (this.postStrikeBouncedThisFrame) {
            this.postStrikeBounced = true;
            this.postStrikeBouncedThisFrame = false;
          }

          if (!wasCaught) {
            this.calculateRuns();
          }
        } else {
          let hitStumps = false;
          if (this.prevBallPos && this.prevBallPos.z < 11.01 && this.ball.position.z >= 11.01) {
            const t = (11.01 - this.prevBallPos.z) / (this.ball.position.z - this.prevBallPos.z);
            const xAtWickets = this.prevBallPos.x + t * (this.ball.position.x - this.prevBallPos.x);
            const yAtWickets = this.prevBallPos.y + t * (this.ball.position.y - this.prevBallPos.y);
            
            if (Math.abs(xAtWickets) < 0.15 && yAtWickets < 0.74) {
              hitStumps = true;
            }
          } else {
            // Fallback static check
            hitStumps = this.ball.position.z >= 10.97 && 
                        this.ball.position.z <= 11.05 &&
                        Math.abs(this.ball.position.x) < 0.13 &&
                        this.ball.position.y < 0.74;
          }

          if (hitStumps) {
            this.ballInFlight = false;
            this.gameStatus = 'wicket';
            /* Muted [BALL OWNER] log */
            /* Muted [WICKET SOURCE] log */
            this.ledMat.color.set('#ef4444');
            this.playSound('wicket');
            this.onGameEvent('haptic', 'wicket');
            this.addRunsLog('W');
            if (this.gameMode === 'duel') {
              console.log(
                "[SCORE SOURCE]",
                {
                  isReplica: this.isReplica,
                  score: this.score,
                  runs: -5
                }
              );
            } else {
              this.onGameEvent('score', this.score);
            }
            this.onGameEvent('status', 'BOWLED! OUT!');
            this.onGameEvent('runs-log', this.runsLog);

            this.wicketType = 'bowled';
            this.lastDismissalType = 'bowled';
            if (this.batGroup) this.batGroup.visible = false;
            this.onGameEvent('wicket-type', { type: 'bowled' });

            this.bailsFlying = true;
            this.bail1.matrixAutoUpdate = true;
            this.bail2.matrixAutoUpdate = true;
            this.bail1Vel.set(-1.2 - Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
            this.bail2Vel.set(1.2 + Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
          }

          if (this.ball.position.z > 11.5) {
            this.ballInFlight = false;
            this.gameStatus = 'missed';
            this.ledMat.color.set('#ef4444');
            this.addRunsLog(0);
            this.onGameEvent('status', 'Missed');
            this.onGameEvent('runs-log', this.runsLog);
          } else if (this.ballVelocity.length() < 0.15) {
            this.ballInFlight = false;
            this.gameStatus = 'missed';
            this.ledMat.color.set('#ef4444');
            this.addRunsLog(0);
            this.onGameEvent('status', 'Missed (Dead Ball)');
            this.onGameEvent('runs-log', this.runsLog);
          }
        }
      } else {
        // Replica instances simple stop logic: stops rolling or out of boundaries
        const dX = this.ball.position.x;
        const dZ = this.ball.position.z - 4.0;
        const distance = Math.sqrt(dX * dX + dZ * dZ);
        if (distance >= 35.0 || this.ballFlightTime > 6.0 || (this.collisionDetected && this.ballVelocity.length() < 0.15 && this.ball.position.y < 0.15)) {
          this.ballInFlight = false;
          this.ballFlightTime = 0;
        }
      }
      }
    }

    // Update ball meteor trail (survival mode only, after ball is hit)
    if (this.gameMode === 'survival') {
      if (this.ball && this.ballInFlight && this.collisionDetected && this.ballState === 'delivered' && !this.postStrikeBounced) {
        this.trailHistory.push(this.ball.position.clone());
        if (this.trailHistory.length > 60) {
          this.trailHistory.shift();
        }
      } else {
        // Slowly shrink/fade trail when ball is dead, caught or fielded, or has bounced
        if (this.trailHistory && this.trailHistory.length > 0) {
          this.trailHistory.shift();
          if (this.trailHistory.length > 0) this.trailHistory.shift(); // fade twice as fast when dead/bounced
        }
      }

      // Position, size, color and fade meshes (pool pre-allocated in _initTrailMeshes — no per-frame allocation)
      for (let i = 0; i < this.trailMeshes.length; i++) {
        const mesh = this.trailMeshes[i];
        if (i < this.trailHistory.length) {
          mesh.position.copy(this.trailHistory[i]);
          mesh.visible = true;

          // Distance from the center of the pitch (0, 0, 4.0), 1-run boundary is at 6.0m
          const dX = mesh.position.x;
          const dZ = mesh.position.z - 4.0;
          const distanceFromCenter = Math.sqrt(dX * dX + dZ * dZ);
          
          let visibilityFactor = 0.0;
          if (distanceFromCenter > 6.0) {
            visibilityFactor = Math.min(1.0, (distanceFromCenter - 6.0) / 8.0); // Reach full opacity 8m past the boundary
          }

          const fade = i / this.trailHistory.length; // 0 (tail) to 1 (head)
          const scaleVal = 0.4 + 0.8 * fade; // Toned down tubular scaling
          mesh.scale.set(scaleVal, scaleVal, scaleVal);

          // Faint dark red meteor trail (max 0.2 opacity)
          mesh.material.color.set('#7f1d1d'); // Faint dark red (Tailwind red-900)
          mesh.material.opacity = 0.2 * fade * visibilityFactor;
        } else {
          mesh.visible = false;
        }
      }
    }

    // Bail physics
    if (this.bailsFlying) {
      this.bail1Vel.y -= this.gravity * dt;
      this.bail1.position.addScaledVector(this.bail1Vel, dt);
      this.bail1.rotation.x += 10 * dt;
      this.bail1.rotation.y += 5 * dt;
      if (this.bail1.position.y < 0.01) {
        this.bail1.position.y = 0.01;
        this.bail1Vel.set(0, 0, 0);
      }

      this.bail2Vel.y -= this.gravity * dt;
      this.bail2.position.addScaledVector(this.bail2Vel, dt);
      this.bail2.rotation.x -= 8 * dt;
      this.bail2.rotation.z += 6 * dt;
      if (this.bail2.position.y < 0.01) {
        this.bail2.position.y = 0.01;
        this.bail2Vel.set(0, 0, 0);
      }
    }

    // Screen shake status is updated in the final camera positioning block at the end of animate()

    if (wasBallInFlight && !this.ballInFlight) {
      // Determine final runs and wicket outcome when the ball stops
      const lastOutcome = this.runsLog.length > 0 ? this.runsLog[this.runsLog.length - 1] : 0;
      const runs = typeof lastOutcome === 'number' ? lastOutcome : 0;
      const wicket = lastOutcome === 'W' || this.wicketType !== 'none';

      if (this.currentDeliveryEval) {
        this.currentDeliveryEval.runs = runs;
        this.currentDeliveryEval.wicket = wicket;
        this.currentDeliveryEval.timingMessage = this.currentDeliveryEval.timingMessage || this.gameStatus || 'Played';
        this.recordGameplayStats(this.currentDeliveryEval);
        this.currentDeliveryEval = null;
      }

      /* Muted [BALL OWNER] log */
      this.showHawkEyePaths();
      if (this.onGameEvent) {
        this.onGameEvent('ball-stopped');
      }
    }

    // ── Bowler Arm-Swing Animation (All Modes) ──────────────────
    if (this.bowlerShoulderPivot) {
      if (this.bowlerAnimTime !== undefined && this.bowlerAnimTime < 0.4) {
        this.bowlerAnimTime += dt;
        
        // Swing arm forward from Math.PI * 0.8 down to -Math.PI * 0.2
        const progress = Math.min(1.0, this.bowlerAnimTime / 0.3); // swing takes 0.3s
        const angle = Math.PI * 0.8 - progress * (Math.PI * 1.0);
        this.bowlerShoulderPivot.rotation.x = angle;

        if (this.bowlerAnimTime >= 0.15) {
          if (this.fakeBall) this.fakeBall.visible = false;
        }
      } else if (this.gameStatus === 'bowling' || !this.collisionDetected) {
        // Reset to idle bowling stance
        this.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
        if (this.fakeBall) this.fakeBall.visible = true;
        this.bowlerAnimTime = undefined;
      } else {
        // Hide fake ball when bowler is fielding
        if (this.fakeBall) this.fakeBall.visible = false;
      }
    }

    // ── Fielder AI and Animations (Survival Mode/Stadium games) ───────────
    if (this.fielders && this.fielders.length > 0) {
      let nearestFielder = null;
      let chasingFielders = [];

      // Only chase the ball if it is in flight AND has been hit (post-strike) and has not been snapped yet
      if (this.ball && this.ballInFlight && this.collisionDetected && this.ballState === 'delivered') {
        const sortedFielders = this.fielders
          .filter(f => f.name !== 'Wicketkeeper') // Wicketkeeper stays stationary
          .map(f => {
            const anticipatedTarget = this.getAnticipatedTarget(f.position, f.speed);
            return { fielder: f, dist: f.position.distanceTo(anticipatedTarget) };
          })
          .sort((a, b) => a.dist - b.dist);

        if (sortedFielders.length > 0) {
          nearestFielder = sortedFielders[0].fielder;
          // Only the single closest fielder chases the ball to prevent them from moving together
          chasingFielders = sortedFielders.slice(0, 1).map(item => item.fielder);
        }
      }

      this.fielders.forEach(f => {
        if (f.name === 'Wicketkeeper') {
          // Keep Wicketkeeper stationary at initial position
          f.position.copy(f.initialPosition);
          if (f.state === 'celebrating') {
            // Waving arms, look at batsman and raise arms to hold the ball
            f.mesh.lookAt(0, f.mesh.position.y, 8.84);
            f.leftLeg.rotation.x = 0;
            f.rightLeg.rotation.x = 0;
            f.leftArm.rotation.x = -Math.PI * 0.85; // Raise arms up
            f.rightArm.rotation.x = -Math.PI * 0.85; // Raise arms up
          } else {
            f.state = 'idle';
            f.leftLeg.rotation.x = 0;
            f.rightLeg.rotation.x = 0;
            f.leftArm.rotation.x = 0;
            // Only recompute lookAt on state change (idle WK never moves, so this fires once)
            if (f._lastLookState !== 'wk-idle') {
              f.mesh.lookAt(0, f.mesh.position.y, -11.8); // Face bowler end
              f._lastLookState = 'wk-idle';
            }
          }
          return;
        }

        if (f.isBowler && (this.gameStatus === 'bowling' || !this.collisionDetected)) {
          // Keep bowler in place and looking at batsman during delivery
          f.state = 'idle';
          f.position.copy(f.initialPosition);
          f.leftLeg.rotation.x = 0;
          f.rightLeg.rotation.x = 0;
          f.leftArm.rotation.x = 0;
          f.mesh.rotation.set(0, 0, 0); // Face the batsman
          return;
        }

        if (f.state === 'celebrating') {
          f.mesh.lookAt(0, f.mesh.position.y, 8.84); // look at batsman
        } else if ((this.ballState === 'snapped-to-fielder' || this.ballState === 'thrown-to-bowler') && f === this.retrievingFielder) {
          if (f.isBowler) {
            // Bowler runs back to the crease immediately when throwing / after fielding
            const dir = new THREE.Vector3(f.initialPosition.x - f.position.x, 0, f.initialPosition.z - f.position.z);
            const distXZ = dir.length();
            if (distXZ > 0.05) {
              f.state = 'returning';
              dir.normalize();
              const moveDist = f.speed * dt;
              if (moveDist >= distXZ) {
                f.position.copy(f.initialPosition);
                f.state = 'idle';
              } else {
                f.position.addScaledVector(dir, moveDist);
              }
              f.mesh.lookAt(f.initialPosition.x, f.mesh.position.y, f.initialPosition.z);
              f.animationTime += dt * 15;
            } else {
              f.state = 'idle';
            }
          } else {
            f.state = 'idle';
            f.mesh.lookAt(0, f.mesh.position.y, -11.8); // look at bowler crease when throwing
          }
        } else if (chasingFielders.includes(f)) {
          const anticipatedTarget = this.getAnticipatedTarget(f.position, f.speed);
          const dir = new THREE.Vector3(anticipatedTarget.x - f.position.x, 0, anticipatedTarget.z - f.position.z);
          const distXZ = dir.length();
          if (distXZ > 0.05) {
            f.state = 'chasing';
            f._lastLookState = 'moving'; // reset so idle transition re-fires lookAt once
            dir.normalize();
            const moveDist = f.speed * dt;
            if (moveDist >= distXZ) {
              f.position.x = anticipatedTarget.x;
              f.position.z = anticipatedTarget.z;
              f.state = 'idle';
            } else {
              f.position.addScaledVector(dir, moveDist);
            }
            f.mesh.lookAt(anticipatedTarget.x, f.mesh.position.y, anticipatedTarget.z);
            f.animationTime += dt * 15;
          } else {
            f.state = 'idle';
          }

          // Shitty fielding retrieval check: snap ball if close enough in 2D (horizontal < 0.8) and height is reasonable. Only allowed if ball has bounced!
          // Only the absolute closest fielder (nearestFielder) fields the ball to prevent double fielding
          // Only field balls that are still actively moving (velocity >= 0.20)
          const distXZToBall = f.position.distanceTo(new THREE.Vector3(this.ball.position.x, f.position.y, this.ball.position.z));
          if (!this.isReplica && f === nearestFielder && distXZToBall < 0.8 && this.ball.position.y < 1.5 && this.ballState === 'delivered' && this.postStrikeBounced && this.ballVelocity.length() >= 0.50) {
            /* Muted [BALL OWNER] log */
            this.ballState = 'snapped-to-fielder';
            this.retrievingFielder = f;
            this.fielderRetrieveTimer = 0.0;
            this.ledMat.color.set('#ef4444');
            if (this.pitchMarker) this.pitchMarker.visible = false;

            const dX = this.ball.position.x;
            const dZ = this.ball.position.z - 4.0;
            const distance = Math.sqrt(dX * dX + dZ * dZ);
            let runs = 0;
            if (distance > 15) runs = 2;
            else if (distance > 6) runs = 1;

            if (this.gameMode !== 'duel') {
              this.score += runs;
            }
            console.log(
              "[SCORE SOURCE]",
              {
                isReplica: this.isReplica,
                score: this.score,
                runs
              }
            );
            this.addRunsLog(runs); // Use addRunsLog instead of direct runsLog.push to update the Jumbotron

            const runsStr = runs === 0 ? `Fielded by ${f.name} (Dot Ball)` : `Fielded by ${f.name} (+${runs} Run${runs > 1 ? 's' : ''})`;
            this.onGameEvent('status', runsStr);
            this.onGameEvent('score', this.score);
            this.onGameEvent('runs-log', this.runsLog);
          }
        } else {
          // Returning or wandering behavior
          const distToInitial = f.position.distanceTo(f.initialPosition);
          
          if (distToInitial > 0.15 && f.state !== 'wandering') {
            const dir = new THREE.Vector3(f.initialPosition.x - f.position.x, 0, f.initialPosition.z - f.position.z);
            const distXZ = dir.length();
            if (distXZ > 0.05) {
              f.state = 'returning';
              f._lastLookState = 'moving'; // reset so idle transition re-fires lookAt once
              dir.normalize();
              const moveDist = (f.speed * 0.7) * dt;
              if (moveDist >= distXZ) {
                f.position.copy(f.initialPosition);
                f.state = 'idle';
                f.wanderTimer = Math.random() * 10 + 5;
              } else {
                f.position.addScaledVector(dir, moveDist);
              }
              f.mesh.lookAt(f.initialPosition.x, f.mesh.position.y, f.initialPosition.z);
              f.animationTime += dt * 10;
            } else {
              f.position.copy(f.initialPosition);
              f.state = 'idle';
              f.wanderTimer = Math.random() * 10 + 5;
            }
          } else {
            // Wandering or Idle state
            if (f.state === 'wandering' && f.wanderTarget) {
              const dir = new THREE.Vector3(f.wanderTarget.x - f.position.x, 0, f.wanderTarget.z - f.position.z);
              const distXZ = dir.length();
              if (distXZ > 0.05) {
                dir.normalize();
                const moveDist = 0.8 * dt; // wander slowly
                f.position.addScaledVector(dir, moveDist);
                f.mesh.lookAt(f.wanderTarget.x, f.mesh.position.y, f.wanderTarget.z);
                f.animationTime += dt * 5;
              } else {
                f.position.copy(f.wanderTarget);
                f.state = 'idle';
                f.wanderTimer = Math.random() * 20 + 15; // stay idle for 15 to 35 seconds
              }
            } else {
              // Idle state
              f.state = 'idle';
              // Only recompute lookAt matrix when transitioning into idle (avoids 8× per-frame matrix rebuild)
              if (f._lastLookState !== 'idle') {
                f.mesh.lookAt(0, f.mesh.position.y, 8.84); // look at batsman
                f._lastLookState = 'idle';
              }
              
              f.wanderTimer -= dt;
              if (f.wanderTimer <= 0 && !this.ballInFlight) {
                const angle = Math.random() * Math.PI * 2;
                const dist = Math.random() * 1.5; // small wander radius
                f.wanderTarget = new THREE.Vector3(
                  f.initialPosition.x + dist * Math.cos(angle),
                  f.initialPosition.y,
                  f.initialPosition.z + dist * Math.sin(angle)
                );
                f.state = 'wandering';
              }
            }
          }
        }

        // Swaying stick legs animation based on speed / state
        if (f.state === 'idle') {
          f.leftLeg.rotation.x = 0;
          f.rightLeg.rotation.x = 0;
          f.leftArm.rotation.x = 0;
          if (f !== this.retrievingFielder || (this.ballState !== 'snapped-to-fielder' && this.ballState !== 'thrown-to-bowler')) {
            f.rightArm.rotation.x = 0;
          }
        } else if (f.state === 'celebrating') {
          f.leftLeg.rotation.x = 0;
          f.rightLeg.rotation.x = 0;
          f.leftArm.rotation.x = -Math.PI * 0.85; // Raise arms up
          f.rightArm.rotation.x = -Math.PI * 0.85; // Raise arms up
        } else {
          const swayAmt = f.state === 'chasing' ? 0.6 : 0.4;
          f.leftLeg.rotation.x = Math.sin(f.animationTime) * swayAmt;
          f.rightLeg.rotation.x = -Math.sin(f.animationTime) * swayAmt;
          f.leftArm.rotation.x = -Math.sin(f.animationTime) * (swayAmt * 0.6);
          f.rightArm.rotation.x = Math.sin(f.animationTime) * (swayAmt * 0.6);
        }
      });
    }

    // ── Cloud Drift Animation ─────────────────────────────────────────────
    if (this.clouds) {
      this.clouds.forEach(c => {
        c.mesh.position.x += c.speed * dt;
        // Wrap around if they drift too far out
        if (c.mesh.position.x > 65) {
          c.mesh.position.x = -65;
        }
      });
    }

    // Screen shake update
    if (this.screenShake > 0.01) {
      this.screenShake *= 0.88;
    }

    const defaultTarget = new THREE.Vector3(this.cameraLookOffsetX || 0, 0.1, 4.0);
    let targetCamPos = this.cameraBasePos.clone();
    let targetLookAt = defaultTarget.clone();

    if (this.gameStatus === 'wicket' && this.wicketType === 'caught' && this.catchingFielder) {
      // Caught out killcam: center camera on the fielder
      const fPos = this.catchingFielder.position;
      targetLookAt.copy(fPos).y += 1.35; // Look at fielder's head/chest
      
      const pitchCenter = new THREE.Vector3(0, 1.0, 4.0);
      const dirToCenter = new THREE.Vector3().subVectors(pitchCenter, fPos).normalize();
      // Position the camera 3.5m towards center, slightly elevated
      targetCamPos.copy(fPos).addScaledVector(dirToCenter, 3.5);
      targetCamPos.y = fPos.y + 1.6; // camera height
      
      const zoomSpeed = 1 - Math.exp(-3.5 * dt);
      this.camera.position.lerp(targetCamPos, zoomSpeed);
      this.cameraLookTarget.lerp(targetLookAt, zoomSpeed);
    } else if (this.gameStatus === 'wicket' && this.wicketType === 'bowled') {
      // Bowled out camera: look at the striker's stumps
      targetLookAt.set(0, 0.5, 11.01);
      const zoomSpeed = 1 - Math.exp(-3.5 * dt);
      this.cameraLookTarget.lerp(targetLookAt, zoomSpeed);
      this.camera.position.copy(this.cameraBasePos);
    } else {
      // Normal camera positioning with screen shake
      if (this.screenShake > 0.01) {
        this.camera.position.x = this.cameraBasePos.x + (Math.random() - 0.5) * this.screenShake;
        this.camera.position.y = this.cameraBasePos.y + (Math.random() - 0.5) * this.screenShake;
        this.camera.position.z = this.cameraBasePos.z;
      } else {
        this.camera.position.copy(this.cameraBasePos);
      }
      
      if (this.ball && this.ballInFlight && this.collisionDetected) {
        const trackingSpeed = 1 - Math.exp(-2.2 * dt);
        this.cameraLookTarget.lerp(this.ball.position, trackingSpeed);
      } else {
        const returnSpeed = 1 - Math.exp(-4 * dt);
        this.cameraLookTarget.lerp(defaultTarget, returnSpeed);
      }
    }
    this.camera.lookAt(this.cameraLookTarget);

    // On-demand shadow updates during active gameplay (saves draw calls on idle/menus)
    const isGameplayActive = this.ballInFlight || this.bowlerRunupActive || this.bailsFlying || (this.fielders && this.fielders.some(f => f.state !== 'idle'));
    if (isGameplayActive && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
  }

  onResize() {
    this.width = this.container.clientWidth || window.innerWidth;
    this.height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Re-apply DPR cap on resize
    this.renderer.setSize(this.width, this.height);
  }

  _initTrailMeshes() {
    // Pre-allocate the full survival mode ball-trail mesh pool.
    // Tubular shape using overlapping spheres
    const TRAIL_MAX = 60;
    const trailGeo = new THREE.SphereGeometry(0.06, 12, 12); // Smooth sphere geometry for tubular overlap
    for (let i = 0; i < TRAIL_MAX; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, color: '#7f1d1d' });
      const mesh = new THREE.Mesh(trailGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.trailMeshes.push(mesh);
    }
  }

  destroy() {
    this.isDestroyed = true;
    if (this.boundOnResize) {
      window.removeEventListener('resize', this.boundOnResize);
    }
    if (this.boundMouseMove) {
      window.removeEventListener('mousemove', this.boundMouseMove);
    }
    if (this.boundKeyDown) {
      window.removeEventListener('keydown', this.boundKeyDown);
    }
    if (this.boundKeyUp) {
      window.removeEventListener('keyup', this.boundKeyUp);
    }
    if (this.jumbotronTimeout) {
      clearTimeout(this.jumbotronTimeout);
    }
    if (this.renderer && this.renderer.domElement) {
      if (this.boundCanvasClick) {
        this.renderer.domElement.removeEventListener('click', this.boundCanvasClick);
      }
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
      this.container.removeChild(this.renderer.domElement);
      this.renderer.domElement.remove();
    }
    if (this.trailMeshes) {
      this.trailMeshes.forEach(mesh => this.scene.remove(mesh));
      this.trailMeshes = [];
    }
    this.clearPreviewPath();
    if (this.preBounceLine) {
      this.scene.remove(this.preBounceLine);
      this.preBounceLine = null;
    }
    if (this.postBounceLines) {
      this.postBounceLines.forEach(line => this.scene.remove(line));
      this.postBounceLines = [];
    }
    if (this.hawkEyeMeshes) {
      this.hawkEyeMeshes.forEach(mesh => this.scene.remove(mesh));
      this.hawkEyeMeshes = [];
    }
  }

  showHawkEyePaths() {
    // Clear preview path so it is replaced by the bold Hawk-Eye path
    this.clearPreviewPath();

    // Clear old HawkEye meshes just in case
    if (this.hawkEyeMeshes) {
      this.hawkEyeMeshes.forEach(mesh => this.scene.remove(mesh));
      this.hawkEyeMeshes = [];
    }

    // Helper to create a tube mesh
    const createTubeMesh = (points, colorCode, opacityVal) => {
      if (points.length < 2) return null;
      
      // Remove duplicate consecutive points
      const cleanPoints = [];
      points.forEach(p => {
        if (cleanPoints.length === 0 || cleanPoints[cleanPoints.length - 1].distanceTo(p) > 0.01) {
          cleanPoints.push(p);
        }
      });
      if (cleanPoints.length < 2) return null;

      const curve = new THREE.CatmullRomCurve3(cleanPoints);
      const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.025, 6, false); // 32 vs 64 segments: ~40% fewer tris, indistinguishable at view distance
      const tubeMat = new THREE.MeshStandardMaterial({
        color: colorCode,
        emissive: colorCode,
        emissiveIntensity: 0.8,
        roughness: 0.2,
        metalness: 0.1,
        transparent: true,
        opacity: opacityVal,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(tubeGeo, tubeMat);
      mesh.castShadow = true;
      this.scene.add(mesh);
      return mesh;
    };

  }

  adjustView(direction) {
    if (direction === 'left') {
      this.cameraLookOffsetX -= 0.5;
    } else if (direction === 'right') {
      this.cameraLookOffsetX += 0.5;
    } else if (direction === 'reset') {
      this.cameraLookOffsetX = 0;
    }
    // Clamp to a reasonable horizontal pan range
    this.cameraLookOffsetX = Math.max(-5.0, Math.min(5.0, this.cameraLookOffsetX));
  }

  clearPreviewPath() {
    if (this.preBounceLine) this.preBounceLine.visible = false;
    if (this.postBounceLines) {
      this.postBounceLines.forEach(line => { line.visible = false; });
    }
  }

  predictTrajectory(vx, vy, vz, targetY, bounceZ) {
    this.clearPreviewPath();

    let pos = this._tmpVec1.set(0, 2.0, -11.2);
    let vel = this._tmpVec2.set(vx, vy, vz);
    let hasBounced = false;
    let bounceIndex = -1;
    const dt = 0.01;
    const ballRadius = 0.048;
    let pointsCount = 0;

    for (let i = 0; i < 500; i++) {
      this._trajectoryPoints[i].copy(pos);
      pointsCount = i + 1;

      this._previewHasBounced = hasBounced;
      this.integrateBallPhysics(pos, vel, dt, true);

      if (pos.y <= ballRadius && vel.y < 0) {
        this.handleBallBounce(pos, vel, targetY, bounceZ, true);
        hasBounced = true;
        bounceIndex = i;
      }

      if (pos.z > 14.5) {
        if (i < 499) {
          this._trajectoryPoints[i + 1].copy(pos);
          pointsCount = i + 2;
        }
        break;
      }
    }

    if (this.showPreviewPath && pointsCount >= 2) {
      if (bounceIndex !== -1 && bounceIndex < pointsCount - 1) {
        // 1. Update Pre-bounce line
        const preCount = bounceIndex + 1;
        if (this.preBounceLine) {
          const prePositions = this.preBounceLine.geometry.attributes.position.array;
          for (let i = 0; i < preCount; i++) {
            const pt = this._trajectoryPoints[i];
            prePositions[i * 3] = pt.x;
            prePositions[i * 3 + 1] = pt.y;
            prePositions[i * 3 + 2] = pt.z;
          }
          this.preBounceLine.geometry.attributes.position.needsUpdate = true;
          this.preBounceLine.geometry.setDrawRange(0, preCount);
          this.preBounceLine.visible = true;
        }

        // 2. Update Post-bounce line segments
        const postStart = bounceIndex;
        const postCount = pointsCount - postStart;
        const numSegments = 8;
        const ptsPerSeg = Math.max(2, Math.ceil(postCount / numSegments));
        
        for (let s = 0; s < numSegments; s++) {
          const segLine = this.postBounceLines[s];
          if (!segLine) continue;
          
          const startIdx = postStart + s * (ptsPerSeg - 1);
          if (startIdx >= pointsCount - 1) {
            segLine.visible = false;
            continue;
          }
          const endIdx = Math.min(pointsCount, startIdx + ptsPerSeg);
          const segPositions = segLine.geometry.attributes.position.array;
          const segCount = endIdx - startIdx;
          
          for (let i = 0; i < segCount; i++) {
            const pt = this._trajectoryPoints[startIdx + i];
            segPositions[i * 3] = pt.x;
            segPositions[i * 3 + 1] = pt.y;
            segPositions[i * 3 + 2] = pt.z;
          }
          segLine.geometry.attributes.position.needsUpdate = true;
          segLine.geometry.setDrawRange(0, segCount);
          segLine.visible = true;
        }
      } else {
        // Entire line as pre-bounce if no bounce detected
        if (this.preBounceLine) {
          const prePositions = this.preBounceLine.geometry.attributes.position.array;
          for (let i = 0; i < pointsCount; i++) {
            const pt = this._trajectoryPoints[i];
            prePositions[i * 3] = pt.x;
            prePositions[i * 3 + 1] = pt.y;
            prePositions[i * 3 + 2] = pt.z;
          }
          this.preBounceLine.geometry.attributes.position.needsUpdate = true;
          this.preBounceLine.geometry.setDrawRange(0, pointsCount);
          this.preBounceLine.visible = true;
        }
        
        if (this.postBounceLines) {
          this.postBounceLines.forEach(line => { line.visible = false; });
        }
      }
    }
  }

  validateCorridor(speed, targetY, targetX, spinType, spinVal, length) {
    const ballRadius = 0.048;
    let bounceZ = 2.0;
    
    if (length === 'short') {
      bounceZ = -2.5 + 1.0;
    } else if (length === 'good') {
      bounceZ = 1.0 + 1.25;
    } else if (length === 'full') {
      bounceZ = 4.5 + 1.0;
    } else if (length === 'yorker') {
      bounceZ = 7.2 + 0.4;
    } else {
      bounceZ = 1.5 + 1.0;
    }

    const vz = speed;
    const t1 = (bounceZ - (-11.2)) / speed;
    const vy = (-(2.0 - ballRadius) + 0.5 * this.gravity * t1 * t1) / t1;

    let ax = 0;
    if (spinType === 'swing') {
      ax = spinVal;
    }
    const vx = (targetX - 0.5 * ax * t1 * t1) / t1;

    let dwellTime = 0;
    let insideCount = 0;
    let totalCount = 0;
    let wentTooLow = false;
    
    let checkPos = new THREE.Vector3(0, 2.0, -11.2);
    let checkVel = new THREE.Vector3(vx, vy, vz);
    let checkHasBounced = false;
    const simDt = 0.01;
    
    for (let i = 0; i < 500; i++) {
      this._previewSpinType = spinType;
      this._previewSpinVal = spinVal;
      this._previewHasBounced = checkHasBounced;
      
      checkPos.x += checkVel.x * simDt;
      checkPos.y += checkVel.y * simDt;
      checkPos.z += checkVel.z * simDt;
      
      checkVel.y -= this.gravity * simDt;
      if (spinType === 'swing') {
        checkVel.x += spinVal * simDt;
      }
      
      if (checkPos.y <= ballRadius && checkVel.y < 0) {
        this.handleBallBounce(checkPos, checkVel, targetY, bounceZ, true);
        checkHasBounced = true;
      }
      
      if (checkPos.z >= 7.0 && checkPos.z <= 9.4) {
        totalCount++;
        dwellTime += simDt;
        // Strictly reject if the ball is below bat height (0.35m) in the active hitting swing zone (8.2m to 9.2m)
        if (checkPos.z >= 8.2 && checkPos.z <= 9.2 && checkPos.y < 0.35) {
          wentTooLow = true;
        }
        const insideX = checkPos.x >= -0.30 && checkPos.x <= 1.05;
        const insideY = checkPos.y >= 0.35 && checkPos.y <= 1.00;
        if (insideX && insideY) {
          insideCount++;
        }
      }
      
      if (checkPos.z > 9.5) break;
    }
    
    const passes = (totalCount > 0) && (dwellTime >= 0.12) && ((insideCount / totalCount) >= 0.60) && !wentTooLow;
    return passes;
  }

  spawnContactDebugMeshes(actualLocalPos, adjustedLocalPos, assistWeight) {
    const actualWorld = this.batGroup.localToWorld(actualLocalPos.clone());
    const adjustedWorld = this.batGroup.localToWorld(adjustedLocalPos.clone());

    const greenGeo = new THREE.SphereGeometry(0.04, 8, 8);
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x00ff00, depthTest: false, transparent: true, opacity: 0.8 });
    const greenMesh = new THREE.Mesh(greenGeo, greenMat);
    greenMesh.position.copy(actualWorld);
    this.scene.add(greenMesh);

    const blueGeo = new THREE.SphereGeometry(0.04, 8, 8);
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x0000ff, depthTest: false, transparent: true, opacity: 0.8 });
    const blueMesh = new THREE.Mesh(blueGeo, blueMat);
    blueMesh.position.copy(adjustedWorld);
    this.scene.add(blueMesh);

    let lineColor = 0x10b981; // Green (tiny assist)
    if (assistWeight >= 0.7) {
      lineColor = 0xef4444; // Red (large assist)
    } else if (assistWeight >= 0.3) {
      lineColor = 0xf59e0b; // Yellow (medium assist)
    }

    const lineMaterial = new THREE.LineBasicMaterial({ color: lineColor, depthTest: false, transparent: true, opacity: 0.8 });
    const points = [actualWorld, adjustedWorld];
    const lineGeometry = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(lineGeometry, lineMaterial);
    this.scene.add(line);

    setTimeout(() => {
      this.scene.remove(greenMesh);
      this.scene.remove(blueMesh);
      this.scene.remove(line);
      greenGeo.dispose();
      greenMat.dispose();
      blueGeo.dispose();
      blueMat.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
    }, 2500);
  }

  recordGameplayStats(extraData) {
    if (this.statsRecorded) return;
    this.statsRecorded = true;

    if (typeof window === 'undefined') return;
    if (!window.__gameplayDebugStats) {
      window.__gameplayDebugStats = [];
    }

    const stat = {
      timestamp: new Date().toISOString(),
      ballType: this.currentSpinType || 'none',
      line: this.currentLine || 'normal',
      length: this.currentLength || 'good',
      
      contactScore: extraData.contactScore,
      assistWeight: extraData.assistWeight,
      physicalAssistCm: extraData.physicalAssistCm,
      
      swingSpeed: extraData.swingSpeed,
      batFaceScore: extraData.batFaceScore,
      directionScore: extraData.directionScore,
      distanceScore: extraData.distanceScore,
      
      runs: extraData.runs !== undefined ? extraData.runs : 0,
      wicket: extraData.wicket !== undefined ? extraData.wicket : false,
      timingMessage: extraData.timingMessage || 'Dot Ball'
    };

    window.__gameplayDebugStats.push(stat);
  }

  logCompensationDiagnostics() {
    const originalMs = Math.round(this.compOriginalSimulatedTime * 1000);
    const compensatedMs = Math.round(this.compSimulatedTime * 1000);
    const maxAdjustmentPercent = Math.round((this.compMaxAdjustment - 1.0) * 100);
    
    console.log(`%c=== REACTION WINDOW COMPENSATION ===`, "color: #3b82f6; font-weight: bold; font-size: 11px;");
    console.log(`Simulated Time (Compensated): ${compensatedMs} ms`);
    console.log(`Simulated Time (Original): ${originalMs} ms`);
    console.log(`Max Speed Adjustment: ${maxAdjustmentPercent}%`);
    console.log(`Window Entry speed: ${(this.compEntryVz * 3.6).toFixed(1)} km/h`);
    console.log(`Window Exit speed: ${(this.compExitVz * 3.6).toFixed(1)} km/h`);
    console.log("=====================================");
  }

  integrateBallPhysics(position, velocity, dt, isPreview = false, applyPresentationCompensation = false) {
    const sType = isPreview ? this._previewSpinType : this.spinType;
    const sVal = isPreview ? this._previewSpinVal : this.spinVal;
    const hasBounced = isPreview ? this._previewHasBounced : this.ballHasBounced;

    // Apply swing physics (continuous lateral curve) before bounce
    if (sType === 'swing' && !hasBounced) {
      velocity.x += sVal * dt;
    }

    const gravityVal = isPreview ? this.gravity : this.currentBallGravity;
    velocity.y -= gravityVal * dt;
    velocity.multiplyScalar(1 - 0.12 * dt);

    let appliedCorrection = 1.0;
    const isAborted = this.collisionDetected || this.gameStatus === 'hit' || this.gameStatus === 'wicket';

    if (
      !isPreview &&
      applyPresentationCompensation &&
      !isAborted &&
      hasBounced &&
      this.reactionWindowCompensationConfig &&
      this.reactionWindowCompensationConfig.enabled &&
      this.reactionTargetZ !== undefined
    ) {
      const windowStart = this.reactionTargetZ - this.reactionWindowCompensationConfig.startDistance;
      const windowEnd = this.reactionTargetZ - this.reactionWindowCompensationConfig.endDistance;

      if (position.z >= windowStart && position.z <= windowEnd) {
        if (this.compEntryVz === null) {
          this.compEntryVz = velocity.z;
        }

        const remainingDistance = this.reactionTargetZ - position.z;
        if (remainingDistance > 0.001 && velocity.z > 0.001) {
          const remainingTime = remainingDistance / velocity.z;
          
          let targetTime = remainingTime;
          if (remainingTime < this.reactionWindowCompensationConfig.minTargetTime) {
            targetTime = this.reactionWindowCompensationConfig.minTargetTime; // 0.30
          } else if (remainingTime > this.reactionWindowCompensationConfig.maxTargetTime) {
            targetTime = this.reactionWindowCompensationConfig.maxTargetTime; // 0.36
          }

          const idealCorrection = targetTime / remainingTime;
          const limit = this.reactionWindowCompensationConfig.maxCorrection; // 0.15
          const clampedCorrection = Math.max(1.0 - limit, Math.min(1.0 + limit, idealCorrection));
          
          const progress = THREE.MathUtils.smootherstep(position.z, windowStart, windowEnd);
          appliedCorrection = THREE.MathUtils.lerp(1.0, clampedCorrection, progress);
          
          this.compMaxAdjustment = Math.max(this.compMaxAdjustment, appliedCorrection);
          
          this.compSimulatedTime += dt;
          this.compOriginalSimulatedTime += dt / appliedCorrection;

          const nextZ = position.z + velocity.z * appliedCorrection * dt;
          if (nextZ >= windowEnd && this.compExitVz === null) {
            this.compExitVz = velocity.z * appliedCorrection;
            this.logCompensationDiagnostics();
          }
        }
      }
    }

    const effectiveDt = dt * appliedCorrection;
    position.addScaledVector(velocity, effectiveDt);
  }

  handleBallBounce(position, velocity, targetY, targetZ, isPreview = false) {
    const ballRadius = 0.048;
    position.y = ballRadius;

    // Restore physical reflection bounce to prevent slow balls from dipping unnaturally
    velocity.y = -velocity.y * this.pitchBounceRestitution;
    velocity.z *= 0.95;

    // Apply spin break on bounce
    const sType = isPreview ? this._previewSpinType : this.spinType;
    const sVal = isPreview ? this._previewSpinVal : this.spinVal;
    if (sType === 'leg-spin' || sType === 'off-spin' || sType === 'seam-off' || sType === 'seam-leg') {
      velocity.x += sVal;
      if (!isPreview) {
        this.spinType = 'none'; // Clear spin after applying once for live ball
      }
    }
  }

  removeBall() {
    if (this.ball) {
      this.scene.remove(this.ball);
      this.ball = null;
    }
    if (this.ballShadow) {
      this.scene.remove(this.ballShadow);
    }
  }
}
