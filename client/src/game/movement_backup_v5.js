/**
 * REFERENCE BACKUP V5: Cricket Simulator Batting Velocity & Collision Mapping
 * 
 * Save date: 2026-06-16
 */

// 1. Batting Collision Physics & Velocity Mapping (from checkCollisions in CricketGame.js)
/*
      // Apply zone-specific modifications & swing quality mapping
      const isWellSwung = effectiveSwingSpeed >= 3.78; // threshold lowered by 10% (from 4.2)
      const isMediumSwing = effectiveSwingSpeed >= 2.16 && effectiveSwingSpeed < 3.78; // thresholds lowered by 10% (from 2.4 / 4.2)
      const isVeryWellSwung = effectiveSwingSpeed >= 4.68; // threshold lowered by 10% (from 5.2)
      const isSuperSweet = hitZone === 'sweet' && distX < 0.10 && distY <= -0.75 && distY >= -1.15;
      const isPerfectMiddle = hitZone === 'sweet' && distX < 0.08 && distY <= -0.85 && distY >= -1.15;
      
      const zSign = finalVel.z < 0 ? -1.0 : 1.0;

      if (hitZone === 'edge') {
        finalVel.x += lateralDeflection;
        finalVel.y = Math.max(1.2, finalVel.y) + (1.5 + Math.random() * 3.5) * speedRatio;
        finalVel.z *= 0.25 + 0.10 * speedRatio;
      } else if (hitZone === 'top') {
        finalVel.x += (Math.random() - 0.5) * 3.0;
        finalVel.y = Math.max(2.0, finalVel.y) + (1.5 + Math.random() * 2.0);
        finalVel.z *= 0.50;
      } else if (isVeryWellSwung && isSuperSweet) {
        // MONSTER SIX! Ball flies extremely high and far
        timingMsg = 'MONSTER SIX! Out of the park!';
        finalVel.y = 12.5 + Math.random() * 3.5; 
        finalVel.z = zSign * Math.max(38.0, Math.abs(finalVel.z) * 1.35);
        finalVel.x = finalVel.x * 0.35; // keep it straight
      } else if (isPerfectMiddle && effectiveSwingSpeed >= 2.7) { // threshold lowered by 10% (from 3.0)
        // Perfectly Middled! SIX!
        timingMsg = 'Perfectly Middled! SIX!';
        finalVel.y = 9.5 + Math.random() * 3.0; 
        finalVel.z = zSign * Math.max(28.0, Math.abs(finalVel.z) * 1.5);
        finalVel.x = finalVel.x * 0.4; // keep it relatively straight
      } else if (isWellSwung && hitZone === 'sweet') {
        // Guarantee SIX
        timingMsg = 'Sweet Spot! SIX!';
        finalVel.y = 8.5 + Math.random() * 2.5; 
        finalVel.z = zSign * Math.max(24.0, Math.abs(finalVel.z));
        finalVel.x = finalVel.x * 0.5; // keep it relatively straight
      } else if ((isMediumSwing && hitZone === 'sweet') || (isWellSwung && hitZone === 'decent')) {
        // Guarantee FOUR
        timingMsg = 'Middled for Four!';
        finalVel.y = 2.0 + Math.random() * 1.5;
        const zSign = finalVel.z < 0 ? -1.0 : 1.0;
        finalVel.z = zSign * Math.max(18.0, Math.abs(finalVel.z));
      } else if (connectionQuality < 0.6 || effectiveSwingSpeed < 3.24) { // threshold lowered by 10% (from 3.6)
        const penalty = (1.0 - connectionQuality);
        finalVel.x += (Math.random() - 0.5) * 7.0 * penalty;
        finalVel.y = Math.max(2.5, finalVel.y) + (4.0 + Math.random() * 3.5) * penalty;
        finalVel.z *= (0.3 + 0.7 * connectionQuality);
      }
*/
