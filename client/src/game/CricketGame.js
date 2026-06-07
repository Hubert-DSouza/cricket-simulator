import * as THREE from 'three';

export class CricketGame {
  constructor(container, onGameEvent) {
    this.container = container;
    this.onGameEvent = onGameEvent;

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
    this.ballHasBounced = false;
    this.collisionDetected = false;
    this.gravity = 14.0;
    this.currentBallGravity = this.gravity;
    
    // Sensor offsets (Calibration)
    this.offsetAlpha = null;
    this.calibrateQ = new THREE.Quaternion(); // Inverted calibration anchor

    // Base Batting Stance: Upright/Vertical (0,0,0) centering
    this.baseRotation = new THREE.Vector3(0, 0, 0);

    // Target rotations from active controller
    this.targetQ = new THREE.Quaternion();
    this.prevBatQ = new THREE.Quaternion();
    this.prevTargetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.swingSpeed = 0;

    // Keyboard state
    this.keys = {};

    this.swingSpeedMultiplier = 1.05;

    this.audioCtx = null;

    this.init();
  }

  init() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bae6fd');
    this.scene.fog = new THREE.FogExp2('#bae6fd', 0.008);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setSize(this.width, this.height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(68, this.width / this.height, 0.1, 150);
    this.cameraBasePos = new THREE.Vector3(0, 1.7, 12.0); // Behind stumps (10.5) looking down pitch
    this.camera.position.copy(this.cameraBasePos);
    this.camera.lookAt(0, 0.1, 4.0);

    // Lighting
    const ambientLight = new THREE.AmbientLight('#ffffff', 0.95);
    this.scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight('#fffbeb', 1.5);
    sunLight.position.set(10, 35, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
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
    this.createField();
    this.createWickets();
    this.createBallMachine();
    this.createBat();
    this.createStadium();
    this.createFielders();

    // Setup input listeners
    this.setupInputs();

    // Audio Context lazy init
    const initAudio = () => {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      window.removeEventListener('click', initAudio);
      window.removeEventListener('touchstart', initAudio);
    };
    window.addEventListener('click', initAudio);
    window.addEventListener('touchstart', initAudio);

    window.addEventListener('resize', this.onResize.bind(this));

    this.clock = new THREE.Clock();
    this.animate();
  }

  createField() {
    const grassGeo = new THREE.CircleGeometry(60, 64);
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#22c55e',
      roughness: 0.92,
      metalness: 0.05
    });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, 4.0);
    grass.receiveShadow = true;
    this.scene.add(grass);

    const textureLoader = new THREE.TextureLoader();
    const fieldTex = textureLoader.load('/field.png');
    fieldTex.colorSpace = THREE.SRGBColorSpace;

    const fieldOverlayGeo = new THREE.CircleGeometry(26.6, 64);
    const fieldOverlayMat = new THREE.MeshStandardMaterial({
      map: fieldTex,
      roughness: 0.9,
      metalness: 0.05
    });
    const fieldOverlay = new THREE.Mesh(fieldOverlayGeo, fieldOverlayMat);
    fieldOverlay.rotation.x = -Math.PI / 2;
    fieldOverlay.position.set(0, 0.001, 4.0); // Shift further back to Z=4.0 to align textured crease/stumps
    fieldOverlay.receiveShadow = true;
    this.scene.add(fieldOverlay);

    // Keep collision references if needed, but make visual components transparent/invisible
    const pitchGeo = new THREE.PlaneGeometry(3.05, 22);
    const pitchMat = new THREE.MeshStandardMaterial({
      color: '#eab308',
      roughness: 0.85,
      metalness: 0.0,
      visible: false // hide to show texture below
    });
    this.pitch = new THREE.Mesh(pitchGeo, pitchMat);
    this.pitch.rotation.x = -Math.PI / 2;
    this.pitch.position.y = 0.002;
    this.pitch.receiveShadow = true;
    this.scene.add(this.pitch);

    const creaseMat = new THREE.MeshBasicMaterial({ color: '#f8fafc', visible: false });
    
    const popCrease1 = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 0.08), creaseMat);
    popCrease1.rotation.x = -Math.PI / 2;
    popCrease1.position.set(0, 0.003, 8.8);
    this.scene.add(popCrease1);

    const popCrease2 = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 0.08), creaseMat);
    popCrease2.rotation.x = -Math.PI / 2;
    popCrease2.position.set(0, 0.003, -8.8);
    this.scene.add(popCrease2);

    const ropeGeo = new THREE.RingGeometry(23.8, 24.2, 64);
    const ropeMat = new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.DoubleSide, visible: false });
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.x = -Math.PI / 2;
    rope.position.y = 0.003;
    this.scene.add(rope);

    // Visual Pitch Marker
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

    this.stumps = [];
    const positionsX = [-0.1, 0, 0.1];
    
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, 10.5);
      stump.castShadow = true;
      stump.receiveShadow = true;
      this.wickets.add(stump);
      this.stumps.push(stump);
    });

    const bailLength = 0.11;
    const bailRadius = 0.008;
    const bailGeo = new THREE.CylinderGeometry(bailRadius, bailRadius, bailLength, 8);
    
    this.bail1 = new THREE.Mesh(bailGeo, woodenMat);
    this.bail1.rotation.z = Math.PI / 2;
    this.bail1.position.set(-0.05, stumpHeight + bailRadius, 10.5);
    this.bail1.castShadow = true;
    this.wickets.add(this.bail1);

    this.bail2 = new THREE.Mesh(bailGeo, woodenMat);
    this.bail2.rotation.z = Math.PI / 2;
    this.bail2.position.set(0.05, stumpHeight + bailRadius, 10.5);
    this.bail2.castShadow = true;
    this.wickets.add(this.bail2);

    this.scene.add(this.wickets);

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
  }

  createBat() {
    this.batGroup = new THREE.Group();
    // Position the bat group pivot higher (Y=1.15) to clear the ground
    this.batGroup.position.set(0.0, 1.15, 9.4);

    // Handle extends DOWNWARDS from hand pivot (0 to -0.3)
    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.3, 12);
    const handleMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.position.y = -0.15;
    handle.castShadow = true;
    this.batGroup.add(handle);

    // Blade extends DOWNWARDS from handle joint (-0.3 to -0.95)
    const bladeGeo = new THREE.BoxGeometry(0.1, 0.65, 0.05);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.5,
      metalness: 0.05
    });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = -0.625;
    blade.castShadow = true;
    blade.receiveShadow = true;
    this.batGroup.add(blade);

    this.scene.add(this.batGroup);
    this.bat = blade;
  }

  createStadium() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // Fill background stands
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Dynamic colorful seating crowd pattern
    const rows = 12;
    const cols = 128;
    const colors = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#ffffff', '#94a3b8'];
    for (let r = 0; r < rows; r++) {
      const y = 30 + r * 18;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();

      for (let c = 0; c < cols; c++) {
        const x = c * (canvas.width / cols) + (Math.random() - 0.5) * 4;
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        ctx.beginPath();
        ctx.arc(x, y - 5, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.set(6, 1);

    // Render stadium stands wrap-around at 45m radius
    const stadiumGeo = new THREE.CylinderGeometry(45, 45, 10, 64, 1, true);
    const stadiumMat = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide
    });
    const stadium = new THREE.Mesh(stadiumGeo, stadiumMat);
    stadium.position.set(0, 5.0, 4.0);
    this.scene.add(stadium);
  }

  createFielders() {
    this.fielders = [];
    
    // Positions relative to batsman at (0, 0, 9.4)
    // Angles: 0 is straight down the pitch (towards negative Z), positive is off-side (positive X)
    const positions = [
      { name: 'Point', angle: Math.PI / 2.2, radius: 11.5 },
      { name: 'Cover', angle: Math.PI / 4, radius: 13.0 },
      { name: 'Mid Off', angle: Math.PI / 9, radius: 16.0 },
      { name: 'Mid On', angle: -Math.PI / 9, radius: 16.0 },
      { name: 'Mid Wicket', angle: -Math.PI / 4, radius: 13.0 },
      { name: 'Square Leg', angle: -Math.PI / 2.2, radius: 11.5 },
      { name: 'Fine Leg', angle: -3 * Math.PI / 4, radius: 17.0 },
      { name: 'Third Man', angle: 3 * Math.PI / 4, radius: 17.0 }
    ];

    const bodyGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.3, 8);
    const headGeo = new THREE.SphereGeometry(0.24, 8, 8);
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.6 }); // Blue Team
    const skinMat = new THREE.MeshStandardMaterial({ color: '#ffdbac', roughness: 0.8 });

    positions.forEach((pos) => {
      // Calculate absolute positions (batsman is at X=0, Z=9.4)
      const absX = pos.radius * Math.sin(pos.angle);
      const absZ = 9.4 - pos.radius * Math.cos(pos.angle);

      const fielderGroup = new THREE.Group();
      fielderGroup.position.set(absX, 0.65, absZ);

      const body = new THREE.Mesh(bodyGeo, shirtMat);
      body.castShadow = true;
      body.receiveShadow = true;
      fielderGroup.add(body);

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 0.8;
      head.castShadow = true;
      fielderGroup.add(head);

      this.scene.add(fielderGroup);
      this.fielders.push({
        name: pos.name,
        mesh: fielderGroup,
        position: new THREE.Vector3(absX, 0.65, absZ),
        radius: 1.6 // reduced catching radius to 1.6m
      });
    });
  }

  setupInputs() {
    window.addEventListener('mousemove', (e) => {
      if (this.controlMode !== 'mouse') return;

      const rect = this.renderer.domElement.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.prevTargetEuler.copy(this.targetEuler);
      this.targetEuler.set(
        this.baseRotation.x + y * 1.0,
        this.baseRotation.y + x * 1.5,
        this.baseRotation.z - x * 0.4,
        'YXZ'
      );
      this.targetQ.setFromEuler(this.targetEuler);
    });

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });
  }

  setControlMode(mode) {
    this.controlMode = mode;
    this.targetEuler.copy(this.baseRotation);
    this.prevTargetEuler.copy(this.baseRotation);
    this.targetQ.setFromEuler(this.baseRotation);
    console.log(`Control Mode set to: ${mode}`);
  }

  setSwingSpeedMultiplier(multiplier) {
    this.swingSpeedMultiplier = multiplier;
    console.log(`Swing Speed Multiplier set to: ${multiplier}`);
  }

  calibrate(alpha, beta, gamma) {
    if (alpha === null || beta === null || gamma === null ||
        isNaN(alpha) || isNaN(beta) || isNaN(gamma)) {
      return;
    }
    const rad = Math.PI / 180;
    const euler = new THREE.Euler(beta * rad, alpha * rad, -gamma * rad, 'YXZ');
    const phoneQ = new THREE.Quaternion().setFromEuler(euler);
    
    this.calibrateQ.copy(phoneQ).invert();
    this.offsetAlpha = alpha;

    console.log(`Calibrated with relative Quaternion. Anchor set.`);
  }

  updateOrientation(alpha, beta, gamma) {
    if (this.controlMode !== 'phone') return;

    if (alpha === null || beta === null || gamma === null ||
        isNaN(alpha) || isNaN(beta) || isNaN(gamma)) {
      return;
    }

    if (this.offsetAlpha === null) {
      this.calibrate(alpha, beta, gamma);
      return;
    }

    const rad = Math.PI / 180;
    const euler = new THREE.Euler(beta * rad, alpha * rad, -gamma * rad, 'YXZ');
    const phoneQ = new THREE.Quaternion().setFromEuler(euler);

    const relativeQ = new THREE.Quaternion().multiplyQuaternions(this.calibrateQ, phoneQ);

    if (!isNaN(relativeQ.x) && !isNaN(relativeQ.y) && !isNaN(relativeQ.z) && !isNaN(relativeQ.w)) {
      this.prevTargetEuler.copy(this.targetEuler);

      const euler = new THREE.Euler().setFromQuaternion(relativeQ, 'YXZ');

      const pitchAngle = -euler.x * 1.2;
      const swingAngle = euler.y * 0.8; 
      const twistAngle = euler.z * 0.8;

      // Construct swing rotation (X and Z axes)
      const q_swing = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitchAngle, 0, swingAngle, 'ZXY'));
      
      // Construct local twist rotation around Y-axis
      const q_twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twistAngle);

      // Combine: Twist is applied in the local coordinate space of the swing (blue axis)
      const targetQCombined = new THREE.Quaternion().multiplyQuaternions(q_swing, q_twist);

      this.targetEuler.set(pitchAngle, twistAngle, swingAngle, 'YXZ');
      this.targetQ.slerp(targetQCombined, 0.55); // Smooth network jitter with higher responsiveness
    }
  }

  bowl(speedParam, targetYParam, targetXParam, spinTypeParam = 'none', spinValParam = 0, lengthParam = 'random') {
    if (this.ballInFlight) return;

    this.gameStatus = 'bowling';
    this.onGameEvent('status', 'Ball released...');

    this.ledMat.color.set('#22c55e');

    if (this.ball) {
      this.scene.remove(this.ball);
    }

    const ballGeo = new THREE.SphereGeometry(0.048, 16, 16);
    const ballMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      roughness: 0.35,
      metalness: 0.1
    });
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.ball.position.set(0, 2.0, -11.2); // Released from top of realistic tripod machine
    this.ball.castShadow = true;
    this.scene.add(this.ball);

    // Initial parameters from args
    let speed = speedParam !== undefined ? speedParam : 22.2;
    let targetX = targetXParam !== undefined ? targetXParam : 0.0;
    let targetY = targetYParam !== undefined ? targetYParam : 0.65;
    let spinType = spinTypeParam;
    let spinVal = spinValParam;
    let length = lengthParam;

    let attempts = 0;
    let isValid = false;
    let vx = 0, vy = 0, vz = 0;
    let bounceZ = 2.0;

    while (!isValid && attempts < 25) {
      attempts++;
      
      // Determine pitching length target Z coordinates (release Z is -11.2, batsman crease is 9.4)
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
      vy = (-1.964 + 0.5 * this.gravity * t1 * t1) / t1;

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
      const ballRadius = 0.048;

      for (let i = 0; i < 500; i++) {
        if (spinType === 'swing') {
          simVel.x += spinVal * simDt;
        }
        simVel.y -= this.gravity * simDt;
        simVel.multiplyScalar(1 - 0.12 * simDt);
        simPos.addScaledVector(simVel, simDt);

        if (simPos.y <= ballRadius && simVel.y < 0) {
          const onPitch = Math.abs(simPos.x) < 1.5 && Math.abs(simPos.z) < 11;
          if (!onPitch) {
            simDead = true;
            break;
          }

          if (simHasBounced) {
            if (simPos.z < 9.4) {
              simDead = true;
              break;
            }
          }

          simPos.y = ballRadius;
          simVel.y = -simVel.y * 0.75;
          simVel.z *= 0.95;
          simHasBounced = true;

          if (spinType === 'leg-spin' || spinType === 'off-spin') {
            simVel.x += spinVal;
          }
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

    this.ballInFlight = true;
    this.ballFlightTime = 0;
    this.ballHasBounced = false;
    this.postStrikeBounced = false;
    this.collisionDetected = false;

    this.bailsFlying = false;
    this.bail1.position.set(-0.05, 0.718, 10.5);
    this.bail1.rotation.set(0, 0, Math.PI / 2);
    this.bail2.position.set(0.05, 0.718, 10.5);
    this.bail2.rotation.set(0, 0, Math.PI / 2);

    this.balls += 1;
    this.onGameEvent('balls', this.balls);
    this.onGameEvent('hit-speed', (speed * 3.6).toFixed(1) + ' km/h');
  }

  playSound(type) {
    if (!this.audioCtx) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      const now = this.audioCtx.currentTime;

      if (type === 'hit') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);
        gain.gain.setValueAtTime(0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (type === 'wickets') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(250, now);
        osc.frequency.linearRampToValueAtTime(100, now + 0.35);
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.45);
      }
    } catch (e) {
      console.warn(e);
    }
  }

  checkCollisions() {
    if (!this.ball || !this.ballInFlight || this.collisionDetected) return;

    const ballLocal = this.batGroup.worldToLocal(this.ball.position.clone());
    
    // Collision bounds representing the blade DOWNWARDS from hand pivot (generously larger than visual bat)
    const isInsideX = Math.abs(ballLocal.x) < 0.25;
    const isInsideY = ballLocal.y < -0.15 && ballLocal.y > -1.15;
    const isInsideZ = Math.abs(ballLocal.z) < 0.24;

    if (isInsideX && isInsideY && isInsideZ) {
      this.collisionDetected = true;
      this.playSound('hit');
      this.onGameEvent('haptic', 'hit');
      
      this.currentBallGravity = this.gravity; // Restore standard gravity after hit

      const batNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
      
      // Connection Quality calculation (distance from local x = 0, y = -0.65)
      const distX = Math.abs(ballLocal.x);
      const distY = Math.abs(ballLocal.y - (-0.65));
      const dxFactor = Math.max(0, 1.0 - (distX / 0.25));
      const dyFactor = Math.max(0, 1.0 - (distY / 0.50));
      const connectionQuality = dxFactor * dyFactor; // 0.0 to 1.0

      // Binomial distribution simulation (sum of 6 coin tosses)
      let binomialSum = 0;
      for (let i = 0; i < 6; i++) {
        if (Math.random() > 0.5) binomialSum++;
      }
      const binomialNoise = (binomialSum - 3) / 6; // range [-0.5, 0.5], peaking at 0

      // Combine connectionQuality (70% weight) and binomial luck (30% weight)
      const hitValue = connectionQuality * 0.7 + (binomialNoise + 0.5) * 0.3;
      
      // Calculate continuous timing multiplier on a quadratic curve (range: 1.1 to 1.4)
      let timingMultiplier = 1.1 + 0.3 * Math.pow(hitValue, 2.0);
      
      // Determine timing HUD message based on resulting multiplier (made harder/rarer)
      let timingMsg = 'Leading Edge!';
      if (timingMultiplier >= 1.37) {
        timingMsg = 'Sweet Spot!';
      } else if (timingMultiplier >= 1.28) {
        timingMsg = 'Decent Connection';
      } else {
        timingMsg = 'Leading Edge!';
      }

      // Clamp swing power to realistic levels (8 m/s to 22 m/s)
      const normalizedSwing = Math.min(1.0, this.swingSpeed / 8.0); 
      const basePushSpeed = 8.0 + normalizedSwing * 14.0; 
      
      // Scaling swing push speed by timing-based multiplier and overall swing speed multiplier
      // If timing is exceptional ("Sweet Spot!"), use a 1.2 multiplier; otherwise use the standard 1.05 multiplier.
      const speedMult = (timingMultiplier >= 1.37) ? 1.2 : this.swingSpeedMultiplier;
      const swingPushSpeed = basePushSpeed * timingMultiplier * speedMult;
      const swingPush = batNormal.clone().multiplyScalar(swingPushSpeed);

      const incomingVel = this.ballVelocity.clone();
      const reflectedVel = incomingVel.clone().reflect(batNormal).multiplyScalar(0.25);
      
      let finalVel = reflectedVel.add(swingPush);
      
      // If connection is poor or swing is slow, make it lob up weakly or drift
      if (connectionQuality < 0.6 || this.swingSpeed < 3.6) {
        const penalty = (1.0 - connectionQuality);
        // Add lateral dispersion
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        // Make it pop up high/loft but with low forward speed (perfect candidate for catching)
        finalVel.y = Math.max(2.5, finalVel.y) + (4.0 + Math.random() * 3.5) * penalty;
        // Reduce forward velocity significantly
        finalVel.z *= (0.3 + 0.7 * connectionQuality);
      }

      this.ballVelocity.copy(finalVel);
      
      // Limit camera shake to a subtle, satisfying rumble (max 0.02 units)
      this.screenShake = normalizedSwing * 0.02;

      this.gameStatus = 'hit';
      this.onGameEvent('status', timingMsg);
      
      // Convert true ball velocity from m/s to km/h for the HUD display
      const speedKmH = this.ballVelocity.length() * 3.6;
      this.onGameEvent('hit-speed', speedKmH.toFixed(1) + ' km/h');
    }
  }

  calculateRuns() {
    const dX = this.ball.position.x;
    const dZ = this.ball.position.z - 4.0;
    const distance = Math.sqrt(dX * dX + dZ * dZ);

    if (distance >= 24) {
      const isSix = this.ball.position.y > 0.45;
      this.ballInFlight = false;

      if (isSix) {
        this.gameStatus = 'six';
        this.score += 6;
        this.runsLog.push(6);
        this.onGameEvent('status', 'SIXER!');
        this.onGameEvent('score', this.score);
        this.onGameEvent('runs-log', this.runsLog);
      } else {
        this.gameStatus = 'boundary';
        this.score += 4;
        this.runsLog.push(4);
        this.onGameEvent('status', 'FOUR!');
        this.onGameEvent('score', this.score);
        this.onGameEvent('runs-log', this.runsLog);
      }
      this.ledMat.color.set('#ef4444');
    } else if (this.ballVelocity.length() < 0.15 && this.ball.position.y < 0.15) {
      this.ballInFlight = false;
      this.ledMat.color.set('#ef4444');

      let runs = 0;
      if (distance > 10) runs = 2;
      else if (distance > 4) runs = 1;

      this.score += runs;
      this.runsLog.push(runs);
      
      const runsStr = runs === 0 ? 'Dot Ball' : `${runs} Run${runs > 1 ? 's' : ''}`;
      this.onGameEvent('status', runsStr);
      this.onGameEvent('score', this.score);
      this.onGameEvent('runs-log', this.runsLog);
    }
  }

  animate() {
    requestAnimationFrame(this.animate.bind(this));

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
    }

    // Double check that targetEuler and prevTargetEuler never harbor NaNs
    if (isNaN(this.targetEuler.x)) this.targetEuler.x = this.baseRotation.x;
    if (isNaN(this.targetEuler.y)) this.targetEuler.y = this.baseRotation.y;
    if (isNaN(this.targetEuler.z)) this.targetEuler.z = this.baseRotation.z;
    if (isNaN(this.prevTargetEuler.x)) this.prevTargetEuler.x = this.baseRotation.x;
    if (isNaN(this.prevTargetEuler.y)) this.prevTargetEuler.y = this.baseRotation.y;
    if (isNaN(this.prevTargetEuler.z)) this.prevTargetEuler.z = this.baseRotation.z;

    // 1. Smoothly interpolate orientation to target (frame-rate independent slerp)
    const slerpFactor = 1 - Math.exp(-15 * dt);
    this.batGroup.quaternion.slerp(this.targetQ, slerpFactor);

    // 2. Calculate swing speed based on the change in the bat's actual quaternion
    const angleDiff = this.batGroup.quaternion.angleTo(this.prevBatQ);
    if (dt > 0.001) {
      const instantSpeed = angleDiff / dt;
      this.swingSpeed = this.swingSpeed * 0.75 + instantSpeed * 0.25;
    }
    this.prevBatQ.copy(this.batGroup.quaternion);

    // 3. Position displacement
    const deltaX = this.targetEuler.x - this.baseRotation.x;
    const deltaZ = this.targetEuler.z - this.baseRotation.z;

    // Subtle position translation: kept extremely minimal to keep the pivot (blue dot at hands) stationary in space
    let targetPosX = 0.0 + (deltaZ * 0.05);
    // Lift the bat Y position slightly on swing (deltaX positive) to prevent clipping
    let targetPosY = 1.15 + (deltaX * 0.03); 
    let targetPosZ = 9.40 - (deltaX * 0.03);

    if (this.swingSpeed > 3.2) {
      const swingPower = Math.min(1.0, (this.swingSpeed - 3.2) / 8.0);
      targetPosZ -= swingPower * 0.35;
      targetPosY += swingPower * 0.10; // Lift up slightly on high speed swings to clear grass
    }

    this.batGroup.position.x += (targetPosX - this.batGroup.position.x) * 0.35;
    this.batGroup.position.y += (targetPosY - this.batGroup.position.y) * 0.35;
    this.batGroup.position.z += (targetPosZ - this.batGroup.position.z) * 0.35;

    // Prevent clipping into the ground dynamically
    const batTipY = new THREE.Vector3(0, -0.95, 0).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
    const batHandleY = new THREE.Vector3(0, 0, 0).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
    const lowestY = Math.min(batTipY, batHandleY);
    if (lowestY < 0.05) {
      this.batGroup.position.y += (0.05 - lowestY);
    }

    // Ball physics
    if (this.ball && this.ballInFlight) {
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
        
        if (this.collisionDetected) {
          // Calculate runs based on final position
          const dX = this.ball.position.x;
          const dZ = this.ball.position.z - 4.0;
          const distance = Math.sqrt(dX * dX + dZ * dZ);
          let runs = 0;
          if (distance >= 24) {
            const isSix = this.ball.position.y > 0.45;
            runs = isSix ? 6 : 4;
          } else if (distance > 10) runs = 2;
          else if (distance > 4) runs = 1;
          
          this.score += runs;
          this.runsLog.push(runs);
          
          let statusStr = runs === 6 ? 'SIXER!' : runs === 4 ? 'FOUR!' : runs === 0 ? 'Dot Ball' : `${runs} Run${runs > 1 ? 's' : ''}`;
          this.onGameEvent('status', statusStr);
          this.onGameEvent('score', this.score);
          this.onGameEvent('runs-log', this.runsLog);
        } else {
          this.runsLog.push(0);
          this.onGameEvent('status', 'Missed (Dead Ball)');
          this.onGameEvent('runs-log', this.runsLog);
        }
      }

      // 1. Apply swing physics (continuous lateral curve) before bounce
      if (this.spinType === 'swing' && !this.ballHasBounced) {
        this.ballVelocity.x += this.spinVal * dt;
      }

      this.ballVelocity.y -= this.currentBallGravity * dt;
      this.ballVelocity.multiplyScalar(1 - 0.12 * dt);
      this.ball.position.addScaledVector(this.ballVelocity, dt);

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
          // Post-strike hit physics: let the ball bounce and roll naturally on the grass
          this.ball.position.y = ballRadius;
          this.postStrikeBounced = true;
          if (Math.abs(this.ballVelocity.y) > 0.5) {
            this.ballVelocity.y = -this.ballVelocity.y * 0.45; // Dampened grass bounce
          } else {
            this.ballVelocity.y = 0; // Roll on ground
          }
          // Ground rolling friction
          this.ballVelocity.x *= 0.96;
          this.ballVelocity.z *= 0.96;
        } else {
          // Pre-strike delivery bounce logic
          const onPitch = Math.abs(this.ball.position.x) < 1.5 && Math.abs(this.ball.position.z) < 11;
          if (onPitch) {
            if (this.ballHasBounced) {
              // Already bounced once! A second bounce before the crease is a dead ball/double bounce.
              if (this.ball.position.z < 9.4) {
                this.ballInFlight = false;
                this.ledMat.color.set('#ef4444');
                if (this.pitchMarker) this.pitchMarker.visible = false;
                this.runsLog.push(0);
                this.onGameEvent('status', 'Dead Ball (Double Bounce)');
                this.onGameEvent('runs-log', this.runsLog);
                return;
              }
            }
            this.ball.position.y = ballRadius;
            const t2 = (9.4 - this.ball.position.z) / this.ballVelocity.z;
            if (t2 > 0.05) {
              this.ballVelocity.y = (this.targetY - ballRadius + 0.5 * this.gravity * t2 * t2) / t2;
            } else {
              this.ballVelocity.y = -this.ballVelocity.y * 0.75;
            }
            this.ballVelocity.z *= 0.95;
            this.ballHasBounced = true;

            // Restore normal gravity after bounce to ensure the ball carries smoothly and doesn't double-bounce
            this.currentBallGravity = this.gravity;

            // Apply Spin break (leg-spin / off-spin deviation) on bounce
            if (this.spinType === 'leg-spin' || this.spinType === 'off-spin') {
              this.ballVelocity.x += this.spinVal;
              this.spinType = 'none'; // Only apply once
            }
            if (this.pitchMarker) {
              this.pitchMarker.visible = false;
            }
          } else {
            // Bounced off pitch before strike -> Dead Ball
            this.ballInFlight = false;
            this.ledMat.color.set('#ef4444');
            if (this.pitchMarker) this.pitchMarker.visible = false;
            this.runsLog.push(0);
            this.onGameEvent('status', 'Dead Ball (Off Pitch)');
            this.onGameEvent('runs-log', this.runsLog);
            return;
          }
        }
      }

      this.checkCollisions();

      if (this.collisionDetected) {
        let wasCaught = false;
        if (!this.postStrikeBounced) {
          for (const fielder of this.fielders) {
            const distXZ = Math.sqrt(
              Math.pow(this.ball.position.x - fielder.position.x, 2) +
              Math.pow(this.ball.position.z - fielder.position.z, 2)
            );
            if (distXZ < fielder.radius && this.ball.position.y > 0.15 && this.ball.position.y < 2.6) {
              this.ballInFlight = false;
              this.gameStatus = 'wicket';
              this.ledMat.color.set('#ef4444');
              this.playSound('wickets');
              this.onGameEvent('haptic', 'wicket');
              this.runsLog.push('W');
              this.onGameEvent('status', `CAUGHT OUT! (${fielder.name})`);
              this.onGameEvent('runs-log', this.runsLog);
              wasCaught = true;
              break;
            }
          }
        }
        if (!wasCaught) {
          this.calculateRuns();
        }
      } else {
        const hitStumps = this.ball.position.z >= 10.46 && 
                          this.ball.position.z <= 10.54 &&
                          Math.abs(this.ball.position.x) < 0.13 &&
                          this.ball.position.y < 0.74;

        if (hitStumps) {
          this.ballInFlight = false;
          this.gameStatus = 'wicket';
          this.ledMat.color.set('#ef4444');
          this.playSound('wickets');
          this.onGameEvent('haptic', 'wicket');
          this.runsLog.push('W');
          this.onGameEvent('status', 'BOWLED! OUT!');
          this.onGameEvent('runs-log', this.runsLog);

          this.bailsFlying = true;
          this.bail1Vel.set(-1.2 - Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
          this.bail2Vel.set(1.2 + Math.random() * 2, 2.5 + Math.random() * 2, 2 + Math.random() * 2);
        }

        if (this.ball.position.z > 11.5) {
          this.ballInFlight = false;
          this.gameStatus = 'missed';
          this.ledMat.color.set('#ef4444');
          this.runsLog.push(0);
          this.onGameEvent('status', 'Missed');
          this.onGameEvent('runs-log', this.runsLog);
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

    // Screen shake
    if (this.screenShake > 0.01) {
      this.camera.position.x = this.cameraBasePos.x + (Math.random() - 0.5) * this.screenShake;
      this.camera.position.y = this.cameraBasePos.y + (Math.random() - 0.5) * this.screenShake;
      this.screenShake *= 0.88;
    } else {
      this.camera.position.x = this.cameraBasePos.x;
      this.camera.position.y = this.cameraBasePos.y;
      this.camera.position.z = this.cameraBasePos.z;
    }

    this.renderer.render(this.scene, this.camera);
  }

  onResize() {
    this.width = this.container.clientWidth || window.innerWidth;
    this.height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  }

  destroy() {
    window.removeEventListener('resize', this.onResize);
    if (this.renderer && this.renderer.domElement) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
