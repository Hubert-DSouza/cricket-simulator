/**
 * REFERENCE BACKUP V7: Cricket Simulator Batting Velocity & Collision Mapping (30% Toned-Down Scale)
 * 
 * Save date: 2026-06-16
 */

// 1. Friction & Restitution settings from constructor
/*
    this.groundFriction = 0.995; 
    this.pitchBounceRestitution = 0.82; 
    this.grassBounceRestitution = 0.55; 
*/

// 2. Collision speeds in checkCollisions()
/*
      const batSpeedAmplifier = 3.64; 

      } else if (isVeryWellSwung && isSuperSweet) {
        // MONSTER SIX!
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Bullet Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(26.6, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'MONSTER SIX! Out of the park!';
          const speed = Math.max(28.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(10.0, finalVel.y);
        }
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) {
        // Perfectly Middled! SIX!
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(21.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Perfectly Middled! SIX!';
          const speed = Math.max(22.4, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(8.0, finalVel.y);
        }
      } else if (isWellSwung && hitZone === 'sweet') {
        // Guarantee SIX
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Sweet Spot Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(18.2, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Sweet Spot! SIX!';
          const speed = Math.max(19.6, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(7.0, finalVel.y);
        }
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        if (this.controlMode === 'phone' && loftFactor < 0.10) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(14.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Middled for Four!';
          const speed = Math.max(14.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(1.5, Math.min(4.5, finalVel.y));
        }
*/
