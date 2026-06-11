/**
 * REFERENCE BACKUP V4: Cricket Simulator Decoupled Swing-Twist & Velocity-Based Reach
 * 
 * Stance/Calibration Stance: Physically pointing DOWNWARDS.
 * Bat Orientation in Game: Hanging DOWNWARDS.
 * 
 * Save date: 2026-06-11
 */

// 1. Bat Geometry Setup (from createBat in CricketGame.js)
/*
  createBat() {
    this.batGroup = new THREE.Group();
    // Position the bat group pivot higher (Y=1.15) to clear the ground
    this.batGroup.position.set(0.0, 1.15, 8.84);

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

      const euler = new THREE.Euler().setFromQuaternion(relativeQ, 'YXZ');

      let targetX = euler.x;
      let targetY = euler.y;
      let targetZ = euler.z;

      // Prevent singularity snaps near 90-degree pitch
      if (Math.abs(euler.x) > 1.1) { // ~63 degrees
        const maxDelta = 0.15; // Max radians change per frame (approx 8.5 degrees) to block instant snaps
        const diffY = euler.y - this.prevTargetEuler.y;
        if (Math.abs(diffY) > maxDelta) {
          targetY = this.prevTargetEuler.y + Math.sign(diffY) * maxDelta;
        }
        const diffZ = euler.z - this.prevTargetEuler.z;
        if (Math.abs(diffZ) > maxDelta) {
          targetZ = this.prevTargetEuler.z + Math.sign(diffZ) * maxDelta;
        }
      }

      const pitchAngle = -targetX * 1.2;
      const swingAngle = targetY * 0.8; 
      const twistAngle = targetZ * 0.8;

      // Construct swing rotation (X and Z axes) using pure quaternions to avoid gimbal lock
      const q_pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchAngle);
      const q_swing_z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), swingAngle);
      const q_swing = new THREE.Quaternion().multiplyQuaternions(q_swing_z, q_pitch);
      
      // Construct local twist rotation around Y-axis
      const q_twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twistAngle);

      // Combine: Twist is applied in the local coordinate space of the swing (blue axis)
      const targetQCombined = new THREE.Quaternion().multiplyQuaternions(q_swing, q_twist);

      this.targetEuler.set(pitchAngle, twistAngle, swingAngle, 'YXZ');
      this.targetQ.slerp(targetQCombined, 0.55); // Smooth network jitter with higher responsiveness
    }
  }
*/
