import React, { useState, useEffect, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { supabase } from '../lib/supabaseClient';
import * as THREE from 'three';

function MainMenu({ onStartGame, onBackToConnect, controllerConnected, playerName, setPlayerName, pairingUrl, roomCode, socket, playerRole, setPlayerRole, setRoomCode, onOpenFeedback, initialMode }) {
  const [selectedMode, setSelectedMode] = useState(initialMode || 'practice'); // 'practice', 'survival', 'duel'
  const [showQr, setShowQr] = useState(false);
  const [hoveredHome, setHoveredHome] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  
  // Leaderboard States
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState([]);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);
  const [leaderboardLoadError, setLeaderboardLoadError] = useState('');
  const [userRank, setUserRank] = useState(null);

  const fetchLeaderboard = async () => {
    if (!supabase) {
      setLeaderboardLoadError('Leaderboard database is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
      return;
    }
    setIsLoadingLeaderboard(true);
    setLeaderboardLoadError('');
    setUserRank(null);
    try {
      const { data: topTen, error } = await supabase
        .rpc('get_player_rankings')
        .limit(10);
        
      if (error) throw error;
      setLeaderboardData(topTen || []);

      let localPlayerId = localStorage.getItem('cricket_leaderboard_player_id');
      if (!localPlayerId) {
        localPlayerId = 'pl_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
        localStorage.setItem('cricket_leaderboard_player_id', localPlayerId);
      }

      const { data: playerRankRow, error: localErr } = await supabase
        .rpc('get_player_rankings', { target_player_id: localPlayerId });

      if (localErr) throw localErr;

      if (playerRankRow && playerRankRow.length > 0) {
        const localData = playerRankRow[0];
        setUserRank({
          rank: parseInt(localData.rank),
          runs: localData.runs,
          balls_faced: localData.balls_faced,
          name: localData.player_name
        });
      } else {
        setUserRank({ unranked: true });
      }
    } catch (err) {
      console.error('Error fetching leaderboard:', err);
      setLeaderboardLoadError('Failed to load leaderboard scores.');
    } finally {
      setIsLoadingLeaderboard(false);
    }
  };

  // Submode options
  const [practiceType, setPracticeType] = useState('unlimited'); // 'unlimited', 'controls', 'config'

  const handleLaunch = () => {
    if (selectedMode === 'chase') return; // disabled
    
    let config = {
      mode: selectedMode,
      overs: 'unlimited',
      target: 0,
      submode: selectedMode === 'practice' ? practiceType : 'standard'
    };
    onStartGame(config);
  };

  const getCardStyle = (mode) => {
    const isSelected = selectedMode === mode;
    if (isSelected) {
      if (mode === 'practice') {
        return {
          backgroundColor: 'rgba(224, 242, 254, 0.85)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--sky)',
          borderWidth: '3px',
          borderRadius: '16px',
          overflow: 'visible'
        };
      } else if (mode === 'survival') {
        return {
          backgroundColor: 'rgba(254, 243, 199, 0.85)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--sun)',
          borderWidth: '3px',
          borderRadius: '16px',
          overflow: 'visible'
        };
      } else if (mode === 'duel') {
        return {
          backgroundColor: 'rgba(220, 252, 231, 0.85)', // Light green/emerald tint for duel mode
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--green)',
          borderWidth: '3px',
          borderRadius: '16px',
          overflow: 'visible'
        };
      }
    }
    return {
      borderColor: 'var(--ink)',
      boxShadow: '0 8px 0 var(--ink)',
      borderWidth: '3px',
      borderRadius: '16px',
      backgroundColor: 'rgba(255, 255, 255, 0.45)',
      backdropFilter: 'blur(5px)',
      WebkitBackdropFilter: 'blur(5px)',
      overflow: 'visible'
    };
  };

  const getThemeColor = (mode) => {
    if (selectedMode === mode) {
      if (mode === 'practice') return 'var(--sky)';
      if (mode === 'survival') return 'var(--sun)';
      if (mode === 'duel') return 'var(--green)';
    }
    return 'var(--ink)';
  };

  const getActiveModeColor = () => {
    if (selectedMode === 'practice') return 'var(--sky)';
    if (selectedMode === 'survival') return 'var(--sun)';
    if (selectedMode === 'duel') return 'var(--green)';
    return 'var(--ink)';
  };

  const canvasRef = useRef(null);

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
    const slogans = ['★ GO SIX! ★', '★ BOUNDARY! ★', '★ POWERPLAY ★', '★ CRICKET SIM ★', '★ MULTIPLAYER ★', '★ SURVIVAL ★'];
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

  return (
    <div className="menu-container" style={{ position: 'relative', overflow: 'hidden', background: 'transparent' }}>
      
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
        <span style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.2 }}>|</span>
        <button 
          onClick={onBackToConnect} 
          className="nav-link nl-cricket" 
          style={{ 
            background: hoveredHome ? 'var(--coral)' : 'transparent', 
            border: 'none', 
            cursor: 'pointer', 
            fontFamily: 'inherit',
            transition: 'background-color 0.15s, color 0.15s'
          }}
          onMouseEnter={() => setHoveredHome(true)}
          onMouseLeave={() => setHoveredHome(false)}
        >
          Home
        </button>
        <a href="#feedback" onClick={(e) => { e.preventDefault(); onOpenFeedback('feature', 'menu_header'); }} className="nav-link nl-cricket">Feedback</a>
        <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" className="nav-link nl-cricket">Discord</a>
        <span style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.2 }}>|</span>
        <span className="text-xs font-black uppercase flex items-center gap-1" style={{ color: controllerConnected ? 'var(--green)' : 'var(--coral)', marginLeft: '4px', marginRight: '8px' }}>
          {controllerConnected ? 'Pairing Connected' : 'Pairing Offline'}
        </span>
      </nav>

      {/* MAIN CONTENT WRAPPER */}
      <main className="menu-content-wrapper" style={{ marginTop: '100px', alignItems: 'stretch', flex: 'none', position: 'relative', zIndex: 5 }}>
        
        {/* LEFT COLUMN: Profile Sidebar */}
        <div className="menu-sidebar" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="profile-card" style={{ border: '3px solid var(--ink)', boxShadow: '0 8px 0 var(--ink)', borderRadius: '16px', backgroundColor: 'rgba(245, 243, 236, 0.85)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxSizing: 'border-box', padding: '1.15rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
            <div className="profile-avatar" style={{ border: '3px solid var(--ink)', boxShadow: '0 4px 0 var(--ink)', backgroundColor: 'var(--sky)', margin: 0 }}>
              {playerName ? playerName.charAt(0).toUpperCase() : 'G'}
            </div>
            <div style={{ width: '100%' }}>
              <label className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">EDIT NAME</label>
              <input
                type="text"
                value={playerName}
                placeholder="GUEST"
                onChange={(e) => setPlayerName(e.target.value.toUpperCase())}
                className="profile-name-input"
                style={{ border: '3px solid var(--ink)', borderRadius: '12px', boxShadow: '0 4px 0 var(--ink)', margin: 0 }}
                maxLength={15}
              />
            </div>

            <hr className="profile-divider" style={{ borderColor: 'var(--ink)', opacity: 0.2, width: '100%', margin: 0 }} />

            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block">YOUR HIGHSCORE</span>
              <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', border: '3px solid var(--ink)', borderRadius: '12px', padding: '0.75rem', boxSizing: 'border-box', backgroundColor: 'rgba(245, 243, 236, 0.55)', boxShadow: '0 4px 0 var(--ink)' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{ fontFamily: "'Nunito', sans-serif", fontWeight: '800', fontSize: '0.75rem', color: 'var(--ink)', textTransform: 'uppercase' }}>RUNS</span>
                  <span style={{ fontFamily: "'Nunito', sans-serif", fontWeight: '900', fontSize: '1.25rem', color: 'var(--coral)' }}>{localStorage.getItem('cricket_best_survival_runs') || '0'}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', borderLeft: '2px solid rgba(45,36,64,0.1)' }}>
                  <span style={{ fontFamily: "'Nunito', sans-serif", fontWeight: '800', fontSize: '0.75rem', color: 'var(--ink)', textTransform: 'uppercase' }}>BALLS</span>
                  <span style={{ fontFamily: "'Nunito', sans-serif", fontWeight: '900', fontSize: '1.25rem', color: 'var(--sun)' }}>{localStorage.getItem('cricket_best_survival_balls') || '0'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* PAIRING CONTROLLER WIDGET */}
          <button
            onClick={() => setShowQr(true)}
            style={{
              width: '100%',
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '16px',
              border: '3px solid var(--ink)',
              fontFamily: "'Baloo 2', sans-serif",
              fontWeight: '800',
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              backgroundColor: 'var(--sun)',
              color: 'var(--ink)',
              padding: '10px 20px',
              boxShadow: '0 5px 0 var(--ink)',
              transition: 'transform 0.1s, box-shadow 0.1s',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 7px 0 var(--ink)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
            }}
          >
            Pair Phone Controller
          </button>

        </div>

        {/* RIGHT COLUMN: Mode Selector */}
        <div className="menu-main-area">
          <div style={{ border: '3px solid var(--ink)', boxShadow: '0 8px 0 var(--ink)', borderRadius: '16px', backgroundColor: 'rgba(245, 243, 236, 0.85)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>

            {/* Header row: SELECT MODE left, buttons right */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div className="menu-slanted-title-block" style={{ border: '3px solid var(--ink)', boxShadow: '0 6px 0 var(--ink)', backgroundColor: 'var(--ink)', borderRadius: '12px', margin: 0 }}>
                <h1 style={{ color: '#ffffff' }}>SELECT MODE</h1>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                <button
                  onClick={() => {
                    setShowLeaderboard(true);
                    fetchLeaderboard();
                  }}
                  style={{
                    borderRadius: '999px',
                    border: '2.5px solid var(--ink)',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    backgroundColor: 'var(--purple)',
                    color: '#ffffff',
                    padding: '8px 20px',
                    boxShadow: '0 4px 0 var(--ink)',
                    transition: 'transform 0.1s, box-shadow 0.1s',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                  }}
                >
                  Global Leaderboard
                </button>
                <button
                  onClick={() => {
                    onStartGame({ mode: 'calibration' });
                  }}
                  style={{
                    borderRadius: '999px',
                    border: '2.5px solid var(--ink)',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    backgroundColor: 'var(--coral)',
                    color: '#ffffff',
                    padding: '8px 20px',
                    boxShadow: '0 4px 0 var(--ink)',
                    transition: 'transform 0.1s, box-shadow 0.1s',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    position: 'relative'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                  }}
                >
                  <span style={{
                    position: 'absolute',
                    top: '-18px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    fontSize: '0.62rem',
                    fontWeight: '900',
                    fontFamily: "'Space Grotesk', sans-serif",
                    color: 'var(--coral)',
                    textTransform: 'uppercase',
                    whiteSpace: 'nowrap',
                    letterSpacing: '0.05em',
                    pointerEvents: 'none'
                  }}>
                    do this first
                  </span>
                  Calibration Guide
                </button>
                <button
                  onClick={() => {
                    onStartGame({ mode: 'tutorial' });
                  }}
                  style={{
                    borderRadius: '999px',
                    border: '2.5px solid var(--ink)',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    backgroundColor: '#ffffff',
                    color: 'var(--ink)',
                    padding: '8px 20px',
                    boxShadow: '0 4px 0 var(--ink)',
                    transition: 'transform 0.1s, box-shadow 0.1s',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    position: 'relative'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                  }}
                >
                  <span style={{
                    position: 'absolute',
                    top: '-18px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    fontSize: '0.62rem',
                    fontWeight: '900',
                    fontFamily: "'Space Grotesk', sans-serif",
                    color: 'var(--purple)',
                    textTransform: 'uppercase',
                    whiteSpace: 'nowrap',
                    letterSpacing: '0.05em',
                    pointerEvents: 'none'
                  }}>
                    then this
                  </span>
                  Tutorial
                </button>
              </div>
            </div>

            {/* Row of the 4 side-by-side modes */}
            <div className="menu-modes-grid">
              
              {/* MODE 1: PRACTICE NETS */}
              <div 
                onClick={() => setSelectedMode('practice')}
                className="menu-mode-card"
                style={getCardStyle('practice')}
                role="button"
                tabIndex={0}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: getThemeColor('practice') }}>PRACTICE NETS</span>
                </div>
                <p className="menu-mode-desc">
                  Just get a feel for the timing and practice your shots.
                </p>
                <span className="menu-mode-indicator" style={{ color: getThemeColor('practice') }}>
                  {selectedMode === 'practice' ? 'ACTIVE' : 'PRACTICE'}
                </span>
              </div>

              {/* MODE 2: SURVIVAL */}
              <div 
                onClick={() => setSelectedMode('survival')}
                className="menu-mode-card"
                style={getCardStyle('survival')}
                role="button"
                tabIndex={0}
              >
                <span style={{
                  position: 'absolute',
                  top: '-18px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  fontSize: '0.62rem',
                  fontWeight: '900',
                  fontFamily: "'Space Grotesk', sans-serif",
                  color: '#ca8a04',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  letterSpacing: '0.05em',
                  pointerEvents: 'none'
                }}>
                  and then play this
                </span>
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: getThemeColor('survival') }}>SURVIVAL</span>
                </div>
                <p className="menu-mode-desc">
                  You only get one wicket. See how many balls you can survive before getting bowled out.
                </p>
                <span className="menu-mode-indicator" style={{ color: getThemeColor('survival') }}>
                  {selectedMode === 'survival' ? 'ACTIVE' : '1-WICKET TEST'}
                </span>
              </div>

              {/* MODE 3: CHALLENGES */}
              <div 
                className="menu-mode-card"
                style={{
                  borderColor: '#cbd5e1',
                  boxShadow: '0 8px 0 #cbd5e1',
                  borderWidth: '3px',
                  borderRadius: '16px',
                  backgroundColor: '#f8fafc',
                  opacity: 0.65,
                  cursor: 'not-allowed'
                }}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: '#64748b' }}>CHALLENGES</span>
                </div>
                <p className="menu-mode-desc" style={{ color: '#64748b' }}>
                  Complete unique levels with predetermined wickets, runs, or survival targets.
                </p>
                <span className="menu-mode-indicator" style={{ color: '#94a3b8', fontWeight: '900' }}>
                  COMING SOON
                </span>
              </div>

              {/* MODE 4: BATTING DUEL */}
              <div 
                onClick={() => setSelectedMode('duel')}
                className="menu-mode-card"
                style={getCardStyle('duel')}
                role="button"
                tabIndex={0}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: getThemeColor('duel') }}>BATTING DUEL</span>
                </div>
                <p className="menu-mode-desc">
                  Real-time split screen multiplayer. Both players face the exact same balls. Highest score wins!
                </p>
                <span className="menu-mode-indicator" style={{ color: getThemeColor('duel') }}>
                  {selectedMode === 'duel' ? 'ACTIVE' : '1V1 MULTIPLAYER'}
                </span>
              </div>

            </div>

            {/* START GAME or LOBBY INTERFACE */}
            {selectedMode === 'duel' ? (
              <div
                style={{
                  border: '3px solid var(--ink)',
                  boxShadow: '0 8px 0 var(--ink)',
                  borderRadius: '16px',
                  backgroundColor: 'rgba(255, 255, 255, 0.75)',
                  padding: '1.25rem',
                  marginTop: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem',
                  fontFamily: "'Space Grotesk', sans-serif"
                }}
              >
                <div style={{ fontWeight: '800', fontSize: '1.1rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink)' }}>
                  Multiplayer Duel Setup
                </div>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {/* Create Lobby Button */}
                  <button
                    onClick={() => {
                      if (socket && socket.connected) {
                        socket.emit('duel-init', { roomCode, matchLength: 6 });
                        onStartGame({ mode: 'duel', role: 'host', overs: '1' });
                      } else {
                        alert('Server not connected. Please try again in a few seconds.');
                      }
                    }}
                    style={{
                      width: '100%',
                      backgroundColor: '#ffffff',
                      color: 'var(--ink)',
                      boxShadow: '0 4px 0 var(--ink)',
                      border: '3px solid var(--ink)',
                      borderRadius: '999px',
                      fontFamily: "'Baloo 2', sans-serif",
                      fontWeight: '800',
                      fontSize: '1rem',
                      padding: '10px 20px',
                      cursor: 'pointer',
                      transition: 'transform 0.1s ease, box-shadow 0.1s ease, background-color 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 0 var(--ink)';
                      e.currentTarget.style.backgroundColor = '#4ecb71';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'none';
                      e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                      e.currentTarget.style.backgroundColor = '#ffffff';
                    }}
                  >
                    CREATE NEW LOBBY
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', margin: '0.25rem 0' }}>
                    <hr style={{ border: 'none', borderTop: '2.5px solid var(--ink)', flexGrow: 1 }} />
                    <span style={{ fontWeight: '900', fontSize: '0.75rem', color: 'var(--ink)' }}>OR</span>
                    <hr style={{ border: 'none', borderTop: '2.5px solid var(--ink)', flexGrow: 1 }} />
                  </div>

                  {/* Join Lobby Form */}
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="ENTER ROOM CODE"
                      style={{
                        flexGrow: 1,
                        border: '3px solid var(--ink)',
                        borderRadius: '999px',
                        padding: '10px 16px',
                        fontSize: '0.9rem',
                        fontWeight: '800',
                        fontFamily: "'Space Grotesk', sans-serif",
                        textAlign: 'center',
                        backgroundColor: '#ffffff',
                        color: 'var(--ink)',
                        outline: 'none',
                        letterSpacing: '0.1em'
                      }}
                    />
                    <button
                      onClick={() => {
                        if (!joinCode || joinCode.length < 4) {
                          alert('Please enter a valid 4-digit room code.');
                          return;
                        }
                        if (socket && socket.connected) {
                           setRoomCode(joinCode.toUpperCase());
                           console.log(
                             "[ROOM TRACE]",
                             {
                               action: "emit-join-room-desktop",
                               roomCode: joinCode.toUpperCase(),
                               localSlot: 2,
                               isHost: false
                             }
                           );
                           socket.emit('join-room-desktop', { roomCode: joinCode.toUpperCase(), playerName });
                        } else {
                          alert('Server not connected. Please try again in a few seconds.');
                        }
                      }}
                      style={{
                        backgroundColor: '#ffffff',
                        color: 'var(--ink)',
                        boxShadow: '0 4px 0 var(--ink)',
                        border: '3px solid var(--ink)',
                        borderRadius: '999px',
                        fontFamily: "'Baloo 2', sans-serif",
                        fontWeight: '800',
                        fontSize: '1rem',
                        padding: '10px 24px',
                        cursor: 'pointer',
                        transition: 'transform 0.1s ease, box-shadow 0.1s ease, background-color 0.15s ease, color 0.15s ease'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-2px)';
                        e.currentTarget.style.boxShadow = '0 6px 0 var(--ink)';
                        e.currentTarget.style.backgroundColor = '#ff4d5a';
                        e.currentTarget.style.color = '#ffffff';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'none';
                        e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                        e.currentTarget.style.backgroundColor = '#ffffff';
                        e.currentTarget.style.color = 'var(--ink)';
                      }}
                    >
                      JOIN
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                onClick={handleLaunch}
                className="menu-btn-start"
                style={{
                  width: '100%',
                  marginTop: '0.75rem',
                  backgroundColor: getActiveModeColor(),
                  color: 'var(--ink)',
                  boxShadow: '0 5px 0 var(--ink)',
                  border: '3px solid var(--ink)',
                  borderRadius: '999px',
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '800',
                  fontSize: '1.1rem',
                  padding: '14px 24px',
                  cursor: 'pointer',
                  transition: 'transform 0.1s ease, box-shadow 0.1s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 7px 0 var(--ink)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                }}
              >
                START GAME
              </button>
            )}

          </div>
        </div>

      </main>

      {/* PAIRING CONTROLLER POPUP MODAL */}
      {showQr && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(45, 36, 64, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}
          onClick={() => setShowQr(false)}
        >
          <div
            style={{
              backgroundColor: 'rgba(245, 243, 236, 0.92)',
              backdropFilter: 'blur(15px)',
              WebkitBackdropFilter: 'blur(15px)',
              border: '4px solid var(--ink)',
              borderRadius: '24px',
              padding: '2.5rem 2rem 2rem 2rem',
              boxShadow: '0 12px 0 var(--ink)',
              position: 'relative',
              maxWidth: '360px',
              width: '90%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.5rem',
              boxSizing: 'border-box',
              color: 'var(--ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button X */}
            <button
              onClick={() => setShowQr(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                border: 'none',
                background: 'none',
                fontSize: '1.5rem',
                fontWeight: '900',
                cursor: 'pointer',
                color: 'var(--ink)',
                fontFamily: "'Space Grotesk', sans-serif"
              }}
            >
              X
            </button>

            <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: "'Baloo 2', sans-serif" }}>
              Pair Controller
            </h2>

            <div className="swing-qr-glow-frame flex items-center justify-center p-3" style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', backgroundColor: '#ffffff' }}>
              <QRCodeCanvas
                value={pairingUrl || 'https://swing.gg'}
                size={160}
                bgColor="#ffffff"
                fgColor="#000000"
              />
            </div>

            {roomCode && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem', width: '100%' }}>
                <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wider">Pairing Code</span>
                <div 
                  style={{ 
                    fontFamily: "'Space Grotesk', sans-serif", 
                    fontSize: '1.75rem', 
                    fontWeight: '900', 
                    letterSpacing: '0.15em', 
                    color: 'var(--coral)',
                    backgroundColor: 'var(--cream)',
                    border: '2.5px solid var(--ink)',
                    borderRadius: '12px',
                    padding: '6px 16px',
                    boxShadow: '0 4px 0 var(--ink)',
                    textAlign: 'center',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  {roomCode}
                </div>
              </div>
            )}

            <span className="text-xs font-bold leading-relaxed text-center" style={{ color: '#475569' }}>
              Scan this QR code with your phone browser to pair it as a motion controller bat handle.
            </span>

            <button
              onClick={() => setShowQr(false)}
              style={{
                backgroundColor: 'var(--sun)',
                color: 'var(--ink)',
                border: '2.5px solid var(--ink)',
                borderRadius: '999px',
                padding: '8px 20px',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '800',
                fontSize: '0.85rem',
                textTransform: 'uppercase',
                boxShadow: '0 4px 0 var(--ink)',
                cursor: 'pointer',
                width: '120px',
                transition: 'transform 0.1s, box-shadow 0.1s'
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* GLOBAL LEADERBOARD POPUP MODAL */}
      {showLeaderboard && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(45, 36, 64, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}
          onClick={() => setShowLeaderboard(false)}
        >
          <div
            style={{
              backgroundColor: 'rgba(245, 243, 236, 0.92)',
              backdropFilter: 'blur(15px)',
              WebkitBackdropFilter: 'blur(15px)',
              border: '4px solid var(--ink)',
              borderRadius: '24px',
              padding: '2.5rem 2rem 2rem 2rem',
              boxShadow: '0 12px 0 var(--ink)',
              position: 'relative',
              maxWidth: '420px',
              width: '90%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.25rem',
              boxSizing: 'border-box',
              color: 'var(--ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button X */}
            <button
              onClick={() => setShowLeaderboard(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                border: 'none',
                background: 'none',
                fontSize: '1.5rem',
                fontWeight: '900',
                cursor: 'pointer',
                color: 'var(--ink)',
                fontFamily: "'Space Grotesk', sans-serif"
              }}
            >
              X
            </button>

            <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: "'Baloo 2', sans-serif" }}>
              Global Rankings
            </h2>

            <div style={{ width: '100%', minHeight: '200px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {isLoadingLeaderboard ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', color: 'var(--ink)' }}>
                  Loading rankings...
                </div>
              ) : leaderboardLoadError ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', color: 'var(--coral)', fontSize: '0.85rem', fontWeight: 'bold', textAlign: 'center' }}>
                  <span>{leaderboardLoadError}</span>
                  <button onClick={fetchLeaderboard} style={{ padding: '6px 12px', border: '2.5px solid var(--ink)', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer', backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
                    Retry
                  </button>
                </div>
              ) : leaderboardData.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.85rem', color: '#64748b', fontWeight: 'bold' }}>
                  No scores submitted yet. Be the first!
                </div>
              ) : (
                <>
                  <div style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 0 var(--ink)', width: '100%' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', fontFamily: "'Space Grotesk', sans-serif" }}>
                      <thead>
                        <tr style={{ backgroundColor: 'var(--ink)', color: '#ffffff', textAlign: 'left', fontWeight: '900', borderBottom: '2.5px solid var(--ink)' }}>
                          <th style={{ padding: '8px 12px', width: '40px' }}>#</th>
                          <th style={{ padding: '8px 12px' }}>PLAYER</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>RUNS</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>BALLS</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>S/R</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leaderboardData.map((row, index) => {
                          const localPlayerId = localStorage.getItem('cricket_leaderboard_player_id');
                          const isLocalPlayer = localPlayerId && row.player_id === localPlayerId;
                          return (
                            <tr key={row.player_id} style={{ borderBottom: 'none', backgroundColor: isLocalPlayer ? 'rgba(224, 242, 254, 0.8)' : (index === 0 ? 'rgba(255, 251, 235, 0.8)' : (index % 2 === 1 ? 'rgba(45, 36, 64, 0.04)' : 'rgba(255, 255, 255, 0.45)')), fontWeight: 'bold', color: 'var(--ink)' }}>
                              <td style={{ padding: '8px 12px', color: 'var(--ink)' }}>
                                {row.rank}
                              </td>
                              <td style={{ padding: '8px 12px', textTransform: 'uppercase', color: 'var(--ink)' }}>
                                {row.player_name} {isLocalPlayer && <span style={{ color: 'var(--sky)', fontSize: '0.75rem', fontWeight: '900', marginLeft: '4px' }}>(YOU)</span>}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--coral)' }}>
                                {row.runs}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', color: '#64748b' }}>
                                {row.balls_faced}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--purple)' }}>
                                {row.balls_faced > 0 ? ((row.runs / row.balls_faced) * 100).toFixed(1) : '0.0'}
                              </td>
                            </tr>
                          );
                        })}
                        {/* If user is ranked and not in the top 10, render separator and their row inside the table */}
                        {userRank && !userRank.unranked && userRank.rank > 10 && (
                          <>
                            <tr style={{ borderBottom: 'none' }}>
                              <td colSpan="5" style={{ padding: '4px 12px', textAlign: 'center', color: '#64748b', fontWeight: 'bold' }}>
                                •••
                              </td>
                            </tr>
                            <tr style={{ backgroundColor: 'rgba(224, 242, 254, 0.8)', fontWeight: 'bold', color: 'var(--ink)' }}>
                              <td style={{ padding: '8px 12px', color: 'var(--ink)' }}>
                                {userRank.rank}
                              </td>
                              <td style={{ padding: '8px 12px', textTransform: 'uppercase', color: 'var(--ink)' }}>
                                {userRank.name} <span style={{ color: 'var(--sky)', fontSize: '0.75rem', fontWeight: '900', marginLeft: '4px' }}>(YOU)</span>
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--coral)' }}>
                                {userRank.runs}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', color: '#64748b' }}>
                                {userRank.balls_faced}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--purple)' }}>
                                {userRank.balls_faced > 0 ? ((userRank.runs / userRank.balls_faced) * 100).toFixed(1) : '0.0'}
                              </td>
                            </tr>
                          </>
                        )}
                        
                        {/* If user is unranked, show unranked status row */}
                        {userRank && userRank.unranked && (
                          <>
                            <tr style={{ borderBottom: 'none' }}>
                              <td colSpan="5" style={{ padding: '4px 12px', textAlign: 'center', color: '#64748b', fontWeight: 'bold' }}>
                                •••
                              </td>
                            </tr>
                            <tr style={{ backgroundColor: 'rgba(241, 245, 249, 0.5)', fontWeight: 'bold', color: '#64748b' }}>
                              <td colSpan="5" style={{ padding: '8px 12px', textAlign: 'center' }}>
                                YOUR RANK: NOT RANKED
                              </td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => setShowLeaderboard(false)}
              style={{
                backgroundColor: 'var(--sun)',
                color: 'var(--ink)',
                border: '2.5px solid var(--ink)',
                borderRadius: '999px',
                padding: '8px 20px',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '800',
                fontSize: '0.85rem',
                textTransform: 'uppercase',
                boxShadow: '0 4px 0 var(--ink)',
                cursor: 'pointer',
                width: '120px',
                transition: 'transform 0.1s, box-shadow 0.1s',
                marginTop: '0.5rem'
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default MainMenu;
