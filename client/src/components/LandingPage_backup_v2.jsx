import React, { useState, useEffect, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import * as THREE from 'three';
import { supabase } from '../lib/supabaseClient';

function LandingPage({ onPlayNow, roomCode, pairingUrl, controllerConnected, isMobileDirect, onOpenFeedback }) {
  const [copied, setCopied] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [topThree, setTopThree] = useState([]);
  const [globalInningsPlayed, setGlobalInningsPlayed] = useState(0);
  const [globalGamesFinished, setGlobalGamesFinished] = useState(0);
  const canvasRef = useRef(null);

  useEffect(() => {
    // Fetch leaderboard and global statistics
    const fetchStatsAndLeaderboard = async () => {
      if (!supabase) return;
      try {
        const { data, error } = await supabase
          .rpc('get_player_rankings')
          .limit(3);
        if (!error && data) {
          setTopThree(data);
        }

        const { count, error: countErr } = await supabase
          .rpc('get_player_rankings', {}, { count: 'exact', head: true });
        if (!countErr && count !== null) {
          setGlobalGamesFinished(count);
          setGlobalInningsPlayed(count);
        }
      } catch (err) {
        console.error('Error fetching global stats:', err);
      }
    };
    fetchStatsAndLeaderboard();
  }, []);

  useEffect(() => {
    if (!canvasRef.current) return;

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene();
    const bgColor = '#bae6fd';
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.FogExp2(bgColor, 0.008);

    const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 150);

    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      antialias: true,
      alpha: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    // 2. Lighting
    const hemiLight = new THREE.HemisphereLight('#a5f3fc', '#1e3a1e', 0.65);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffedd5', 2.4);
    sunLight.position.set(26, 14, 10);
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
    scene.add(sunLight);

    // 3. Ground Plane (Grass Circle)
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 1024;
    grassCanvas.height = 1024;
    const gCtx = grassCanvas.getContext('2d');
    
    // Fill base green field
    gCtx.fillStyle = '#22543d'; // Dark forest green
    gCtx.fillRect(0, 0, 1024, 1024);
    
    // Draw alternating vertical lawn cuts (mower stripes)
    gCtx.fillStyle = '#2f7a4d'; // Lighter green mower stripe
    const stripeWidth = 64;
    for (let i = 0; i < 1024; i += stripeWidth * 2) {
      gCtx.fillRect(i, 0, stripeWidth, 1024);
    }
    
    // Draw horizontal cross mower lines
    gCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    const horizontalWidth = 128;
    for (let j = 0; j < 1024; j += horizontalWidth) {
      gCtx.fillRect(0, j, 1024, 6);
    }

    // Add fine blade/speckle noise for organic realism
    for (let k = 0; k < 60000; k++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 1024;
      gCtx.fillStyle = Math.random() > 0.5 ? '#1c3d27' : '#316e45';
      gCtx.fillRect(x, y, 1, 2 + Math.random() * 3);
    }

    const grassTex = new THREE.CanvasTexture(grassCanvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(8, 8);

    const grassGeo = new THREE.CircleGeometry(60, 64);
    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.95,
      metalness: 0.02
    });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, 4.0);
    grass.receiveShadow = true;
    scene.add(grass);

    // 4. Pitch
    const pitchCanvas = document.createElement('canvas');
    pitchCanvas.width = 256;
    pitchCanvas.height = 1024;
    const pCtx = pitchCanvas.getContext('2d');

    // Base pitch clay color
    pCtx.fillStyle = '#c5b083'; // Natural dry straw tan/beige
    pCtx.fillRect(0, 0, 256, 1024);

    // Wear and dust patches at crease ends
    const grad1 = pCtx.createRadialGradient(128, 950, 10, 128, 950, 150);
    grad1.addColorStop(0, '#9c8153'); // Darker worn clay
    grad1.addColorStop(1, '#c5b083');
    pCtx.fillStyle = grad1;
    pCtx.fillRect(0, 800, 256, 224);

    const grad2 = pCtx.createRadialGradient(128, 70, 10, 128, 70, 150);
    grad2.addColorStop(0, '#9c8153');
    grad2.addColorStop(1, '#c5b083');
    pCtx.fillStyle = grad2;
    pCtx.fillRect(0, 0, 256, 200);

    // Draw white popping creases and bowling creases
    pCtx.strokeStyle = '#ffffff';
    pCtx.lineWidth = 6;
    
    // Striker Popping Crease
    pCtx.beginPath();
    pCtx.moveTo(0, 890);
    pCtx.lineTo(256, 890);
    pCtx.stroke();

    // Bowler Popping Crease
    pCtx.beginPath();
    pCtx.moveTo(0, 134);
    pCtx.lineTo(256, 134);
    pCtx.stroke();

    // Side return creases
    pCtx.lineWidth = 4;
    pCtx.beginPath();
    pCtx.moveTo(48, 890);
    pCtx.lineTo(48, 950);
    pCtx.moveTo(208, 890);
    pCtx.lineTo(208, 950);
    pCtx.moveTo(48, 134);
    pCtx.lineTo(48, 70);
    pCtx.moveTo(208, 134);
    pCtx.lineTo(208, 70);
    pCtx.stroke();

    const pitchTex = new THREE.CanvasTexture(pitchCanvas);
    const pitchGeo = new THREE.PlaneGeometry(3.05, 22.56);
    const pitchMat = new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.82,
      metalness: 0.02
    });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.set(0, 0.003, 0);
    pitch.receiveShadow = true;
    scene.add(pitch);

    // 5. Wickets / Stumps (Striker's end and Bowler's end)
    const wickets = new THREE.Group();
    const stumpHeight = 0.71;
    const stumpRadius = 0.012;
    const stumpGeo = new THREE.CylinderGeometry(stumpRadius, stumpRadius, stumpHeight, 8);
    const woodenMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.6 });

    // Striker's End Wickets (at Z = 11.01)
    const positionsX = [-0.1, 0, 0.1];
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, 11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      wickets.add(stump);
    });

    const bailLength = 0.11;
    const bailRadius = 0.008;
    const bailGeo = new THREE.CylinderGeometry(bailRadius, bailRadius, bailLength, 8);
    
    const bail1 = new THREE.Mesh(bailGeo, woodenMat);
    bail1.rotation.z = Math.PI / 2;
    bail1.position.set(-0.05, stumpHeight + bailRadius, 11.01);
    bail1.castShadow = true;
    wickets.add(bail1);

    const bail2 = new THREE.Mesh(bailGeo, woodenMat);
    bail2.rotation.z = Math.PI / 2;
    bail2.position.set(0.05, stumpHeight + bailRadius, 11.01);
    bail2.castShadow = true;
    wickets.add(bail2);

    // Bowler's End Wickets (at Z = -11.01)
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, -11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      wickets.add(stump);
    });

    const bowlerBail1 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail1.rotation.z = Math.PI / 2;
    bowlerBail1.position.set(-0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail1.castShadow = true;
    wickets.add(bowlerBail1);

    const bowlerBail2 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail2.rotation.z = Math.PI / 2;
    bowlerBail2.position.set(0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail2.castShadow = true;
    wickets.add(bowlerBail2);

    scene.add(wickets);

    // 6. Stands texture generator & concrete stands cylinder
    const standCanvas = document.createElement('canvas');
    standCanvas.width = 1024;
    standCanvas.height = 256;
    const sCtx = standCanvas.getContext('2d');

    // Concrete stands background (gradient to look 3D and deep)
    const standGrad = sCtx.createLinearGradient(0, 0, 0, standCanvas.height);
    standGrad.addColorStop(0, '#0f172a');
    standGrad.addColorStop(0.3, '#1e293b');
    standGrad.addColorStop(0.7, '#334155');
    standGrad.addColorStop(1, '#475569');
    sCtx.fillStyle = standGrad;
    sCtx.fillRect(0, 0, standCanvas.width, standCanvas.height);

    // Draw rows of crowd seats with concrete dividers
    const rows = 12;
    const cols = 128;
    const colors = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#f8fafc', '#64748b', '#8b5cf6', '#06b6d4'];
    for (let r = 0; r < rows; r++) {
      const y = 30 + r * 18;
      
      // Horizontal concrete stand shelf
      sCtx.fillStyle = '#0f172a';
      sCtx.fillRect(0, y, standCanvas.width, 3);

      for (let c = 0; c < cols; c++) {
        if (Math.random() > 0.90) continue;

        const x = c * (standCanvas.width / cols) + (Math.random() - 0.5) * 3;
        
        // Spectator Body (Shirt)
        sCtx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        sCtx.fillRect(x - 3, y - 6, 6, 6);
        
        // Head
        sCtx.fillStyle = Math.random() > 0.5 ? '#fbcfe8' : '#fed7aa'; // Skin tones
        sCtx.beginPath();
        sCtx.arc(x, y - 9, 2, 0, Math.PI * 2);
        sCtx.fill();
        
        // Hair or Cap
        sCtx.fillStyle = Math.random() > 0.4 ? '#1e293b' : '#b45309';
        sCtx.beginPath();
        sCtx.arc(x, y - 10, 1.8, Math.PI, 0); // top half
        sCtx.fill();
      }
    }

    const standsTex = new THREE.CanvasTexture(standCanvas);
    standsTex.wrapS = THREE.RepeatWrapping;
    standsTex.repeat.set(6, 1);

    // Concrete stadium cylinder
    const standsGeo = new THREE.CylinderGeometry(45, 45, 12, 64, 1, true);
    const standsMat = new THREE.MeshStandardMaterial({
      map: standsTex,
      side: THREE.DoubleSide,
      roughness: 0.8,
      metalness: 0.1
    });
    const stands = new THREE.Mesh(standsGeo, standsMat);
    stands.position.set(0, 6.0, 4.0);
    scene.add(stands);

    // 7. Roof Torus
    const roofGeo = new THREE.TorusGeometry(45, 1.0, 8, 64);
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, 12.0, 4.0);
    scene.add(roof);

    // 8. Banners
    const slogans = ['★ GO SIX! ★', '★ BOUNDARY! ★', '★ POWERPLAY ★', '★ CRICKET SIM ★', '★ CHASE MODE ★', '★ SURVIVAL ★'];
    const bannersGroup = new THREE.Group();
    for (let i = 0; i < slogans.length; i++) {
      const bAngle = (i / slogans.length) * Math.PI * 2;
      const br = 44.8;
      const bx = br * Math.sin(bAngle);
      const bz = 4.0 + br * Math.cos(bAngle);

      const bannerGeo = new THREE.PlaneGeometry(6, 2.5);
      const bCanvas = document.createElement('canvas');
      bCanvas.width = 256;
      bCanvas.height = 128;
      const bCtx = bCanvas.getContext('2d');

      // Colorful gradients
      const bGrad = bCtx.createLinearGradient(0, 0, 256, 128);
      if (i % 3 === 0) {
        bGrad.addColorStop(0, '#f59e0b');
        bGrad.addColorStop(1, '#ef4444');
      } else if (i % 3 === 1) {
        bGrad.addColorStop(0, '#3b82f6');
        bGrad.addColorStop(1, '#8b5cf6');
      } else {
        bGrad.addColorStop(0, '#10b981');
        bGrad.addColorStop(1, '#06b6d4');
      }
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(0, 0, 256, 128);

      // Fancy white border
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(4, 4, 248, 120);

      // Text
      bCtx.fillStyle = '#ffffff';
      bCtx.font = 'bold 26px sans-serif';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.shadowColor = 'rgba(0,0,0,0.5)';
      bCtx.shadowBlur = 4;
      bCtx.fillText(slogans[i], 128, 64);

      const bTex = new THREE.CanvasTexture(bCanvas);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        side: THREE.DoubleSide,
        roughness: 0.5
      });
      const banner = new THREE.Mesh(bannerGeo, bMat);
      banner.position.set(bx, 10.5, bz);
      banner.lookAt(0, 10.5, 4.0); // face towards center
      bannersGroup.add(banner);
    }
    scene.add(bannersGroup);

    // 9. Boundary Advertising Boards
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 64;
    const boardCtx = boardCanvas.getContext('2d');
    boardCtx.fillStyle = '#0f172a'; // Navy board
    boardCtx.fillRect(0, 0, 512, 64);
    
    // Draw neon neobrutalist borders & branding
    boardCtx.strokeStyle = '#f59e0b';
    boardCtx.lineWidth = 4;
    boardCtx.strokeRect(0, 0, 512, 64);
    boardCtx.fillStyle = '#ffffff';
    boardCtx.font = 'bold 22px sans-serif';
    boardCtx.textAlign = 'center';
    boardCtx.fillText('★ CRICKET SIMULATOR ★', 256, 38);
    
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.wrapS = THREE.RepeatWrapping;
    boardTex.repeat.set(16, 1); // Repeat around the circumference
    
    const boardGeo = new THREE.CylinderGeometry(34.9, 34.9, 0.4, 64, 1, true);
    const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, side: THREE.DoubleSide, roughness: 0.7 });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.position.set(0, 0.2, 4.0);
    scene.add(boardMesh);

    // 10. Giant Floodlight Towers
    const towerGroup = new THREE.Group();
    const towerAngles = [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4];
    towerAngles.forEach((angle) => {
      const r = 46.5;
      const lx = r * Math.sin(angle);
      const lz = 4.0 + r * Math.cos(angle);
      
      // Light Pole structure
      const poleGeo = new THREE.CylinderGeometry(0.18, 0.4, 22, 8);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.3 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(lx, 11, lz);
      towerGroup.add(pole);
      
      // Light Head Grid
      const headGeo = new THREE.BoxGeometry(2.8, 1.8, 0.4);
      const headMat = new THREE.MeshStandardMaterial({ color: '#1e293b' });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(lx, 22, lz);
      head.lookAt(0, 1.5, 4.0);
      
      // Array of small glowing bulb points
      const bulbGeo = new THREE.SphereGeometry(0.15, 8, 8);
      const bulbMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' }); // Warm white glow
      for (let xOff = -1.0; xOff <= 1.0; xOff += 0.5) {
        for (let yOff = -0.6; yOff <= 0.6; yOff += 0.4) {
          const bulb = new THREE.Mesh(bulbGeo, bulbMat);
          bulb.position.set(xOff, yOff, 0.22);
          head.add(bulb);
        }
      }
      towerGroup.add(head);

      // Volumetric light beam pointing from the floodlights down to the ground
      const beamGeo = new THREE.CylinderGeometry(0.5, 12, 28, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#ffedd5',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(lx, 21.5, lz);
      beam.lookAt(0, 0.2, 4.0);
      beam.rotateX(Math.PI / 2);
      towerGroup.add(beam);
    });
    scene.add(towerGroup);

    // 11. Voxel Sun
    const sunGeo = new THREE.BoxGeometry(5.0, 5.0, 5.0);
    const sunMat = new THREE.MeshBasicMaterial({ color: '#fef08a' }); // Glowing yellow/amber sun
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunMesh.position.set(41.6, 22.4, 16.0);
    scene.add(sunMesh);

    // 12. Voxel Clouds
    const clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.85
    });

    const cloudConfigs = [
      { x: -35, z: -35, y: 22, scaleX: 14, scaleZ: 7 },
      { x: 28, z: -20, y: 26, scaleX: 12, scaleZ: 9 },
      { x: -22, z: 25, y: 20, scaleX: 9, scaleZ: 9 },
      { x: 32, z: 30, y: 25, scaleX: 16, scaleZ: 7 }
    ];

    cloudConfigs.forEach((cfg) => {
      const cloudGroup = new THREE.Group();
      
      // Base layer
      const baseGeo = new THREE.BoxGeometry(cfg.scaleX, 1.6, cfg.scaleZ);
      const base = new THREE.Mesh(baseGeo, cloudMat);
      base.castShadow = true;
      base.receiveShadow = true;
      cloudGroup.add(base);

      // Top block
      const topGeo = new THREE.BoxGeometry(cfg.scaleX * 0.65, 1.2, cfg.scaleZ * 0.7);
      const topMesh = new THREE.Mesh(topGeo, cloudMat);
      topMesh.position.set(cfg.scaleX * 0.1, 1.3, -cfg.scaleZ * 0.05);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      cloudGroup.add(topMesh);

      // Bottom/side extension
      const sideGeo = new THREE.BoxGeometry(cfg.scaleX * 0.5, 1.0, cfg.scaleZ * 0.5);
      const sideMesh = new THREE.Mesh(sideGeo, cloudMat);
      sideMesh.position.set(-cfg.scaleX * 0.2, -0.7, cfg.scaleZ * 0.1);
      sideMesh.castShadow = true;
      sideMesh.receiveShadow = true;
      cloudGroup.add(sideMesh);

      cloudGroup.position.set(cfg.x, cfg.y, cfg.z);
      scene.add(cloudGroup);
      
      clouds.push({
        mesh: cloudGroup,
        speed: 0.2 + Math.random() * 0.3,
        initialX: cfg.x
      });
    });

    // 13. Animation Loop
    let time = 0;
    let reqId;
    const clock = new THREE.Clock();

    const animate = () => {
      reqId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
      time += dt * 0.035; // slow rotate (reduced speed and frame-rate independent)
      
      camera.position.x = 30 * Math.sin(time);
      camera.position.z = 4.0 + 30 * Math.cos(time);
      camera.position.y = 8.0 + 3.0 * Math.sin(time * 0.5);
      camera.lookAt(0, 2.0, 4.0);
      
      // Cloud Drift Animation
      clouds.forEach(c => {
        c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > 65) {
          c.mesh.position.x = -65;
        }
      });

      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!canvasRef.current) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(reqId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    };
  }, []);

  const handleCopy = () => {
    const textToCopy = pairingUrl || 'https://swing.gg';
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(textToCopy)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch((err) => {
          console.error('Failed to copy text: ', err);
          fallbackCopy(textToCopy);
        });
    } else {
      fallbackCopy(textToCopy);
    }
  };

  const fallbackCopy = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    // Avoid scrolling to bottom
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      const successful = document.execCommand('copy');
      if (successful) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        console.error('Fallback copy was unsuccessful');
      }
    } catch (err) {
      console.error('Fallback: Oops, unable to copy', err);
    }
    document.body.removeChild(textArea);
  };

  return (
    <div className="pairing-container" style={{ position: 'relative', overflowX: 'hidden', background: 'transparent', paddingBottom: '80px' }}>
      
      {/* CSS Animation Keyframes and global styles */}
      <style>{`
        @keyframes pulse {
          0% { opacity: 0.4; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.1); }
          100% { opacity: 0.4; transform: scale(1); }
        }
      `}</style>

      {/* 3D Canvas Background */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          zIndex: 1,
          pointerEvents: 'none'
        }}
      />

      {/* Content wrapper to sit on top of 3D canvas */}
      <div style={{ position: 'relative', zIndex: 5, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>

        {/* HEADER / NAVIGATION BAR */}
        <nav className="nav" id="top" aria-label="Main" style={{ position: 'fixed', top: '16px', zIndex: 10 }}>
          <a className="logo" href="/" aria-label="Swing Sports home">
            <span className="l1">S</span>
            <span className="l2">w</span>
            <span className="l3">i</span>
            <span className="l4">n</span>
            <span className="l5">g</span>
            <span className="l6">&nbsp;</span>
            <span className="l7">S</span>
            <span className="l1">p</span>
            <span className="l2">o</span>
            <span className="l3">r</span>
            <span className="l4">t</span>
            <span className="l5">s</span>
          </a>
          <a href="/" className="nav-link nl-cricket">Home</a>
          <a href="#feedback" onClick={(e) => { e.preventDefault(); onOpenFeedback('feature', 'landing_header'); }} className="nav-link nl-cricket">Feedback</a>
          <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" className="nav-link nl-cricket">Discord</a>
        </nav>
        <div style={{
          marginTop: '110px',
          marginBottom: '10px',
          backgroundColor: 'var(--ink)',
          color: '#ffffff',
          padding: '10px 24px',
          borderRadius: '999px',
          border: '3px solid var(--ink)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '16px',
          fontFamily: "'Space Grotesk', sans-serif",
          fontWeight: '800',
          fontSize: '0.95rem',
          boxShadow: '0 4px 0 var(--ink)',
          textTransform: 'uppercase',
          zIndex: 10
        }}>
          <span style={{ color: 'var(--coral)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="live-dot" style={{
              width: '10px',
              height: '10px',
              backgroundColor: 'var(--coral)',
              borderRadius: '50%',
              display: 'inline-block',
              animation: 'pulse 1.5s infinite ease-in-out'
            }} />
            LIVE NOW
          </span>
          <span style={{ color: 'rgba(255,255,255,0.4)' }}>|</span>
          <span style={{ display: 'flex', gap: '4px' }}>
            <strong style={{ color: 'var(--sun)' }}>{globalInningsPlayed}</strong> TOTAL INNINGS PLAYED
          </span>
        </div>

        {/* MAIN HERO CONTENT (3 COLUMNS) */}
        <main className="menu-content-wrapper" style={{
          maxWidth: '1200px',
          width: '100%',
          display: 'flex',
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: '24px',
          alignItems: 'stretch',
          justifyContent: 'center',
          padding: '20px',
          marginTop: '10px',
          boxSizing: 'border-box'
        }}>
          
          {/* Column 1 (Left): QR Code & Pairing */}
          <div style={{ flex: '1 1 320px', maxWidth: '380px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {isMobileDirect ? (
              <div className="pairing-card-right p-8 flex flex-col items-start gap-6" style={{ height: '100%', justifyContent: 'flex-start', border: '4px solid var(--ink)', boxShadow: '0 10px 0 var(--ink)', backgroundColor: '#ffffff' }}>
                <h2 style={{ color: 'var(--ink)', fontSize: '1.8rem', margin: 0, fontFamily: "'Baloo 2', sans-serif", fontWeight: '800' }}>
                  Mobile Setup
                </h2>
                <div className="flex flex-col gap-4 text-left font-semibold leading-relaxed" style={{ color: '#475569', fontSize: '1.15rem' }}>
                  <p style={{ margin: 0 }}>hey there! if you are seeing this, you're probably on your phone</p>
                  <p style={{ margin: 0 }}>well not to worry</p>
                  <p style={{ margin: 0 }}>Open <strong>swingsports.online</strong> on your laptop, PC, or iPad right now.</p>
                  <p style={{ margin: 0 }}>A QR code will pop up on that screen.</p>
                  <p style={{ margin: 0 }}>Once you see it, use this phone to scan it,</p>
                  <p style={{ margin: 0 }}>this screen will instantly turn into your bat.</p>
                </div>
              </div>
            ) : (
              <div className="pairing-card-right p-6 flex flex-col items-center gap-4" style={{ height: '100%', justifyContent: 'center', backgroundColor: '#ffffff' }}>
                
                <div className="text-center w-full">
                  <h2 style={{ color: 'var(--ink)', fontSize: '1.25rem', margin: '6px 0 0 0', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    SCAN TO CONNECT
                  </h2>
                </div>

                {/* Glow Frame / QR Frame */}
                <div className="swing-qr-glow-frame flex items-center justify-center p-3 my-1" style={{ border: '3px solid var(--ink)', borderRadius: '16px', backgroundColor: '#ffffff', boxShadow: '0 4px 0 var(--ink)' }}>
                  <div className="bg-white p-2 rounded">
                    <QRCodeCanvas 
                      value={pairingUrl || 'https://swing.gg'} 
                      size={140} 
                      bgColor="#ffffff" 
                      fgColor="#000000" 
                    />
                  </div>
                </div>

                {/* Copy Link Widget */}
                <div className="pairing-input-widget" style={{ gap: '10px', marginBottom: '4px', width: '100%' }}>
                  <span className="font-mono select-all flex-1 text-xs break-all text-left leading-normal" style={{ color: 'var(--ink)', fontWeight: 'bold' }} title={pairingUrl}>
                    {pairingUrl ? pairingUrl.substring(pairingUrl.indexOf('//') + 2) : 'swing.gg'}
                  </span>
                  <button 
                    onClick={handleCopy}
                    className="pairing-copy-btn"
                    style={{
                      backgroundColor: 'var(--purple)',
                      color: '#ffffff',
                      border: '2px solid var(--ink)',
                      borderRadius: '999px',
                      padding: '4px 12px',
                      fontFamily: "'Baloo 2', sans-serif",
                      fontWeight: '800',
                      fontSize: '0.75rem',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                      boxShadow: '0 2.5px 0 var(--ink)',
                      transition: 'transform 0.1s, box-shadow 0.1s',
                      flexShrink: 0
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-1px)';
                      e.currentTarget.style.boxShadow = '0 3.5px 0 var(--ink)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'none';
                      e.currentTarget.style.boxShadow = '0 2.5px 0 var(--ink)';
                    }}
                    onMouseDown={(e) => {
                      e.currentTarget.style.transform = 'translateY(1.5px)';
                      e.currentTarget.style.boxShadow = '0 1px 0 var(--ink)';
                    }}
                    onMouseUp={(e) => {
                      e.currentTarget.style.transform = 'translateY(-1px)';
                      e.currentTarget.style.boxShadow = '0 3.5px 0 var(--ink)';
                    }}
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>

                {/* Helper info cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    backgroundColor: 'var(--cream)',
                    border: '2.5px solid var(--ink)',
                    borderRadius: '12px',
                    padding: '8px 12px',
                    boxShadow: '0 3px 0 var(--ink)',
                    textAlign: 'left'
                  }}>
                    <div>
                      <div style={{ fontWeight: '900', color: 'var(--ink)', fontSize: '0.85rem', lineHeight: '1.2' }}>No App Required</div>
                      <div style={{ fontWeight: '750', color: '#64748b', fontSize: '0.75rem' }}>Just your phone</div>
                    </div>
                  </div>
                  
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    backgroundColor: 'var(--cream)',
                    border: '2.5px solid var(--ink)',
                    borderRadius: '12px',
                    padding: '8px 12px',
                    boxShadow: '0 3px 0 var(--ink)',
                    textAlign: 'left'
                  }}>
                    <div>
                      <div style={{ fontWeight: '900', color: 'var(--ink)', fontSize: '0.85rem', lineHeight: '1.2' }}>Phone = Bat</div>
                      <div style={{ fontWeight: '750', color: '#64748b', fontSize: '0.75rem' }}>Screen = Stadium</div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Column 2 (Center): Pitch Video Showcase */}
          <div style={{ flex: '1.2 1 340px', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div className="pairing-card-left p-6 flex flex-col gap-5 items-center text-center" style={{ height: '100%', justifyContent: 'space-between', backgroundColor: '#ffffff' }}>
              <div className="flex flex-col items-center gap-3 w-full">
                <h1 style={{
                  fontSize: '2.2rem',
                  color: 'var(--ink)',
                  margin: 0,
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '950',
                  lineHeight: '1.05',
                  textTransform: 'uppercase'
                }}>
                  YOUR PHONE<br/>
                  <span style={{ color: 'var(--green)' }}>IS THE BAT.</span>
                </h1>
                
                <div style={{
                  backgroundColor: 'var(--sun)',
                  color: 'var(--ink)',
                  border: '2.5px solid var(--ink)',
                  borderRadius: '999px',
                  padding: '4px 16px',
                  fontWeight: '900',
                  fontSize: '0.8rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 3px 0 var(--ink)'
                }}>
                  SMASH SIXES USING YOUR PHONE
                </div>

                <div style={{ width: '100%', position: 'relative', marginTop: '6px' }}>
                  <img 
                    src="/cricket_demo.gif" 
                    alt="Cricket Gameplay Demo" 
                    style={{ 
                      width: '100%', 
                      maxHeight: '210px', 
                      objectFit: 'cover', 
                      borderRadius: '12px', 
                      border: '3px solid var(--ink)', 
                      boxShadow: '0 5px 0 var(--ink)' 
                    }} 
                  />
                </div>
                
                {/* Features Row */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-around',
                  width: '100%',
                  marginTop: '12px',
                  gap: '6px'
                }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', flex: 1 }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>SWING<br/>your phone</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', flex: 1 }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>SMASH<br/>sixes</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', flex: 1 }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>COMPETE<br/>globally</span>
                  </div>
                </div>

                {/* PLAY NOW Big Button */}
                <button 
                  onClick={onPlayNow}
                  className="neo-btn neo-btn-green w-full py-3"
                  style={{
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: '900',
                    fontSize: '1.2rem',
                    marginTop: '12px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  PLAY NOW
                </button>
              </div>

              {/* Bottom horizontal features pill */}
              <div style={{
                backgroundColor: 'var(--ink)',
                color: '#ffffff',
                padding: '8px 12px',
                borderRadius: '999px',
                display: 'flex',
                justifyContent: 'space-between',
                width: '100%',
                boxSizing: 'border-box',
                fontSize: '0.7rem',
                fontWeight: '900',
                border: '2.5px solid var(--ink)',
                gap: '2px',
                marginTop: '10px'
              }}>
                <span style={{ color: 'var(--sun)' }}>No download</span>
                <span style={{ color: 'rgba(255,255,255,0.3)' }}>|</span>
                <span style={{ color: 'var(--sky)' }}>No signup</span>
                <span style={{ color: 'rgba(255,255,255,0.3)' }}>|</span>
                <span style={{ color: 'var(--green)' }}>30s to start</span>
              </div>
            </div>
          </div>

          {/* Column 3 (Right): Leaderboard & Global Records */}
          <div style={{ flex: '1 1 320px', maxWidth: '380px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            
            {/* Global Records Box */}
            <div className="pairing-card-left p-5 flex flex-col gap-3" style={{ backgroundColor: '#ffffff' }}>
              <h3 style={{ fontSize: '1.1rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px', letterSpacing: '0.05em' }}>
                GLOBAL RECORDS
              </h3>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {/* Highest Score */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--cream)',
                  border: '2.5px solid var(--ink)',
                  borderRadius: '12px',
                  padding: '8px 12px',
                  boxShadow: '0 3px 0 var(--ink)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>HIGHEST SCORE</div>
                      <div style={{ fontSize: '0.65rem', fontWeight: '700', color: '#64748b' }}>{topThree[0]?.player_name || 'GUEST'}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '1.3rem', fontWeight: '900', color: 'var(--purple)' }}>
                    {topThree[0]?.runs || '226'}
                  </div>
                </div>

                {/* Longest Six */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--cream)',
                  border: '2.5px solid var(--ink)',
                  borderRadius: '12px',
                  padding: '8px 12px',
                  boxShadow: '0 3px 0 var(--ink)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>LONGEST SIX</div>
                      <div style={{ fontSize: '0.65rem', fontWeight: '700', color: '#64748b' }}>GUEST</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '1.3rem', fontWeight: '900', color: 'var(--coral)' }}>
                    112m
                  </div>
                </div>

                {/* Fastest Fifty */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--cream)',
                  border: '2.5px solid var(--ink)',
                  borderRadius: '12px',
                  padding: '8px 12px',
                  boxShadow: '0 3px 0 var(--ink)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '900', color: 'var(--ink)', lineHeight: '1.2' }}>FASTEST FIFTY</div>
                      <div style={{ fontSize: '0.65rem', fontWeight: '700', color: '#64748b' }}>GUEST</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '1.3rem', fontWeight: '900', color: 'var(--sky)' }}>
                    18 <span style={{ fontSize: '0.75rem' }}>balls</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Top Batters Box */}
            <div className="pairing-card-left p-5 flex flex-col gap-3" style={{ backgroundColor: '#ffffff' }}>
              <h3 style={{ fontSize: '1.1rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                TOP BATTERS
              </h3>
              
              {topThree.length === 0 ? (
                <p style={{ color: '#64748b', fontWeight: 'bold', fontSize: '0.85rem', margin: 0 }}>
                  No scores submitted yet. Start playing to climb the ranks!
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {topThree.map((row, index) => {
                    const localPlayerId = localStorage.getItem('cricket_leaderboard_player_id');
                    const isLocalPlayer = localPlayerId && row.player_id === localPlayerId;
                    
                    const rankBadgeColor = index === 0 ? 'var(--sun)' : (index === 1 ? '#cbd5e1' : '#b45309');
                    const rankBadgeTextColor = index === 2 ? '#ffffff' : 'var(--ink)';

                    return (
                      <div 
                        key={row.player_id} 
                        style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'space-between', 
                          padding: '8px 12px', 
                          backgroundColor: isLocalPlayer ? '#e0f2fe' : '#ffffff', 
                          border: '2.5px solid var(--ink)', 
                          borderRadius: '12px',
                          boxShadow: '0 3px 0 var(--ink)',
                          fontWeight: 'bold',
                          color: 'var(--ink)'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ 
                            display: 'inline-flex', 
                            alignItems: 'center', 
                            justifyContent: 'center', 
                            width: '24px', 
                            height: '24px', 
                            borderRadius: '50%', 
                            border: '2px solid var(--ink)',
                            backgroundColor: rankBadgeColor, 
                            color: rankBadgeTextColor,
                            fontSize: '0.8rem',
                            fontWeight: '900'
                          }}>
                            {row.rank}
                          </span>
                          <span style={{ textTransform: 'uppercase', fontSize: '0.85rem' }}>
                            {row.player_name} {isLocalPlayer && <span style={{ color: 'var(--sky)', fontSize: '0.65rem', fontWeight: '900' }}>(YOU)</span>}
                          </span>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ color: 'var(--coral)', fontWeight: '900', fontSize: '0.95rem' }}>{row.runs}</span>
                          <span style={{ color: '#64748b', fontSize: '0.7rem', marginLeft: '3px' }}>({row.balls_faced}b)</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <a 
                href="#faq"
                className="neo-btn neo-btn-purple w-full py-2"
                style={{
                  fontFamily: "'Space Grotesk', sans-serif",
                  fontWeight: '900',
                  fontSize: '0.85rem',
                  textDecoration: 'none',
                  boxSizing: 'border-box',
                  textAlign: 'center',
                  display: 'flex',
                  marginTop: '4px'
                }}
              >
                VIEW FULL LEADERBOARD
              </a>
            </div>

          </div>
        </main>


      {/* FAQ SECTION */}
      <section id="faq" className="w-full max-w-6xl mx-auto px-6 py-12 mb-16">
        <div className="pairing-card-left p-8 md:p-12">
          
          <h2 style={{ fontSize: '2.5rem', textAlign: 'center', marginBottom: '2.5rem', color: 'var(--ink)', textShadow: '0 3px 0 rgba(45,36,64,0.15)' }}>
            FAQ's
          </h2>
          
          <div className="grid md:grid-cols-2 gap-6 items-stretch">
            
            {/* FAQ: Controller connection issues */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>My phone controller isn't pairing or connecting. What should I do?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  First, check that both your phone and computer are connected to the exact same Wi-Fi network. If they are on the same network and it still won't connect, try switching off cellular/mobile data on your phone. This forces your phone to route all traffic exclusively through Wi-Fi, bypassing mobile carrier firewalls that block the direct peer-to-peer connection.
                </p>
              </div>
            </div>

            {/* FAQ 1 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Do I need VR or a special controller?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  No. Just the phone in your hand and the computer screen in front of you.
                </p>
              </div>
            </div>

            {/* FAQ 2 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Do I need to install an app or make an account?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  No. You don't have to download anything or sign up. It runs completely inside your phone and laptop web browsers.
                </p>
              </div>
            </div>

            {/* FAQ 3 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>How does it know I'm swinging?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  Your phone has built-in motion sensors. When you scan the QR code, the laptop reads those angles in real-time.
                </p>
              </div>
            </div>

            {/* FAQ 4 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Do I need to allow sensor access on my phone?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  Yes. Your browser will ask for permission to access your phone's motion and orientation sensors. This is completely safe and is strictly required to transmit your physical movements to the game screen in real-time.
                </p>
              </div>
            </div>

            {/* FAQ 5 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>What data is being collected?</h3>
                <p className="text-sm font-bold leading-relaxed" style={{ color: '#475569' }}>
                  We do not collect any personal information or account data. The game only processes your real-time motion data to handle the gameplay, alongside anonymous web analytics via Microsoft Clarity and PostHog to help us track performance and find bugs. For a full breakdown, please refer to our Privacy Policy.
                </p>
              </div>
            </div>


          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer style={{
        width: '100%',
        alignSelf: 'stretch',
        margin: '45px 0 0 0',
        padding: '16px 24px',
        backgroundColor: '#ffffff',
        borderTop: '3px solid var(--ink)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '10px',
        fontFamily: "'Space Grotesk', sans-serif",
        color: 'var(--ink)',
        position: 'relative',
        zIndex: 5,
        boxSizing: 'border-box'
      }}>
        <div className="footer-links">
          <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" style={{ color: 'var(--ink)', textDecoration: 'none', borderBottom: '2px solid var(--purple)' }}>discord</a>
          <span className="footer-separator">·</span>
          <a 
            href="#feedback" 
            onClick={(e) => { e.preventDefault(); onOpenFeedback('bug', 'landing_footer'); }} 
            style={{ color: 'var(--ink)', textDecoration: 'none', borderBottom: '2px solid var(--purple)', cursor: 'pointer' }}
          >
            feedback
          </a>
          <span className="footer-separator">·</span>
          <a 
            href="#privacy" 
            onClick={(e) => { e.preventDefault(); setShowPrivacy(true); }} 
            style={{ color: 'var(--ink)', textDecoration: 'none', borderBottom: '2px solid var(--purple)', cursor: 'pointer' }}
          >
            privacy policy
          </a>
          <span className="footer-separator">·</span>
          <a href="mailto:swingsportsofficial@gmail.com" style={{ color: 'var(--ink)', textDecoration: 'none', borderBottom: '2px solid var(--purple)' }}>mail</a>
        </div>
        <div style={{ fontSize: '0.85rem', fontWeight: 'bold', color: '#64748b' }}>
          more games coming soon
        </div>
        <div style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#64748b', marginTop: '8px' }}>
          © 2026 swing sports.
        </div>
      </footer>

      {showPrivacy && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(250, 245, 235, 0.96)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
          overflowY: 'auto'
        }}>
          <div className="pairing-card-left" style={{
            maxWidth: '700px',
            width: '100%',
            backgroundColor: '#ffffff',
            border: '4px solid var(--ink)',
            borderRadius: '24px',
            padding: '32px',
            boxShadow: '8px 8px 0px var(--ink)',
            maxHeight: '90vh',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            position: 'relative'
          }}>
            <button 
              onClick={() => setShowPrivacy(false)}
              style={{
                alignSelf: 'flex-start',
                backgroundColor: 'var(--coral)',
                color: '#ffffff',
                border: '3px solid var(--ink)',
                borderRadius: '999px',
                padding: '8px 20px',
                fontFamily: "'Space Grotesk', sans-serif",
                fontWeight: '800',
                fontSize: '0.9rem',
                textTransform: 'uppercase',
                cursor: 'pointer',
                boxShadow: '0 4px 0 var(--ink)',
                transition: 'transform 0.1s, box-shadow 0.1s'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'translateY(2px)';
                e.currentTarget.style.boxShadow = '0 2px 0 var(--ink)';
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
              }}
            >
              ← BACK
            </button>

            <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900', fontSize: '2rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: 'var(--ink)' }}>
              PRIVACY POLICY
            </h1>

            <p style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 'bold', margin: 0 }}>
              Last updated: 15-06-2026
            </p>

            <div style={{
              backgroundColor: 'rgba(59, 130, 246, 0.08)',
              border: '2px solid var(--purple)',
              borderRadius: '12px',
              padding: '16px',
              fontSize: '0.85rem',
              fontWeight: '600',
              lineHeight: '1.5',
              color: 'var(--ink)'
            }}>
              <strong>PostHog Analytics Notice:</strong> This website uses PostHog to analyze user interactions, capture gameplay telemetry (like room creation and game outcomes), and help us improve the game. By using this site, you agree to the collection and processing of aggregate data as described here and in the PostHog Privacy Policy.
            </div>

            <div style={{
              fontSize: '0.9rem',
              fontWeight: '600',
              lineHeight: '1.6',
              color: '#475569',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}>
              <p>Welcome to <strong>Swing Sports Cricket Simulator</strong>. Here is a quick and simple breakdown of how we treat your privacy.</p>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>1) We Do Not Sell Your Info</h3>
                <p style={{ margin: 0 }}>First things first: we absolutely do <strong>not</strong> sell your data to anyone. Any data processing is done purely by our infrastructure partners, Supabase and PostHog, solely to keep the game running smoothly.</p>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>2) What We Keep Tabs On</h3>
                <p style={{ margin: 0 }}>While you're playing cricket in your bedroom, the game processes:</p>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li><strong>Your Player Name:</strong> Completely optional! Enter whatever nickname or pseudonym you want for the leaderboard.</li>
                  <li><strong>Gameplay Statistics:</strong> Runs scored, wickets taken, balls faced, boundaries hit, and your selected game settings.</li>
                  <li><strong>Under-the-Hood Telemetry:</strong> Temporary signals to link your phone controller to your computer.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>3) Where Does Everything Go?</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li><strong>Real-time Motion Streams:</strong> Your phone's gyroscope angles and tap inputs are processed live in-memory and relayed directly between your phone and computer. This sensor stream is <strong>never</strong> saved to a database.</li>
                  <li><strong>The Leaderboard:</strong> When you submit a high score, your player name, runs, wickets, balls faced, and the timestamp are saved to our database.</li>
                  <li><strong>Game Analytics:</strong> Anonymous event logs are sent to PostHog to help us spot bugs and balance the physics.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>4) Cookies & Web Tech Stuff</h3>
                <p style={{ margin: 0 }}>We don't use tracking cookies of our own. Our analytics and database services might use standard local storage or cookies in your browser to remember pairing states and active sessions.</p>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>5) How We Detect Devices</h3>
                <p style={{ margin: 0 }}>We check your browser's user agent locally on your device to figure out if you're loading the site on a phone (so we can show the bat controller screen) or a laptop (so we can show the main stadium game). We don't store this check on our servers.</p>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>6) Why We Need This Data</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li>To host and display the public high-score leaderboard.</li>
                  <li>To calibrate and relay your physical phone swings to the virtual cricket bat in real-time.</li>
                  <li>To analyze general game performance, track down bugs, and improve the physics.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>7) Your Control & Rights</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li>You can use any fake name or pseudonym when entering the leaderboard.</li>
                  <li>If you ever want your leaderboard scores deleted, just let us know and we'll wipe them.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>8) Data Lifespan</h3>
                <p style={{ margin: 0 }}>Leaderboard scores remain active until we run routine database cleanups or when you request deletion.</p>
              </div>

              <div>
                <h3 style={{ color: 'var(--purple)', margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: '800' }}>9) Hit Us Up</h3>
                <p style={{ margin: 0 }}>Have any questions or need a score deleted? Drop us a line on our <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" className="underline font-bold" style={{ color: 'var(--ink)' }}>Discord Server</a>.</p>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

export default LandingPage;
