/**
 * REFERENCE BACKUP V12: Cricket Simulator Batting Velocity & Collision Mapping
 * Save date: 2026-06-16
 */

// 1. Friction & Restitution settings from constructor
/*
    this.gravity = 11.0;
    this.groundFriction = 0.985; 
    this.pitchBounceRestitution = 0.82; 
    this.grassBounceRestitution = 0.40; 
*/

// 2. Collision speeds & logic in checkCollisions()
/*
      if (hitZone === 'edge') {
        finalVel.x += lateralDeflection;
        if (this.controlMode === 'phone') {
          // Edge hits respect loft factor via global reshaper
        } else {
          finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
        }
        finalVel.z *= 0.55 * speedRatio; // sliding friction on edge
      } else if (hitZone === 'top') {
        finalVel.x += (Math.random() - 0.5) * 3.0;
        if (this.controlMode === 'phone') {
          // Top hits respect loft factor via global reshaper
        } else {
          finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
        }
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
          // TIER C (Mouse fallback)
          finalVel.y = Math.max(8.5, finalVel.y);
          finalVel.setLength(Math.max(17.5, finalVel.length()));
        }
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) { // threshold lowered by 10% (from 3.0)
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
          // TIER B (Mouse fallback)
          finalVel.y = Math.max(5.5, finalVel.y);
          finalVel.setLength(Math.max(13.5, finalVel.length()));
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
          // TIER A (Mouse fallback)
          finalVel.y = Math.max(4.2, finalVel.y);
          finalVel.setLength(Math.max(11.5, finalVel.length()));
        }
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        if (this.controlMode === 'phone') {
          if (loftFactor < 0.15) {
            timingMsg = 'Middled Ground Drive! FOUR!';
            const speed = Math.max(9.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
          } else if (loftFactor >= 0.35) {
            timingMsg = 'Middled for Four! High Chip!';
            const speed = Math.max(9.5, finalVel.length());
            finalVel.normalize().multiplyScalar(speed);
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
      } else if (connectionQuality < 0.6 || effectiveSwingSpeed < 3.24) { // threshold lowered by 10% (from 3.6)
        const penalty = (1.0 - connectionQuality);
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        if (this.controlMode === 'phone') {
          // Handled via global reshaper below
        } else {
          finalVel.y = finalVel.y * Math.max(0.2, loftFactor);
          finalVel.z *= (0.45 + 0.55 * connectionQuality); // Less sticky/reduced decay for slow/poor connections
        }
      }
*/
