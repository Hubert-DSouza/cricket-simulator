/**
 * REFERENCE BACKUP V8: Cricket Simulator Batting Velocity & Collision Mapping (30% Toned-Down Scale)
 * 
 * Save date: 2026-06-16
 */

// 1. Friction & Restitution settings from constructor
/*
    this.gravity = 12.6;
    this.groundFriction = 0.978; 
    this.pitchBounceRestitution = 0.82; 
    this.grassBounceRestitution = 0.35; 
*/

// 2. Collision speeds in checkCollisions()
/*
      const batSpeedAmplifier = 1.85; 

      } else if (isVeryWellSwung && isSuperSweet) {
        // MONSTER SIX! Ball flies extremely high and far
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Bullet Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(15.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'MONSTER SIX! Out of the park!';
          const speed = Math.max(16.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          // Ensure it has a positive Y launch
          finalVel.y = Math.max(6.0, finalVel.y);
        }
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) { // threshold lowered by 10% (from 3.0)
        // Perfectly Middled! SIX!
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(13.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Perfectly Middled! SIX!';
          const speed = Math.max(14.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(5.0, finalVel.y);
        }
      } else if (isWellSwung && hitZone === 'sweet') {
        // Guarantee SIX
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Sweet Spot Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(11.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Sweet Spot! SIX!';
          const speed = Math.max(13.0, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(4.5, finalVel.y);
        }
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        if (this.controlMode === 'phone' && loftFactor < 0.10) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const speed = Math.max(9.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = -1.5 + Math.random() * 0.5;
        } else {
          timingMsg = 'Middled for Four!';
          const speed = Math.max(9.5, finalVel.length());
          finalVel.normalize().multiplyScalar(speed);
          finalVel.y = Math.max(1.5, Math.min(4.5, finalVel.y)); // modest loft
        }
      } else if (connectionQuality < 0.6 || effectiveSwingSpeed < 3.24) { // threshold lowered by 10% (from 3.6)
        const penalty = (1.0 - connectionQuality);
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        if (this.controlMode === 'phone' && loftFactor < 0.10) {
          // Keep defensive pops / slow connection on the turf
          finalVel.y = -1.0 + Math.random() * 0.5;
        } else {
          if (this.controlMode === 'phone') {
            finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
          }
        }
        finalVel.z *= (0.45 + 0.55 * connectionQuality); // Less sticky/reduced decay for slow/poor connections
      }
*/
