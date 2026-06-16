/**
 * REFERENCE BACKUP V11: Cricket Simulator Ball Trail Reset & Rendering Logic
 * Save date: 2026-06-16
 */

// 1. Trail reset in realBowl()
/*
    // Clear previous meteor trail
    if (this.trailMeshes) {
      this.trailMeshes.forEach(mesh => this.scene.remove(mesh));
      this.trailMeshes = [];
    }
    this.trailHistory = [];
*/

// 2. Trail rendering in animate()
/*
    // Update ball meteor trail (survival mode only, after ball is hit)
    if (this.gameMode === 'survival') {
      if (this.ball && this.ballInFlight && this.collisionDetected && this.ballState === 'delivered') {
        this.trailHistory.push(this.ball.position.clone());
        if (this.trailHistory.length > 20) {
          this.trailHistory.shift();
        }
      } else {
        // Slowly shrink/fade trail when ball is dead, caught or fielded
        if (this.trailHistory && this.trailHistory.length > 0) {
          this.trailHistory.shift();
        }
      }

      // Position, size, color and fade meshes (pool pre-allocated in _initTrailMeshes — no per-frame allocation)
      for (let i = 0; i < this.trailMeshes.length; i++) {
        const mesh = this.trailMeshes[i];
        if (i < this.trailHistory.length) {
          mesh.position.copy(this.trailHistory[i]);
          mesh.visible = true;

          // Distance relative to field center (0, 0, 4.0)
          const dX = mesh.position.x;
          const dZ = mesh.position.z - 4.0;
          const distance = Math.sqrt(dX * dX + dZ * dZ);

          const fade = i / this.trailHistory.length; // 0 (tail) to 1 (head)
          const scaleVal = 0.3 + 1.2 * fade;
          mesh.scale.set(scaleVal, scaleVal, scaleVal);

          if (distance < 11.0) {
            // Opacity almost zero within pitch area
            mesh.material.color.set('#ff0000');
            mesh.material.opacity = 0.02 * fade;
          } else if (distance >= 35.0) {
            // Glowing yellow if boundary
            mesh.material.color.set('#fbbf24'); // Yellow/gold
            mesh.material.opacity = 0.9 * fade;
          } else {
            // Light low opacity red trail
            mesh.material.color.set('#ef4444'); // Red
            mesh.material.opacity = 0.35 * fade;
          }
        } else {
          mesh.visible = false;
        }
      }
    }
*/
