/**
 * REFERENCE BACKUP: Cricket Simulator Smooth Movement Mappings & Settings
 * 
 * Stance/Calibration Stance: Physically pointing DOWNWARDS.
 * Bat Orientation in Game: Hanging DOWNWARDS.
 * 
 * Save date: 2026-06-07
 */

// 1. Bat Geometry Setup (from createBat)
/*
createBat() {
  this.batGroup = new THREE.Group();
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

// 2. Collision Detection Bounds (from checkCollisions)
/*
checkCollisions() {
  if (!this.ball || !this.ballInFlight || this.collisionDetected) return;

  const ballLocal = this.batGroup.worldToLocal(this.ball.position.clone());
  
  // Collision bounds representing the blade DOWNWARDS from hand pivot (y = -0.98 to y = -0.28)
  const isInsideX = Math.abs(ballLocal.x) < 0.11;
  const isInsideY = ballLocal.y < -0.28 && ballLocal.y > -0.98;
  const isInsideZ = Math.abs(ballLocal.z) < 0.08;

  if (isInsideX && isInsideY && isInsideZ) {
    ...
  }
}
*/

// 3. Ground Clipping Bounds (from animate)
/*
// Prevent clipping into the ground dynamically
const batTipY = new THREE.Vector3(0, -0.95, 0).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
const batHandleY = new THREE.Vector3(0, 0, 0).applyQuaternion(this.batGroup.quaternion).add(this.batGroup.position).y;
const lowestY = Math.min(batTipY, batHandleY);
if (lowestY < 0.05) {
  this.batGroup.position.y += (0.05 - lowestY);
}
*/

// 4. Orientation & Mapping Settings (from updateOrientation)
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

    // Decompose rotation using stable YXZ Euler ordering
    const euler = new THREE.Euler().setFromQuaternion(relativeQ, 'YXZ');

    // Mappings & Multipliers:
    // - Pitch (1): -euler.x * 1.2 (Sensitivity 1.2, sign inverted)
    // - Swing (2): euler.y * 0.8  (Sensitivity 0.8, mapped to phone screwdriver twist)
    // - Twist (3): euler.z * 0.8  (Sensitivity 0.8, mapped to phone wiper tilt)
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
    this.targetQ.slerp(targetQCombined, 0.35); // Smooth network jitter
  }
}
*/
