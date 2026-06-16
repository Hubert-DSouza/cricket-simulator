/**
 * REFERENCE BACKUP V6: Cricket Simulator Batting Velocity & Collision Mapping
 * 
 * Save date: 2026-06-16
 */

// 1. Batting Collision Physics & Velocity Mapping (from checkCollisions in CricketGame.js)
/*
      const batNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(this.batGroup.quaternion).normalize();
      const loftFactor = Math.max(-0.2, Math.min(1.2, batNormal.y * 2.5));

      if (hitZone === 'edge') {
        finalVel.x += lateralDeflection;
        if (this.controlMode === 'phone') {
          finalVel.y = (Math.max(1.2, finalVel.y) + (1.5 + Math.random() * 3.5) * speedRatio) * Math.max(0.2, loftFactor);
        } else {
          finalVel.y = Math.max(1.2, finalVel.y) + (1.5 + Math.random() * 3.5) * speedRatio;
        }
        finalVel.z *= 0.25 + 0.10 * speedRatio;
      } else if (hitZone === 'top') {
        finalVel.x += (Math.random() - 0.5) * 3.0;
        if (this.controlMode === 'phone') {
          finalVel.y = (Math.max(2.0, finalVel.y) + (1.5 + Math.random() * 2.0)) * Math.max(0.2, loftFactor);
        } else {
          finalVel.y = Math.max(2.0, finalVel.y) + (1.5 + Math.random() * 2.0);
        }
        finalVel.z *= 0.50;
      } else if (isVeryWellSwung && isSuperSweet) {
        // MONSTER SIX! Ball flies extremely high and far
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Bullet Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          finalVel.z = zSign * Math.max(38.0, Math.abs(finalVel.z) * 1.35);
          finalVel.x = finalVel.x * 0.35; // keep it straight
        } else {
          timingMsg = 'MONSTER SIX! Out of the park!';
          let yVal = 12.5 + Math.random() * 3.5;
          if (this.controlMode === 'phone') {
            yVal *= loftFactor;
          }
          finalVel.y = yVal;
          finalVel.z = zSign * Math.max(38.0, Math.abs(finalVel.z) * 1.35);
          finalVel.x = finalVel.x * 0.35; // keep it straight
        }
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) { // threshold lowered by 10% (from 3.0)
        // Perfectly Middled! SIX!
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          finalVel.z = zSign * Math.max(28.0, Math.abs(finalVel.z) * 1.5);
          finalVel.x = finalVel.x * 0.4; // keep it relatively straight
        } else {
          timingMsg = 'Perfectly Middled! SIX!';
          let yVal = 9.5 + Math.random() * 3.0;
          if (this.controlMode === 'phone') {
            yVal *= loftFactor;
          }
          finalVel.y = yVal;
          finalVel.z = zSign * Math.max(28.0, Math.abs(finalVel.z) * 1.5);
          finalVel.x = finalVel.x * 0.4; // keep it relatively straight
        }
      } else if (isWellSwung && hitZone === 'sweet') {
        // Guarantee SIX
        if (this.controlMode === 'phone' && loftFactor < 0.25) {
          timingMsg = 'Sweet Spot Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          finalVel.z = zSign * Math.max(24.0, Math.abs(finalVel.z));
          finalVel.x = finalVel.x * 0.5; // keep it relatively straight
        } else {
          timingMsg = 'Sweet Spot! SIX!';
          let yVal = 8.5 + Math.random() * 2.5;
          if (this.controlMode === 'phone') {
            yVal *= loftFactor;
          }
          finalVel.y = yVal;
          finalVel.z = zSign * Math.max(24.0, Math.abs(finalVel.z));
          finalVel.x = finalVel.x * 0.5; // keep it relatively straight
        }
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        if (this.controlMode === 'phone' && loftFactor < 0.10) {
          timingMsg = 'Middled Ground Drive! FOUR!';
          finalVel.y = -1.5 + Math.random() * 0.5;
          const zSign = finalVel.z < 0 ? -1.0 : 1.0;
          finalVel.z = zSign * Math.max(18.0, Math.abs(finalVel.z));
        } else {
          timingMsg = 'Middled for Four!';
          let yVal = 2.0 + Math.random() * 1.5;
          if (this.controlMode === 'phone') {
            yVal *= Math.max(0.2, loftFactor);
          }
          finalVel.y = yVal;
          const zSign = finalVel.z < 0 ? -1.0 : 1.0;
          finalVel.z = zSign * Math.max(18.0, Math.abs(finalVel.z));
        }
      } else if (connectionQuality < 0.6 || effectiveSwingSpeed < 3.24) { // threshold lowered by 10% (from 3.6)
        const penalty = (1.0 - connectionQuality);
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        if (this.controlMode === 'phone' && loftFactor < 0.10) {
          // Keep defensive pops / slow connection on the turf
          finalVel.y = -1.0 + Math.random() * 0.5;
        } else {
          let yVal = Math.max(2.5, finalVel.y) + (4.0 + Math.random() * 3.5) * penalty;
          if (this.controlMode === 'phone') {
            yVal *= Math.max(0.2, loftFactor);
          }
          finalVel.y = yVal;
        }
        finalVel.z *= (0.45 + 0.55 * connectionQuality); // Less sticky/reduced decay for slow/poor connections
      }
*/
