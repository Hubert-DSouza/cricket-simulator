/**
 * REFERENCE BACKUP V3: Cricket Simulator Decoupled Swing-Twist & Velocity-Based Reach
 * 
 * Stance/Calibration Stance: Physically pointing DOWNWARDS.
 * Bat Orientation in Game: Hanging DOWNWARDS.
 * 
 * Save date: 2026-06-08
 */

// 1. Bat Geometry Setup (from createBat in CricketGame.js)
/*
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
*/

// 2. Collision Detection Bounds (from checkCollisions in CricketGame.js)
/*
  checkCollisions() {
    if (!this.ball || !this.ballInFlight || this.collisionDetected) return;

    const ballLocal = this.batGroup.worldToLocal(this.ball.position.clone());
    
    // Collision bounds representing the blade DOWNWARDS from hand pivot (generously larger than visual bat)
    const isInsideX = Math.abs(ballLocal.x) < 0.25;
    const isInsideY = ballLocal.y < -0.15 && ballLocal.y > -1.35;
    const isInsideZ = Math.abs(ballLocal.z) < 0.24;

    if (isInsideX && isInsideY && isInsideZ) {
      ...
    }
  }
*/

// 3. Stance/Position Shifting & Ground Clipping Bounds (from animate in CricketGame.js)
/*
    // Position displacement
    const deltaX = this.targetEuler.x - this.baseRotation.x;
    const deltaZ = this.targetEuler.z - this.baseRotation.z;

    // Dynamic stance shifting: velocity-based reach for off-side cover drives (max 12cm reach on fast swings)
    let targetPosX = 0.0;
    if (this.swingSpeed > 2.5 && deltaZ > 0) {
      const reachFactor = Math.min(1.0, (this.swingSpeed - 2.5) / 5.0);
      targetPosX = reachFactor * 0.12;
    }
    // Lift the bat Y position slightly on swing to prevent clipping
    let targetPosY = 1.15 + (deltaX * 0.03); 
    let targetPosZ = 9.40 - (deltaX * 0.12); // Stepping forward down the pitch (forward stride)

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
*/

// 4. Orientation & Mapping Settings (from updateOrientation in CricketGame.js)
/*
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

      // 1. Extract pure Z-twist (Roll) angle from relativeQ
      const twistAngleVal = 2 * Math.atan2(relativeQ.z, relativeQ.w);

      // 2. Construct twist quaternion and divide it out of relativeQ to get pure swing
      const q_twist_quat = new THREE.Quaternion(0, 0, relativeQ.z, relativeQ.w).normalize();
      const relativeQWithoutTwist = new THREE.Quaternion().multiplyQuaternions(relativeQ, q_twist_quat.conjugate());

      // 3. Decompose pure swing quaternion using standard YXZ Euler angles
      const euler = new THREE.Euler().setFromQuaternion(relativeQWithoutTwist, 'YXZ');

      const pitchAngle = -euler.x * 1.2;
      const swingAngle = euler.y * 0.8; 
      const twistAngle = twistAngleVal * 0.8;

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
*/
