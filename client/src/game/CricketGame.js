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
    this.currentBallGravity = 9.8;
    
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

    this.camera = new THREE.PerspectiveCamera(56, this.width / this.height, 0.1, 150);
    this.cameraBasePos = new THREE.Vector3(0, 1.3, 12.0); // Behind stumps (10.5) looking down pitch
    this.camera.position.copy(this.cameraBasePos);
    this.camera.lookAt(0, 0.5, 0);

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
    grass.receiveShadow = true;
    this.scene.add(grass);

    const pitchGeo = new THREE.PlaneGeometry(3.05, 22);
    const pitchMat = new THREE.MeshStandardMaterial({
      color: '#eab308',
      roughness: 0.85,
      metalness: 0.0
    });
    this.pitch = new THREE.Mesh(pitchGeo, pitchMat);
    this.pitch.rotation.x = -Math.PI / 2;
    this.pitch.position.y = 0.002;
    this.pitch.receiveShadow = true;
    this.scene.add(this.pitch);

    const creaseMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    
    const popCrease1 = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 0.08), creaseMat);
    popCrease1.rotation.x = -Math.PI / 2;
    popCrease1.position.set(0, 0.003, 8.8);
    this.scene.add(popCrease1);

    const popCrease2 = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 0.08), creaseMat);
    popCrease2.rotation.x = -Math.PI / 2;
    popCrease2.position.set(0, 0.003, -8.8);
    this.scene.add(popCrease2);

    const ropeGeo = new THREE.TorusGeometry(50, 0.15, 8, 100);
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.x = -Math.PI / 2;
    rope.position.y = 0.08;
    this.scene.add(rope);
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

    const baseGeo = new THREE.BoxGeometry(0.5, 0.8, 0.5);
    const baseMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(0, 0.4, -11.5);
    base.castShadow = true;
    this.ballMachine.add(base);

    const tubeGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 12);
    const tubeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5 });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.rotation.x = Math.PI / 3;
    tube.position.set(0, 0.8, -11.3);
    tube.castShadow = true;
    this.ballMachine.add(tube);

    const ledGeo = new THREE.SphereGeometry(0.03, 8, 8);
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const led = new THREE.Mesh(ledGeo, this.ledMat);
    led.position.set(0, 0.95, -11.4);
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

      // Extract direction vectors from relativeQ to get clean, continuous angles without Euler flips
      const r = new THREE.Vector3(1, 0, 0).applyQuaternion(relativeQ);
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(relativeQ);

      // Project angles using Math.atan2 (perfectly continuous, no snapping)
      // Map:
      // - pitchAngle: pitch (rotation around X)
      // - swingAngle: yaw (rotation around Y, driving bat swing)
      // - twistAngle: roll (rotation around Z, driving bat local twist)
      const pitchAngle = Math.atan2(f.y, f.z) * 0.8;
      const swingAngle = -Math.atan2(-f.x, f.z) * 0.8; 
      const twistAngle = Math.atan2(r.y, r.x) * 0.8;  

      // Construct swing rotation (X and Z axes)
      const q_swing = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitchAngle, 0, swingAngle, 'ZXY'));
      
      // Construct local twist rotation around Y-axis
      const q_twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twistAngle);

      // Combine: Twist is applied in the local coordinate space of the swing (blue axis)
      const targetQCombined = new THREE.Quaternion().multiplyQuaternions(q_swing, q_twist);

      this.targetEuler.set(pitchAngle, twistAngle, swingAngle, 'YXZ');
      this.targetQ.slerp(targetQCombined, 0.35); // Smooth network jitter
    }
  }

  bowl(speedParam, targetYParam, targetXParam) {
    if (this.ballInFlight) return;

    this.gameStatus = 'bowling';
    this.onGameEvent('status', 'Ball released...');

    this.ledMat.color.set('#22c55e');

    if (this.ball) {
      this.scene.remove(this.ball);
    }

    const ballGeo = new THREE.SphereGeometry(0.036, 16, 16);
    const ballMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      roughness: 0.35,
      metalness: 0.1
    });
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.ball.position.set(0, 0.8, -11.3);
    this.ball.castShadow = true;
    this.scene.add(this.ball);

    // Use parameters if provided, otherwise default to random slow lobs
    const speed = speedParam !== undefined ? speedParam : (4.0 + Math.random() * 1.5);
    const targetZ = 9.4; // exactly at bat crease
    const targetX = targetXParam !== undefined ? targetXParam : 0.0;
    const targetY = targetYParam !== undefined ? targetYParam : (0.45 + Math.random() * 0.25);

    const distanceZ = targetZ - (-11.3);
    const timeOfFlight = distanceZ / speed;

    const vz = speed;
    const vx = targetX / timeOfFlight;
    
    let g = 9.8;
    // Cap vertical velocity to keep the launch angle shallow (max ~19 degrees)
    const maxVy = speed * 0.35;
    let vy = (targetY - 0.8 + 0.5 * g * Math.pow(timeOfFlight, 2)) / timeOfFlight;

    if (vy > maxVy) {
      vy = maxVy;
      // Recalculate gravity so the ball reaches the target height on a flatter trajectory
      g = (vy * timeOfFlight - (targetY - 0.8)) / (0.5 * Math.pow(timeOfFlight, 2));
      g = Math.max(0.1, g);
    }

    this.currentBallGravity = g;
    this.ballVelocity.set(vx, vy, vz);
    this.ballInFlight = true;
    this.ballHasBounced = false;
    this.collisionDetected = false;

    this.bailsFlying = false;
    this.bail1.position.set(-0.05, 0.718, 10.5);
    this.bail1.rotation.set(0, 0, Math.PI / 2);
    this.bail2.position.set(0.05, 0.718, 10.5);
    this.bail2.rotation.set(0, 0, Math.PI / 2);

    this.balls += 1;
    this.onGameEvent('balls', this.balls);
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
    
    // Collision bounds representing the blade DOWNWARDS from hand pivot (y = -0.98 to y = -0.28)
    const isInsideX = Math.abs(ballLocal.x) < 0.11;
    const isInsideY = ballLocal.y < -0.28 && ballLocal.y > -0.98;
    const isInsideZ = Math.abs(ballLocal.z) < 0.08;

    if (isInsideX && isInsideY && isInsideZ) {
      this.collisionDetected = true;
      this.playSound('hit');
      
      this.currentBallGravity = 9.8; // Restore standard gravity after hit

      const batNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
      
      // Clamp swing power to realistic levels (10 m/s to 35 m/s)
      const normalizedSwing = Math.min(1.0, this.swingSpeed / 8.0); 
      const swingPushSpeed = 10.0 + normalizedSwing * 25.0; 
      const swingPush = batNormal.clone().multiplyScalar(swingPushSpeed);

      const incomingVel = this.ballVelocity.clone();
      const reflectedVel = incomingVel.clone().reflect(batNormal).multiplyScalar(0.25);
      
      this.ballVelocity.copy(reflectedVel.add(swingPush));
      
      // Limit camera shake to a subtle, satisfying rumble (max 0.15 units)
      this.screenShake = normalizedSwing * 0.15;

      this.gameStatus = 'hit';
      this.onGameEvent('status', 'STRIKE!');
      
      // Convert true ball velocity from m/s to km/h for the HUD display
      const speedKmH = this.ballVelocity.length() * 3.6;
      this.onGameEvent('hit-speed', speedKmH.toFixed(1) + ' km/h');
    }
  }

  calculateRuns() {
    const dX = this.ball.position.x;
    const dZ = this.ball.position.z;
    const distance = Math.sqrt(dX * dX + dZ * dZ);

    if (distance >= 50) {
      const isSix = this.ball.position.y > 0.4;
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
      if (distance > 30) runs = 3;
      else if (distance > 15) runs = 2;
      else if (distance > 5) runs = 1;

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

    // 1. Smoothly interpolate orientation to target
    this.batGroup.quaternion.slerp(this.targetQ, 0.22);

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
      this.ballVelocity.y -= this.currentBallGravity * dt;
      this.ballVelocity.multiplyScalar(1 - 0.12 * dt);
      this.ball.position.addScaledVector(this.ballVelocity, dt);

      if (this.ball.position.y <= 0.036 && this.ballVelocity.y < 0) {
        const onPitch = Math.abs(this.ball.position.x) < 1.5 && Math.abs(this.ball.position.z) < 11;
        if (onPitch) {
          this.ball.position.y = 0.036;
          this.ballVelocity.y = -this.ballVelocity.y * 0.68;
          this.ballVelocity.z *= 0.95;
          this.ballHasBounced = true;
        } else {
          this.ballVelocity.y = 0;
          this.ball.position.y = 0.036;
          this.ballVelocity.multiplyScalar(0.7);
        }
      }

      this.checkCollisions();

      if (this.collisionDetected) {
        this.calculateRuns();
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
      this.bail1Vel.y -= 9.8 * dt;
      this.bail1.position.addScaledVector(this.bail1Vel, dt);
      this.bail1.rotation.x += 10 * dt;
      this.bail1.rotation.y += 5 * dt;
      if (this.bail1.position.y < 0.01) {
        this.bail1.position.y = 0.01;
        this.bail1Vel.set(0, 0, 0);
      }

      this.bail2Vel.y -= 9.8 * dt;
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
