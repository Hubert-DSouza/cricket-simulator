import React, { useState, useEffect, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import * as THREE from 'three';
import { supabase } from '../lib/supabaseClient';
import MonthlyLeaderboard from './MonthlyLeaderboard';
import { trackEvent } from '../utils/analytics';
import { isCrazyGames } from '../config';

const VideoPreview = ({ src, objectFit = 'cover' }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    return () => {
      if (videoRef.current) {
        const video = videoRef.current;
        video.pause();
        video.src = "";
        try {
          video.load();
        } catch (e) {
          console.warn("Error unloading video:", e);
        }
      }
    };
  }, []);

  return (
    <video
      ref={videoRef}
      src={src}
      autoPlay
      muted
      loop
      playsInline
      style={{ width: '100%', height: '100%', objectFit, display: 'block' }}
    />
  );
};

function LandingPage({ onPlayNow, roomCode, pairingUrl, controllerConnected, isMobileDirect, onOpenFeedback, isDarkMode, setIsDarkMode, onRegenerateRoom, playerName, setPlayerName }) {
  const [copied, setCopied] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const [topThree, setTopThree] = useState([]);
  const [isLoadingTopThree, setIsLoadingTopThree] = useState(true);
  const [globalInningsPlayed, setGlobalInningsPlayed] = useState(0);
  const [globalGamesFinished, setGlobalGamesFinished] = useState(0);
  const [showPairModal, setShowPairModal] = useState(false);
  const [showDuelModal, setShowDuelModal] = useState(false);
  const [showChaseModal, setShowChaseModal] = useState(false);
  const [duelModalStep, setDuelModalStep] = useState('menu'); // 'menu' or 'join'
  const [joinRoomCode, setJoinRoomCode] = useState('');
  const [activeControlMode, setActiveControlMode] = useState(controllerConnected ? 'phone' : 'mouse'); // 'mouse' default if no phone connected
  const [activeModeIndex, setActiveModeIndex] = useState(1); // Default to Survival Mode (index 1)
  const [isTransitioning, setIsTransitioning] = useState(false);

  useEffect(() => {
    if (isCrazyGames()) {
      setActiveControlMode('mouse');
    } else if (controllerConnected) {
      setActiveControlMode('phone');
    } else {
      setActiveControlMode('mouse');
    }
  }, [controllerConnected]);

  useEffect(() => {
    setIsTransitioning(true);
    const timer = setTimeout(() => {
      setIsTransitioning(false);
    }, 400);
    return () => clearTimeout(timer);
  }, [activeModeIndex]);

  const canvasRef = useRef(null);
  const userRowRef = useRef(null);

  // Leaderboard States
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState([]);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);
  const [leaderboardLoadError, setLeaderboardLoadError] = useState('');
  const [userRank, setUserRank] = useState(null);
  const [timeLeft, setTimeLeft] = useState('');

  useEffect(() => {
    // Enable document-level scrolling on mount to let Safari toolbar collapse
    const origBodyOverflow = document.body.style.overflow;
    const origBodyHeight = document.body.style.height;
    const origRootOverflow = document.getElementById('root')?.style.overflow;
    const origRootHeight = document.getElementById('root')?.style.height;

    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.overflow = 'visible';
      rootEl.style.height = 'auto';
    }

    return () => {
      // Restore on unmount
      document.body.style.overflow = origBodyOverflow;
      document.body.style.height = origBodyHeight;
      if (rootEl) {
        rootEl.style.overflow = origRootOverflow;
        rootEl.style.height = origRootHeight;
      }
    };
  }, []);

  // ── Minimal CrazyGames auto-fit (zoom experiment) ────────────────────────
  // Applies CSS zoom to <html> when the homepage overflows the viewport.
  // zoom behaves like the browser's Ctrl- shortcut: fixed-position children
  // follow naturally and no new stacking context is created.
  // Scale never exceeds 1.0. Restores on unmount. Easy to revert.
  useEffect(() => {
    const htmlEl = document.documentElement;
    const origZoom = htmlEl.style.zoom;

    const applyZoom = () => {
      // Reset to 1 so we measure true content dimensions
      htmlEl.style.zoom = '1';

      // rAF ensures the browser has flushed layout at zoom 1
      requestAnimationFrame(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sw = Math.max(document.body.scrollWidth, document.documentElement.scrollWidth);
        const sh = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);

        if (sw <= vw && sh <= vh) {
          // Already fits – leave zoom at 1 (no visual change)
          return;
        }

        // Minimum zoom that makes both axes fit, clamped to ≤1
        const zoom = Math.min(vw / sw, vh / sh, 1);
        htmlEl.style.zoom = String(zoom);
      });
    };

    // Initial measurement after panels have painted
    const initTimer = setTimeout(applyZoom, 150);

    // Recompute on resize (debounced)
    let resizeTimer = null;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(applyZoom, 100);
    };
    window.addEventListener('resize', onResize);

    return () => {
      clearTimeout(initTimer);
      clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      htmlEl.style.zoom = origZoom; // restore on unmount
    };
  }, []);

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const nextMidnight = new Date(now);
      nextMidnight.setUTCHours(24, 0, 0, 0); // Next UTC midnight
      const diff = nextMidnight - now;
      
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      
      const pad = (num) => String(num).padStart(2, '0');
      setTimeLeft(`${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  // Auto-open join modal if ?duel=XXXX is in the URL (invite link)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const duelParam = urlParams.get('duel');
    if (duelParam && duelParam.length === 4) {
      setJoinRoomCode(duelParam.toUpperCase());
      setDuelModalStep('join');
      setShowDuelModal(true);
    }
  }, []);

  const fetchLeaderboard = async () => {
    if (!supabase) {
      setLeaderboardLoadError('Leaderboard database is not configured.');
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

  // Auto-scroll to the user's own highlighted row after data loads
  useEffect(() => {
    if (userRowRef.current) {
      setTimeout(() => {
        userRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    }
  }, [userRank]);


  const theme = {
    cardBg: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
    cardColor: isDarkMode ? '#ffffff' : '#0f172a',
    subBg: isDarkMode ? 'rgba(30, 41, 59, 0.6)' : '#EAE6DC',
    subBgMuted: isDarkMode ? 'rgba(30, 41, 59, 0.4)' : '#EAE6DC',
    textPrimary: isDarkMode ? '#ffffff' : '#0f172a',
    textSecondary: isDarkMode ? '#e2e8f0' : '#334155',
    textMuted: isDarkMode ? '#94a3b8' : '#64748b',
    textF8: isDarkMode ? '#f8fafc' : '#1e293b',
    headerBg: isDarkMode
      ? 'linear-gradient(to bottom, rgba(15, 23, 42, 0.95) 0%, rgba(15, 23, 42, 0.55) 60%, rgba(0, 0, 0, 0) 100%)'
      : 'linear-gradient(to bottom, rgba(245, 243, 236, 0.95) 0%, rgba(245, 243, 236, 0.55) 60%, rgba(245, 243, 236, 0) 100%)',
    lockedBg: isDarkMode ? '#1e293b' : '#DFDBD0',
    navBtnBg: isDarkMode ? 'rgba(30, 41, 59, 0.8)' : '#EAE6DC',
    statusConnectedBg: 'var(--green)',
    statusConnectedText: isDarkMode ? '#ffffff' : '#000000',
    statusLookingBg: isDarkMode ? '#991b1b' : '#fee2e2',
    statusLookingText: isDarkMode ? '#ffffff' : '#991b1b',
    modalOverlay: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)',
    modalBg: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
    modalSubBg: isDarkMode ? 'rgba(30, 41, 59, 0.6)' : '#EAE6DC',
    textShadow: isDarkMode ? '0 2px 4px rgba(0, 0, 0, 0.5)' : 'none',
    cardShadow: isDarkMode 
      ? '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)' 
      : '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 8px 10px -6px rgba(15, 23, 42, 0.12)'
  };

  const [localBestRuns, setLocalBestRuns] = useState('0');
  const [localBestBalls, setLocalBestBalls] = useState('0');
  const [localPlayerName, setLocalPlayerName] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showPairTooltip, setShowPairTooltip] = useState(false);
  const [playerProfile, setPlayerProfile] = useState(null);

  useEffect(() => {
    const fetchPlayerProfile = async () => {
      if (!supabase) return;
      let playerId = localStorage.getItem('cricket_leaderboard_player_id');
      if (!playerId) return;
      try {
        const { data, error } = await supabase
          .from('player_profiles')
          .select('*')
          .eq('player_id', playerId)
          .maybeSingle();
        if (!error && data) {
          setPlayerProfile(data);
        }
      } catch (e) {
        console.error("Error fetching player profile:", e);
      }
    };
    fetchPlayerProfile();
  }, [localPlayerName]);

  const handleCopyLink = () => {
    const urlToCopy = pairingUrl || 'https://swingsports.online/cricket.html';
    if (navigator.clipboard) {
      navigator.clipboard.writeText(urlToCopy);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleNameChange = (e) => {
    if (isCrazyGames()) return; // Lock username when playing on CrazyGames
    const val = e.target.value.toUpperCase();
    setLocalPlayerName(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('cricket_leaderboard_player_name', val);
    }
  };

  useEffect(() => {
    if (playerName) {
      setLocalPlayerName(playerName.toUpperCase());
    }
  }, [playerName]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setLocalBestRuns(localStorage.getItem('cricket_best_survival_runs') || '0');
      setLocalBestBalls(localStorage.getItem('cricket_best_survival_balls') || '0');

      const storedName = localStorage.getItem('cricket_leaderboard_player_name');
      if (storedName) {
        setLocalPlayerName(storedName.toUpperCase());
      } else {
        setLocalPlayerName('GUEST');
      }

      if (isCrazyGames()) {
        let attempts = 0;
        const cgPollInterval = setInterval(() => {
          attempts++;
          if (window.CrazyGames?.SDK?.user?.getUser) {
            clearInterval(cgPollInterval);
            try {
              window.CrazyGames.SDK.user.getUser()
                .then(user => {
                  if (user && user.username) {
                    const cgName = user.username.toUpperCase();
                    setLocalPlayerName(cgName);
                    localStorage.setItem('cricket_leaderboard_player_name', cgName);
                  }
                })
                .catch(() => {});
            } catch (e) {}
          } else if (attempts >= 20) {
            clearInterval(cgPollInterval);
          }
        }, 500);
      }
    }
  }, []);

  useEffect(() => {
    // Fetch leaderboard and global statistics
    const fetchStatsAndLeaderboard = async () => {
      if (!supabase) {
        setIsLoadingTopThree(false);
        return;
      }
      let dailyTop3 = null;
      try {
        let querySucceeded = false;
        try {
          const { data: dbData, error: dbErr } = await supabase
            .rpc('get_daily_player_rankings')
            .limit(3);
          
        if (!dbErr) {
          dailyTop3 = dbData || [];
          querySucceeded = true;
        } else {
          console.error("Database daily RPC error:", dbErr);
        }
      } catch (e) {
        console.error("Failed to fetch daily rankings RPC:", e);
      }

        // Fallback ONLY if the query itself failed (e.g. function doesn't exist yet)
        if (!querySucceeded) {
          try {
            const { data, error } = await supabase
              .rpc('get_player_rankings')
              .limit(3);
            if (!error && data) {
              dailyTop3 = data;
            }
          } catch (e) {
            console.error("Fallback all-time query failed:", e);
          }
        }

        if (dailyTop3 !== null) {
          setTopThree(dailyTop3);
        }
        setIsLoadingTopThree(false);

        const { count, error: countErr } = await supabase
          .rpc('get_player_rankings', {}, { count: 'exact', head: true });
        if (!countErr && count !== null) {
          setGlobalGamesFinished(count);
          setGlobalInningsPlayed(count);
        }

        // Fetch local player's rank on load
        let localPlayerId = localStorage.getItem('cricket_leaderboard_player_id');
        if (localPlayerId) {
          const { data: playerRankRow, error: localErr } = await supabase
            .rpc('get_player_rankings', { target_player_id: localPlayerId });
          if (!localErr && playerRankRow && playerRankRow.length > 0) {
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
        } else {
          setUserRank({ unranked: true });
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

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      document.exitFullscreen();
    }
  };

  const baseModesList = [
    {
      id: 'chase',
      badge: '01',
      title: 'CHASE',
      description: 'Chase down the target as fast as possible. Wickets cost -5 runs!',
      config: { mode: 'chase' },
      isComingSoon: false,
      svg: (
        <div style={{ width: '100%', height: '100%', position: 'relative', borderRadius: '0px', overflow: 'hidden', border: 'none', boxSizing: 'border-box' }}>
          <img 
            src="/practice_nets.png" 
            alt="Chase Mode Gameplay Demo" 
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} 
          />
        </div>
      )
    },
    {
      id: 'survival',
      badge: '02',
      title: 'SURVIVAL',
      description: "1 wicket. How many runs can you score?",
      config: { mode: 'survival', overs: 'unlimited', target: 0, submode: 'standard' },
      isComingSoon: false,
      svg: (
        <div style={{ width: '100%', height: '100%', position: 'relative', borderRadius: '0px', overflow: 'hidden', border: 'none', boxSizing: 'border-box' }}>
          <VideoPreview src="/cricket_demo.mp4" />
        </div>
      )
    },
    isCrazyGames() ? {
      id: 'tutorial',
      badge: '03',
      title: 'TUTORIAL',
      description: 'Learn the basics: positioning the bat, timing, and scoring runs.',
      config: { mode: 'tutorial' },
      isComingSoon: false,
      svg: (
        <div style={{ width: '100%', height: '100%', position: 'relative', borderRadius: '0px', overflow: 'hidden', border: 'none', boxSizing: 'border-box' }}>
          <img 
            src="/duel_preview.png" 
            alt="Tutorial Gameplay Demo" 
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} 
          />
        </div>
      )
    } : {
      id: 'duel',
      badge: '03',
      title: 'DUEL',
      description: 'Face off against friends online in real-time split screen.',
      config: { mode: 'duel' },
      isComingSoon: false,
      svg: (
        <div style={{ width: '100%', height: '100%', position: 'relative', borderRadius: '0px', overflow: 'hidden', border: 'none', boxSizing: 'border-box' }}>
          <img 
            src="/duel_preview.png" 
            alt="Duel Multiplayer Gameplay Demo" 
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} 
          />
        </div>
      )
    }
  ];

  const modesList = baseModesList;

  const handlePrev = () => {
    setActiveModeIndex((prev) => (prev === 0 ? modesList.length - 1 : prev - 1));
  };
  const handleNext = () => {
    setActiveModeIndex((prev) => (prev === modesList.length - 1 ? 0 : prev + 1));
  };

  return (
    <div className="pairing-container" style={{ position: 'relative', overflowX: 'hidden', background: 'transparent', minHeight: '100dvh', width: '100vw', display: 'flex', flexDirection: 'column' }}>
      
      {/* CSS Animation Keyframes and global styles */}
      <style>{`
        @keyframes pulse {
          0% { opacity: 0.4; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.1); }
          100% { opacity: 0.4; transform: scale(1); }
        }
        
        .main-layout-container {
          display: flex;
          justify-content: center;
          align-items: center;
          width: 100%;
          padding: 10px 4% 30px 4%;
          box-sizing: border-box;
          gap: 32px;
          flex: 1;
          z-index: 10;
          position: relative;
          max-width: 1400px;
          margin: 0 auto;
        }

        .side-panel-card {
          width: 320px;
          height: 390px;
          max-height: calc(100vh - 120px);
          background-color: ${theme.cardBg};
          backdrop-filter: blur(12px);
          color: ${theme.cardColor};
          border: none;
          padding: 16px;
          box-shadow: ${theme.cardShadow};
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-sizing: border-box;
          z-index: 10;
          position: relative;
          overflow-y: auto;
        }

        .side-panel-card.left {
          border-radius: 0px;
          overflow-y: hidden;
        }

        .side-panel-card.right {
          border-radius: 0px;
          overflow-y: hidden;
        }

        .middle-column-container {
          flex: 1;
          max-width: 580px;
          display: flex;
          flex-direction: column;
          gap: 20px;
          align-items: center;
          box-sizing: border-box;
          z-index: 10;
          position: relative;
        }

        /* WIDE DESKTOP LAYOUT (Width >= 1200px) */
        @media (min-width: 1200px) {
          .side-panel-card {
            width: 310px !important;
            height: 390px;
            max-height: calc(100vh - 120px);
          }
          .side-panel-card.left {
            position: fixed !important;
            left: 0 !important;
            top: 50% !important;
            transform: translateY(-50%) !important;
            border: none;
            border-radius: 0px !important;
            max-height: calc(100vh - 80px) !important;
            overflow-y: auto !important;
            display: flex !important;
            z-index: 10 !important;
          }
          .side-panel-card.right {
            position: fixed !important;
            right: 0 !important;
            top: 50% !important;
            transform: translateY(-50%) !important;
            border: none;
            border-radius: 0px !important;
            max-height: calc(100vh - 80px) !important;
            overflow-y: auto !important;
            display: flex !important;
            z-index: 10 !important;
          }
          .middle-column-container {
            max-width: 580px !important;
            margin: 0 auto !important;
          }
        }

        /* COMPACT / WINDOWED LAYOUT (Width < 1200px OR Height <= 540px): No side panels, larger centered middle modal */
        @media (max-width: 1199px), (max-height: 540px) {
          .side-panel-card,
          .side-panel-card.left,
          .side-panel-card.right {
            display: none !important;
          }
          .main-layout-container {
            display: flex !important;
            flex-direction: column !important;
            justify-content: center !important;
            align-items: center !important;
            padding: 12px 16px !important;
            min-height: 0 !important;
            gap: 0 !important;
          }
          .middle-column-container {
            margin: auto !important;
            max-height: calc(100vh - 60px) !important;
            width: min(94vw, 640px) !important;
            max-width: 640px !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: center !important;
          }
        }

        @media (max-height: 780px) {
          .side-panel-card {
            height: 360px !important;
          }
        }

        @media (max-height: 620px) {
          .side-panel-card {
            height: 310px !important;
          }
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
      <div style={{ position: 'relative', zIndex: 5, width: '100%', flex: 1, display: 'flex', flexDirection: 'column' }}>

        {/* HEADER / NAVIGATION BAR */}
        {!isMobileDirect && (
        <header style={{ 
          width: '100%', 
          padding: '12px 16px', 
          boxSizing: 'border-box', 
          display: 'flex', 
          flexDirection: 'row', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          zIndex: 20,
          position: 'relative',
          backgroundColor: theme.cardBg,
          borderBottom: 'none',
          boxShadow: 'none'
        }}>
          {/* Logo Title: swing cricket */}
          <a href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
            <h1 style={{
              fontSize: '2.4rem',
              color: '#ffffff',
              margin: 0,
              fontWeight: '800',
              lineHeight: '1',
              textTransform: 'uppercase',
              textShadow: theme.textShadow,
              transform: 'skewX(-6deg)',
              letterSpacing: '0.02em',
              display: 'flex',
              alignItems: 'baseline',
              gap: '8px'
            }}>
              <span style={{ fontFamily: "'Baloo 2', cursive, sans-serif", fontWeight: '800', color: theme.textPrimary }}>swing</span>
              <span style={{ fontFamily: "'Bungee', sans-serif", fontWeight: '900', color: '#ff4d5a' }}>cricket</span>
            </h1>
          </a>

          {/* Navigation menu row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
            <a 
              href="#leaderboard" 
              onClick={(e) => {
                e.preventDefault();
                setShowLeaderboard(true);
              }}
              style={{
                color: theme.textPrimary,
                fontFamily: "'Space Grotesk', sans-serif",
                fontWeight: '955',
                fontSize: '1.25rem',
                textDecoration: 'none',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                borderBottom: '2.5px solid transparent',
                transition: 'border-color 0.2s',
                textShadow: theme.textShadow,
                cursor: 'pointer'
              }} onMouseEnter={(e) => e.currentTarget.style.borderColor = '#ff4d5a'} onMouseLeave={(e) => e.currentTarget.style.borderColor = 'transparent'}>
              Leaderboard
            </a>
            <a href="#feedback" onClick={(e) => { e.preventDefault(); onOpenFeedback('feature', 'landing_header'); }} style={{
              color: theme.textPrimary,
              fontFamily: "'Space Grotesk', sans-serif",
              fontWeight: '955',
              fontSize: '1.25rem',
              textDecoration: 'none',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              borderBottom: '2.5px solid transparent',
              transition: 'border-color 0.2s',
              cursor: 'pointer',
              textShadow: theme.textShadow
            }} onMouseEnter={(e) => e.currentTarget.style.borderColor = '#ff4d5a'} onMouseLeave={(e) => e.currentTarget.style.borderColor = 'transparent'}>
              Feedback
            </a>
            <a href="#faq" onClick={(e) => { e.preventDefault(); setShowFaq(true); }} style={{
              color: theme.textPrimary,
              fontFamily: "'Space Grotesk', sans-serif",
              fontWeight: '955',
              fontSize: '1.25rem',
              textDecoration: 'none',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              borderBottom: '2.5px solid transparent',
              transition: 'border-color 0.2s',
              cursor: 'pointer',
              textShadow: theme.textShadow
            }} onMouseEnter={(e) => e.currentTarget.style.borderColor = '#ff4d5a'} onMouseLeave={(e) => e.currentTarget.style.borderColor = 'transparent'}>
              FAQ
            </a>
            <button 
              onClick={() => setIsDarkMode(!isDarkMode)}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: 'none',
                textDecoration: 'none',
                color: theme.textPrimary,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                transition: 'transform 0.2s, color 0.2s',
                outline: 'none',
                boxShadow: 'none'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = '#ff4d5a'; e.currentTarget.style.transform = 'scale(1.15)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = theme.textPrimary; e.currentTarget.style.transform = 'scale(1)'; }}
              title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {isDarkMode ? (
                /* Moon Icon */
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              ) : (
                /* Sun Icon */
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" fill="currentColor" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              )}
          </button>
          </div>
        </header>
        )}

      {/* MAIN LAYOUT WRAPPER */}
      <div className="main-layout-container" style={isMobileDirect ? { padding: 0, flex: 1, display: 'flex', flexDirection: 'column' } : {}}>
        {isMobileDirect ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '0px 0px 16px 0px', width: '100%', boxSizing: 'border-box', zIndex: 10 }}>
            
            {/* SWING CRICKET */}
            <div style={{ 
              width: '100%', 
              backgroundColor: theme.cardBg,
              textAlign: 'center', 
              paddingTop: 'calc(12px + env(safe-area-inset-top))',
              paddingBottom: '8px',
              paddingLeft: 0,
              paddingRight: 0,
              lineHeight: 1,
              boxSizing: 'border-box'
            }}>
              <span style={{ fontFamily: "'Baloo 2', cursive, sans-serif", fontWeight: '955', textTransform: 'uppercase', fontSize: '3.2rem', color: '#ffffff' }}>SWING<br/></span>
              <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '2.4rem', color: '#ff4d5a' }}>CRICKET</span>
            </div>


            {/* YOUR PHONE IS THE BAT */}
            <div style={{ 
              textAlign: 'center', 
              marginTop: '48px', 
              marginBottom: '24px', 
              lineHeight: '1.1', 
              padding: '14px 16px',
              backgroundColor: theme.cardBg,
              backdropFilter: 'blur(10px)',
              borderRadius: '0px',
              boxShadow: theme.cardShadow,
              width: 'calc(100% - 20px)',
              maxWidth: '400px',
              boxSizing: 'border-box'
            }}>
              <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.6rem', color: '#ffffff' }}>
                YOUR PHONE IS THE{' '}
              </span>
              <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.6rem', color: '#ff4d5a' }}>
                BAT
              </span>
            </div>

            {/* Level Selector Box (Custom for Mobile) */}
            <div style={{
              width: 'calc(100% - 20px)',
              maxWidth: '400px',
              backgroundColor: theme.cardBg,
              border: 'none',
              borderRadius: '0px',
              boxShadow: theme.cardShadow,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative'
            }}>
              
              {/* Level selector Header */}
              <div style={{ 
                display: 'flex', 
                justifyContent: 'center', 
                alignItems: 'center', 
                padding: '4px 20px', 
                backgroundColor: 'transparent'
              }}>
                <h2 style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontWeight: '955',
                  fontSize: '1.2rem',
                  color: theme.textPrimary,
                  margin: 0,
                  textTransform: 'uppercase',
                  textAlign: 'center'
                }}>
                  {modesList[activeModeIndex].title}
                </h2>
              </div>

              {/* Main carousel viewport */}
              <div style={{ 
                position: 'relative', 
                width: '100%', 
                height: '240px', 
                backgroundColor: theme.subBgMuted,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {/* Level Preview */}
                <div style={{ width: '100%', height: '100%' }}>
                   {activeModeIndex === 2 ? (
                     <img src="/duel_preview.png" alt="Tutorial Gameplay Demo" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                   ) : (
                     <VideoPreview src="/cricket_demo.mp4" objectFit="contain" />
                   )}
                </div>

                {/* Left navigation arrow button */}
                <button 
                  onClick={() => setActiveModeIndex(prev => (prev - 1 + 3) % 3)}
                  style={{
                    position: 'absolute',
                    left: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    backgroundColor: 'rgba(0,0,0,0.6)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '0px',
                    width: '40px',
                    height: '40px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '955',
                    fontSize: '1.5rem',
                    cursor: 'pointer',
                    zIndex: 6,
                  }}
                >◀</button>

                {/* Right navigation arrow button */}
                <button 
                  onClick={() => setActiveModeIndex(prev => (prev + 1) % 3)}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    backgroundColor: 'rgba(0,0,0,0.6)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '0px',
                    width: '40px',
                    height: '40px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '955',
                    fontSize: '1.5rem',
                    cursor: 'pointer',
                    zIndex: 6,
                  }}
                >▶</button>
              </div>

              {/* Description Box */}
              <div style={{ 
                padding: '10px 16px', 
                backgroundColor: 'transparent',
                textAlign: 'center',
                fontSize: '1.0rem',
                fontWeight: '955',
                fontFamily: "'Space Grotesk', sans-serif",
                color: theme.textSecondary,
                lineHeight: '1.2'
              }}>
                {modesList[activeModeIndex].description}
              </div>

              {/* Active Gamemodes Highlighting selector Indicator row */}
              <div style={{ 
                display: 'flex', 
                backgroundColor: theme.subBg, 
                width: '100%',
                boxSizing: 'border-box',
                padding: '4px'
              }}>
                {modesList.map((mode, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveModeIndex(idx)}
                    style={{
                      flex: 1,
                      padding: '8px 4px',
                      border: 'none',
                      backgroundColor: activeModeIndex === idx ? '#ff4d5a' : 'transparent',
                      color: activeModeIndex === idx ? '#ffffff' : theme.textMuted,
                      fontFamily: "'Bungee', sans-serif",
                      fontWeight: '955',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    {mode.title}
                  </button>
                ))}
              </div>

              {/* Big Green Share Button */}
              <button 
                onClick={async () => {
                  const shareData = {
                    title: 'Swing Sports Cricket',
                    text: 'Play Swing Sports Cricket on your PC and use your phone as the bat!',
                    url: 'https://swingsports.online/cricket.html'
                  };
                  try {
                    if (navigator.share) {
                      await navigator.share(shareData);
                    } else {
                      await navigator.clipboard.writeText('https://swingsports.online/cricket.html');
                      alert('Link copied to clipboard! Open https://swingsports.online/cricket.html on your PC to play.');
                    }
                  } catch (err) {
                    console.error('Error sharing:', err);
                  }
                }}
                className="play-btn-3d w-full neo-btn-green"
                style={{
                  padding: '14px 12px',
                  fontSize: '1.3rem',
                  fontFamily: "'Bungee', sans-serif",
                  fontWeight: '955',
                  width: '100%',
                  boxSizing: 'border-box',
                  color: isDarkMode ? '#ffffff' : '#000000',
                  cursor: 'pointer',
                }}
              >
                OPEN ON PC TO PLAY
              </button>
            </div>
            
            {/* LEADERBOARD BUTTON */}
            <div style={{ width: 'calc(100% - 20px)', maxWidth: '400px', marginTop: '24px', marginBottom: '0px' }}>
              <button 
                onClick={() => setShowLeaderboard(true)}
                style={{
                  backgroundColor: '#ffc93c',
                  color: '#000000',
                  fontFamily: "'Bungee', sans-serif",
                  fontWeight: '955',
                  fontSize: '1.15rem',
                  padding: '12px',
                  border: 'none',
                  borderRadius: '0px',
                  textTransform: 'uppercase',
                  width: '100%',
                  cursor: 'pointer',
                  boxShadow: '0 6px 20px rgba(0,0,0,0.3)'
                }}
              >
                LEADERBOARD
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* LEFT COLUMN: Highscores Box */}
            <div className="side-panel-card left" id="leaderboard-section" style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: '10px', justifyContent: 'space-between' }}>
              {/* SECTION 1: SURVIVAL HIGHSCORES */}
              <div>
                <h3 style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontWeight: '955',
                  fontSize: '1.15rem',
                  color: theme.textPrimary,
                  margin: '0',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  textAlign: 'center'
                }}>
                  SURVIVAL HIGHSCORES
                </h3>

                <div style={{ 
                  textAlign: 'center', 
                  color: '#ffc93c', 
                  fontFamily: "'Space Grotesk', sans-serif", 
                  fontWeight: '955',
                  fontSize: '0.72rem', 
                  margin: '2px 0 6px 0', 
                  letterSpacing: '0.08em' 
                }}>
                  RESETS IN {timeLeft}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {isLoadingTopThree ? (
                    <div style={{ textAlign: 'center', padding: '16px 10px', color: theme.textMuted, fontSize: '0.85rem', fontWeight: '900' }}>
                      Connecting to global leaderboard...
                    </div>
                  ) : topThree && topThree.length > 0 ? (
                    <>
                      {topThree.map((player, index) => {
                        const localPlayerId = typeof window !== 'undefined' ? localStorage.getItem('cricket_leaderboard_player_id') : null;
                        const isLocalPlayer = localPlayerId && player.player_id === localPlayerId;
                        return (
                          <div key={index} style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '12px 12px',
                            border: 'none',
                            borderRadius: '0px',
                            backgroundColor: index === 0 ? '#ffc93c' : index === 1 ? '#e2e8f0' : '#ff9f43',
                            color: '#000000',
                            boxShadow: 'none',
                            boxSizing: 'border-box',
                            gap: '8px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden', flex: 1, minWidth: 0 }}>
                              <span style={{ fontWeight: '955', fontSize: '1.08rem', color: '#000000', fontFamily: "'Space Grotesk', sans-serif", flexShrink: 0 }}>
                                #{index + 1}
                              </span>
                              <span style={{ 
                                fontWeight: '955', 
                                fontSize: '0.95rem', 
                                color: '#000000', 
                                textTransform: 'uppercase', 
                                fontFamily: "'Space Grotesk', sans-serif",
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                flex: 1,
                                minWidth: 0
                              }} title={player.player_name}>
                                {player.player_name || 'Anonymous'} {isLocalPlayer && <span style={{ color: '#ff4d5a', fontSize: '0.75rem', fontWeight: '955', marginLeft: '2px' }}>(YOU)</span>}
                              </span>
                            </div>
                            <span style={{ fontWeight: '955', fontSize: '0.98rem', color: '#000000', fontFamily: "'Space Grotesk', sans-serif", flexShrink: 0 }}>
                              {player.runs} RUNS
                            </span>
                          </div>
                        );
                      })}
                    </>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '12px 10px', color: theme.textMuted, fontSize: '0.85rem', fontWeight: '900', fontFamily: "'Space Grotesk', sans-serif" }}>
                      NO DAILY SCORES YET
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION 2: YOUR HIGHSCORE SECTION */}
              {userRank && (
                <div>
                  <h3 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontWeight: '955',
                    fontSize: '1.15rem',
                    color: theme.textPrimary,
                    margin: '0 0 6px 0',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    textAlign: 'center'
                  }}>
                    YOUR HIGHSCORE
                  </h3>

                  <div style={{ width: '100%' }}>
                    {userRank.unranked ? (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 12px',
                        backgroundColor: theme.subBg,
                        color: theme.textPrimary,
                        borderRadius: '0px',
                        boxSizing: 'border-box',
                        fontWeight: '955',
                        fontSize: '0.95rem'
                      }}>
                        <span style={{ textTransform: 'uppercase', fontFamily: "'Space Grotesk', sans-serif" }}>
                          YOUR RANK:
                        </span>
                        <span style={{ color: theme.textMuted, fontFamily: "'Space Grotesk', sans-serif" }}>
                          UNRANKED
                        </span>
                      </div>
                    ) : (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 12px',
                        backgroundColor: isDarkMode ? '#1e3a8a' : '#e0f2fe',
                        color: isDarkMode ? '#ffffff' : '#000000',
                        borderRadius: '0px',
                        boxSizing: 'border-box',
                        fontWeight: '955',
                        fontSize: '0.95rem',
                        gap: '8px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden', flex: 1, minWidth: 0 }}>
                          <span style={{ 
                            fontWeight: '955', 
                            fontSize: '0.95rem', 
                            color: isDarkMode ? '#ffffff' : '#000000', 
                            textTransform: 'uppercase', 
                            fontFamily: "'Space Grotesk', sans-serif",
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            flex: 1,
                            minWidth: 0
                          }} title={userRank.name}>
                            {userRank.name || 'Anonymous'} <span style={{ color: '#ff4d5a', fontSize: '0.75rem', fontWeight: '955', marginLeft: '2px' }}>(YOU)</span>
                          </span>
                        </div>
                        <span style={{ fontWeight: '955', fontSize: '0.98rem', color: isDarkMode ? '#ffffff' : '#000000', fontFamily: "'Space Grotesk', sans-serif", flexShrink: 0 }}>
                          {userRank.runs} RUNS
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

            </div>
            {/* MIDDLE COLUMN: Level Selector Carousel */}
            <div className="middle-column-container">
              
              {/* Level Selector Box */}
              <div style={{
                width: '100%',
                backgroundColor: theme.cardBg,
                backdropFilter: 'blur(12px)',
                border: 'none',
                borderRadius: '0px',
                boxShadow: theme.cardShadow,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                position: 'relative',
                maxHeight: '94vh'
              }}>
                
                {/* Level selector Header Bar */}
                <div style={{ 
                  display: 'flex', 
                  justifyContent: 'center', 
                  alignItems: 'center', 
                  padding: 'var(--gamemode-header-pad, 14px 20px)',
                  backgroundColor: 'transparent',
                  borderBottom: `1px solid ${theme.textMuted}20`
                }}>
                  <h2 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontWeight: '955',
                    fontSize: 'var(--gamemode-header-size, 1.8rem)',
                    color: theme.textPrimary,
                    margin: 0,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    textAlign: 'center'
                  }}>
                    GAMEMODES
                  </h2>
                </div>

                {/* Gamemodes Grid Container (Full-bleed outer edges, slanted middle divider) */}
                <div style={{
                  display: 'flex',
                  gap: '0px',
                  padding: '0px',
                  height: 'var(--gamemode-grid-height, 350px)',
                  boxSizing: 'border-box',
                  width: '100%',
                  overflow: 'hidden',
                  position: 'relative'
                }}>
                  
                  {/* LEFT SIDE: SURVIVAL (BIG FEATURED TALL CARD) */}
                  <button
                    onClick={() => setActiveModeIndex(1)}
                    style={{
                      flex: 1.5,
                      height: '100%',
                      backgroundColor: 'transparent',
                      border: 'none',
                      borderRadius: '0px',
                      position: 'relative',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'flex-end',
                      padding: 'var(--gamemode-header-pad, 20px)',
                      cursor: 'pointer',
                      boxSizing: 'border-box',
                      zIndex: 2,
                      transition: 'all 0.2s cubic-bezier(0.25, 0.8, 0.25, 1)'
                    }}
                  >
                    <div style={{
                      position: 'absolute',
                      inset: 0,
                      backgroundImage: 'url(/swingsports_gameplay_screenshot.png)',
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                      opacity: activeModeIndex === 1 ? 0.95 : 0.4,
                      filter: activeModeIndex === 1 ? 'none' : 'grayscale(35%) contrast(90%)',
                      transition: 'opacity 0.2s, filter 0.2s',
                      pointerEvents: 'none'
                    }} />
                    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.1) 45%, transparent 100%)', pointerEvents: 'none' }} />
                    
                    {/* Selected Vignette Glow Overlay */}
                    {activeModeIndex === 1 && (
                      <div style={{
                        position: 'absolute',
                        inset: 0,
                        boxShadow: 'inset 0 0 35px rgba(255, 77, 90, 0.45), inset 0 0 12px rgba(255, 77, 90, 0.6)',
                        pointerEvents: 'none',
                        zIndex: 3
                      }} />
                    )}

                    <div style={{ position: 'relative', zIndex: 4, textAlign: 'left' }}>
                      <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 1.05)', color: activeModeIndex === 1 ? '#ff4d5a' : '#ffffff', lineHeight: 1, textShadow: '0 2px 8px rgba(0,0,0,0.9)' }}>SURVIVAL</div>
                      <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 0.48)', fontWeight: '900', color: '#ffffff', marginTop: '4px', lineHeight: '1.3', textShadow: '0 2px 6px rgba(0,0,0,0.95)' }}>
                        1 Wicket. How many runs can you score?
                      </div>
                    </div>
                  </button>

                  {/* RIGHT SIDE: STACKED (CHASE, TUTORIAL/DUEL) */}
                  <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', gap: '0px', position: 'relative', zIndex: 1, backgroundColor: '#000000' }}>
                    
                    {/* CHASE */}
                    <button
                      onClick={() => setActiveModeIndex(0)}
                      style={{
                        flex: 1,
                        width: '100%',
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        position: 'relative',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        padding: 'var(--gamemode-header-pad, 12px 20px)',
                        cursor: 'pointer',
                        boxSizing: 'border-box',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <div style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundImage: 'url(/practice_nets.png)',
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        opacity: activeModeIndex === 0 ? 0.95 : 0.4,
                        filter: activeModeIndex === 0 ? 'none' : 'grayscale(35%) contrast(90%)',
                        transition: 'opacity 0.2s, filter 0.2s',
                        pointerEvents: 'none'
                      }} />
                      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to right, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.15) 100%)', pointerEvents: 'none' }} />
                      
                      {/* Selected Vignette Glow Overlay */}
                      {activeModeIndex === 0 && (
                        <div style={{
                          position: 'absolute',
                          inset: 0,
                          boxShadow: 'inset 0 0 35px rgba(255, 77, 90, 0.45), inset 0 0 12px rgba(255, 77, 90, 0.65)',
                          pointerEvents: 'none',
                          zIndex: 3
                        }} />
                      )}

                      <div style={{ position: 'relative', zIndex: 4, textAlign: 'left' }}>
                        <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 0.7)', color: activeModeIndex === 0 ? '#ff4d5a' : '#ffffff', lineHeight: 1, textShadow: '0 2px 6px rgba(0,0,0,0.9)' }}>CHASE</div>
                        <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 0.4)', fontWeight: '900', color: '#ffffff', marginTop: '3px', textShadow: '0 1px 4px rgba(0,0,0,0.95)' }}>50 / 100 Runs Target</div>
                      </div>
                    </button>

                    {/* TUTORIAL / DUEL */}
                    <button
                      onClick={() => setActiveModeIndex(2)}
                      style={{
                        flex: 1,
                        width: '100%',
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        position: 'relative',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        padding: 'var(--gamemode-header-pad, 12px 20px)',
                        cursor: 'pointer',
                        boxSizing: 'border-box',
                        marginTop: '-1px',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <div style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundImage: 'url(/duel_preview.png)',
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        opacity: activeModeIndex === 2 ? 0.95 : 0.4,
                        filter: activeModeIndex === 2 ? 'none' : 'grayscale(35%) contrast(90%)',
                        transition: 'opacity 0.2s, filter 0.2s',
                        pointerEvents: 'none'
                      }} />
                      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to right, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.15) 100%)', pointerEvents: 'none' }} />
                      
                      {/* Selected Vignette Glow Overlay */}
                      {activeModeIndex === 2 && (
                        <div style={{
                          position: 'absolute',
                          inset: 0,
                          boxShadow: 'inset 0 0 35px rgba(255, 77, 90, 0.45), inset 0 0 12px rgba(255, 77, 90, 0.65)',
                          pointerEvents: 'none',
                          zIndex: 3
                        }} />
                      )}

                      <div style={{ position: 'relative', zIndex: 4, textAlign: 'left' }}>
                        <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 0.7)', color: activeModeIndex === 2 ? '#ff4d5a' : '#ffffff', lineHeight: 1, textShadow: '0 2px 6px rgba(0,0,0,0.9)' }}>
                          {isCrazyGames() ? 'TUTORIAL' : 'DUEL'}
                        </div>
                        <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'calc(var(--gamemode-header-size, 1.8rem) * 0.4)', fontWeight: '900', color: '#ffffff', marginTop: '3px', textShadow: '0 1px 4px rgba(0,0,0,0.95)' }}>
                          {isCrazyGames() ? 'Learn to Play' : '1v1 Online Multiplayer'}
                        </div>
                      </div>
                    </button>
                </div>
              </div>

              {/* Big Green Play Now Button */}
              <button 
                onClick={() => {
                  if (activeModeIndex === 0) {
                    // Chase Mode selected: show Target Selection Modal (50 / 100 runs)
                    setShowChaseModal(true);
                  } else if (activeModeIndex === 2) {
                    if (isCrazyGames()) {
                      if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                        document.body.requestPointerLock?.();
                      }
                      onPlayNow({
                        mode: 'tutorial',
                        overs: 'unlimited',
                        target: 0,
                        controlMode: activeControlMode
                      });
                    } else {
                      setShowDuelModal(true);
                      setDuelModalStep('menu');
                      setJoinRoomCode('');
                      trackEvent('duel_modal_opened', { trigger: 'mode_card_button' });
                    }
                  } else {
                    if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                      document.body.requestPointerLock?.();
                    }
                    onPlayNow({
                      mode: 'survival',
                      overs: 'unlimited',
                      target: 0,
                      controlMode: activeControlMode
                    });
                  }
                }}
                className="play-btn-3d w-full neo-btn-green"
                style={{
                  position: 'relative',
                  zIndex: 6,
                  padding: 'var(--gamemode-play-pad, 14px 20px)',
                  fontSize: 'var(--gamemode-play-size, 2.1rem)',
                  fontFamily: "'Bungee', sans-serif",
                  fontWeight: '955',
                  width: '100%',
                  boxSizing: 'border-box',
                  color: modesList[activeModeIndex].isComingSoon ? '#64748b' : (isDarkMode ? '#ffffff' : '#000000'),
                  cursor: modesList[activeModeIndex].isComingSoon ? 'not-allowed' : 'pointer',
                  opacity: modesList[activeModeIndex].isComingSoon ? 0.6 : 1,
                  borderRadius: '0px'
                }}
              >
                {modesList[activeModeIndex].isComingSoon ? 'COMING SOON' : 'PLAY'}
              </button>
            </div>
          </div>

          {/* RIGHT COLUMN: User Profile & Control Selector Box */}
          <div className="side-panel-card right">
            {/* USER PROFILE NAME INPUT */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              borderRadius: '0px',
              padding: '2px 10px',
              width: '100%',
              boxSizing: 'border-box',
              border: `2px solid ${isDarkMode ? 'rgba(255, 255, 255, 0.25)' : 'rgba(0, 0, 0, 0.8)'}`,
            }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: isDarkMode ? '#ffffff' : '#000000', opacity: 0.8, marginRight: '6px', flexShrink: 0 }}>
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <input 
                type="text" 
                value={localPlayerName} 
                placeholder="GUEST"
                onChange={handleNameChange}
                disabled={isCrazyGames()}
                readOnly={isCrazyGames()}
                maxLength={15}
                title={isCrazyGames() ? 'This username is linked to your CrazyGames account' : 'Edit Username'}
                style={{
                  flex: 1,
                  minWidth: '0',
                  width: '100%',
                  backgroundColor: 'transparent',
                  color: isDarkMode ? '#ffffff' : '#000000',
                  border: 'none',
                  padding: '8px 4px',
                  fontSize: '1.1rem',
                  fontWeight: '955',
                  fontFamily: "'Space Grotesk', sans-serif",
                  textTransform: 'uppercase',
                  outline: 'none',
                  boxShadow: 'none',
                  cursor: isCrazyGames() ? 'not-allowed' : 'text',
                  opacity: isCrazyGames() ? 0.95 : 1
                }}
              />
              {isCrazyGames() ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: isDarkMode ? '#ffffff' : '#000000', marginLeft: '4px', flexShrink: 0, opacity: 0.7 }}>
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: isDarkMode ? '#ffffff' : '#000000', marginLeft: '4px', flexShrink: 0, opacity: 0.9 }}>
                  <path d="M12 20h9"></path>
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                </svg>
              )}
            </div>

            {/* CONTROL MODE CONTAINER BOX (Nests Tab Selector at top) */}
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              flex: 1,
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '0px',
              padding: '0 0 10px 0',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: '100%',
              boxSizing: 'border-box',
              overflow: 'hidden'
            }}>
              {/* Mouse/Phone tab selector inside box header */}
              {!isCrazyGames() && (
                <div style={{
                  display: 'flex',
                  borderBottom: '1px solid rgba(255,255,255,0.18)',
                  borderRadius: '0px',
                  overflow: 'hidden',
                  flexShrink: 0,
                  width: '100%',
                  boxSizing: 'border-box'
                }}>
                  <button
                    onClick={() => setActiveControlMode('phone')}
                    style={{
                      flex: 1,
                      width: '50%',
                      boxSizing: 'border-box',
                      padding: '9px 6px',
                      backgroundColor: activeControlMode === 'phone' ? '#ff4d5a' : 'transparent',
                      color: activeControlMode === 'phone' ? '#ffffff' : 'rgba(255,255,255,0.6)',
                      fontWeight: '955',
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '0.95rem',
                      border: 'none',
                      borderRight: '1px solid rgba(255,255,255,0.18)',
                      borderRadius: '0px',
                      cursor: 'pointer',
                      outline: 'none',
                      transition: 'background-color 0.15s, color 0.15s',
                      letterSpacing: '0.05em',
                    }}
                  >
                    PHONE
                  </button>
                  <button
                    onClick={() => setActiveControlMode('mouse')}
                    style={{
                      flex: 1,
                      width: '50%',
                      boxSizing: 'border-box',
                      padding: '9px 6px',
                      backgroundColor: activeControlMode === 'mouse' ? '#ff4d5a' : 'transparent',
                      color: activeControlMode === 'mouse' ? '#ffffff' : 'rgba(255,255,255,0.6)',
                      fontWeight: '955',
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '0.95rem',
                      border: 'none',
                      borderRadius: '0px',
                      cursor: 'pointer',
                      outline: 'none',
                      transition: 'background-color 0.15s, color 0.15s',
                      letterSpacing: '0.05em',
                    }}
                  >
                    MOUSE
                  </button>
                </div>
              )}

              {/* Selector Contents */}
              {activeControlMode === 'phone' ? (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  flex: 1,
                  padding: '12px 10px',
                  justifyContent: 'space-between',
                  width: '100%',
                  boxSizing: 'border-box'
                }}>
                  <div style={{ fontSize: '0.85rem', color: theme.textSecondary, fontWeight: '900', textAlign: 'center', lineHeight: '1.2' }}>
                    Scan QR code to pair phone as bat.
                  </div>
                  
                  {/* Unified Big White Card containing QR Code, Room Code, and Regenerate Button */}
                  <div style={{
                    display: 'flex',
                    width: '100%',
                    gap: '10px',
                    alignItems: 'center',
                    backgroundColor: '#ffffff',
                    borderRadius: '10px',
                    padding: '10px 10px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    boxSizing: 'border-box',
                    flex: 1
                  }}>
                    {/* Left Side: QR Code */}
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexShrink: 0, height: '96px' }}>
                      <QRCodeCanvas 
                        value={pairingUrl || 'https://swing.gg'} 
                        size={94} 
                        bgColor="#ffffff" 
                        fgColor="#000000" 
                        level="M"
                      />
                    </div>

                    {/* Right Side: Room Code & Regenerate Button */}
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flex: 1,
                      height: '96px',
                      boxSizing: 'border-box',
                      minWidth: 0,
                      overflow: 'hidden'
                    }}>
                      {roomCode && (
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', width: '100%', minWidth: 0, overflow: 'hidden' }}>
                          <span style={{ 
                            color: '#ff4d5a', 
                            fontFamily: "'Bungee', sans-serif", 
                            fontSize: '2.0rem', 
                            letterSpacing: '0.04em', 
                            lineHeight: '0.85', 
                            marginTop: '3px',
                            whiteSpace: 'nowrap',
                            textAlign: 'center'
                          }}>
                            {roomCode}
                          </span>
                        </div>
                      )}
                      <button
                        onClick={() => {
                          if (onRegenerateRoom) onRegenerateRoom();
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          backgroundColor: 'rgba(15, 23, 42, 0.06)',
                          color: '#0f172a',
                          border: '1px solid rgba(15, 23, 42, 0.22)',
                          borderRadius: '6px',
                          padding: '8px 10px',
                          fontSize: '0.8rem',
                          fontFamily: "'Space Grotesk', sans-serif",
                          fontWeight: '900',
                          cursor: 'pointer',
                          outline: 'none',
                          width: '100%',
                          boxSizing: 'border-box',
                          marginBottom: '0px'
                        }}
                      >
                        <span style={{ fontSize: '0.95rem', lineHeight: '1', fontWeight: 'bold' }}>↻</span>
                        Regenerate
                      </button>
                    </div>
                  </div>

                  {/* Action Buttons Section */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', boxSizing: 'border-box' }}>
                    {/* Copy link button */}
                    <button 
                      onClick={handleCopyLink}
                      style={{
                        backgroundColor: copiedLink ? '#4ecb71' : '#ff4d5a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '0px',
                        padding: '9px 12px',
                        fontFamily: "'Space Grotesk', sans-serif",
                        fontWeight: '955',
                        fontSize: '0.85rem',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        letterSpacing: '0.05em',
                        width: '100%',
                        boxSizing: 'border-box',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        transition: 'background-color 0.15s'
                      }}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                      </svg>
                      {copiedLink ? 'LINK COPIED!' : 'COPY LINK'}
                    </button>

                    {/* Status Indicator */}
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '9px 12px',
                      borderRadius: '0px',
                      border: 'none',
                      backgroundColor: controllerConnected ? '#4ecb71' : '#ffc93c',
                      color: '#000000',
                      fontWeight: '955',
                      fontSize: '0.85rem',
                      textTransform: 'uppercase',
                      width: '100%',
                      boxSizing: 'border-box',
                      fontFamily: "'Space Grotesk', sans-serif"
                    }}>
                      <span className={controllerConnected ? "led-glow-green" : "led-glow-yellow"} />
                      <span>
                        {controllerConnected ? 'Phone Connected' : 'Waiting for phone'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  flex: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  width: '100%',
                  height: '100%',
                  boxSizing: 'border-box'
                }}>
                  {/* TITLE */}
                  <h3 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontWeight: '955',
                    fontSize: '1.2rem',
                    color: theme.textPrimary,
                    margin: '0 0 2px 0',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    textAlign: 'center'
                  }}>
                    CAREER STATS
                  </h3>

                  {/* 2x3 STATS GRID - MONOCHROME CARDS & WHITE TEXT */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', width: '100%' }}>
                    {/* BEST FIGURES */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BEST FIGURES</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.high_score ?? (parseInt(localStorage.getItem('cricket_best_survival_runs') || '0', 10))} OFF {localStorage.getItem('cricket_best_survival_balls') || '15'}
                      </div>
                    </div>

                    {/* TOTAL RUNS */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>TOTAL RUNS</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.total_runs ?? 0} RUNS
                      </div>
                    </div>

                    {/* MATCHES */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>MATCHES</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.total_matches ?? (parseInt(localStorage.getItem('cricket_games_finished') || '0', 10))} MATCHES
                      </div>
                    </div>

                    {/* BALLS FACED */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BALLS FACED</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.total_balls_faced ?? 0} BALLS
                      </div>
                    </div>

                    {/* BEST STRIKE RATE */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BEST S/R</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.highest_strike_rate ?? '0.00'} S/R
                      </div>
                    </div>

                    {/* OVERALL STRIKE RATE */}
                    <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>OVERALL S/R</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                        {playerProfile?.total_balls_faced > 0 ? ((playerProfile.total_runs / playerProfile.total_balls_faced) * 100).toFixed(2) : '0.00'} S/R
                      </div>
                    </div>
                  </div>

                  {/* BOUNDARIES & DOTS ROW */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    width: '100%',
                    backgroundColor: 'rgba(15, 23, 42, 0.7)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    padding: '8px 12px',
                    borderRadius: '0px',
                    fontSize: '0.82rem',
                    fontWeight: 955,
                    fontFamily: "'Space Grotesk', sans-serif",
                    color: '#ffffff',
                    boxSizing: 'border-box',
                    marginTop: '2px'
                  }}>
                    <span>4S: <strong style={{ color: '#34d399', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_fours ?? 0}</strong></span>
                    <span>6S: <strong style={{ color: '#ff4d5a', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_sixes ?? 0}</strong></span>
                    <span>DOTS: <strong style={{ color: '#fbbf24', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_dots ?? 0}</strong></span>
                  </div>
                </div>
              )}
            </div>
          </div>
            </>
          )}

        </div>
      </div>


        
      {/* FOOTER */}
      <footer style={{
        width: '100%',
        paddingTop: isMobileDirect ? '16px' : '10px',
        paddingBottom: isMobileDirect ? 'calc(16px + env(safe-area-inset-bottom))' : 'calc(10px + env(safe-area-inset-bottom))',
        paddingLeft: '16px',
        paddingRight: '16px',
        backgroundColor: theme.cardBg,
        borderTop: 'none',
        display: 'flex',
        flexDirection: isMobileDirect ? 'column' : 'row',
        justifyContent: isMobileDirect ? 'center' : 'space-between',
        alignItems: 'center',
        fontFamily: "'Space Grotesk', sans-serif",
        color: theme.textPrimary,
        position: 'relative',
        zIndex: 20,
        boxSizing: 'border-box',
        flexWrap: 'wrap',
        gap: isMobileDirect ? '12px' : '12px'
      }}>
        {/* Left: Discord & YouTube Links */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: isMobileDirect ? 'none' : 1, justifyContent: isMobileDirect ? 'center' : 'flex-start' }}>
          {/* Discord */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <svg width="16" height="16" viewBox="0 0 127.14 96.36" fill="currentColor" style={{ color: '#5865F2' }}>
              <path d="M107.7,8.07A105.15,105.15,0,0,0,77.26,0a77.19,77.19,0,0,0-3.3,6.83A96.67,96.67,0,0,0,53.22,6.83,77.19,77.19,0,0,0,49.88,0,105.15,105.15,0,0,0,19.44,8.07C3.66,31.58-1.86,54.65,1,77.53A105.73,105.73,0,0,0,32,96.36a77.7,77.7,0,0,0,6.63-10.85,68.43,68.43,0,0,1-10.4-5c.87-.64,1.71-1.32,2.51-2a75.46,75.46,0,0,0,72.71,0c.8.7,1.64,1.38,2.51,2a68.43,68.43,0,0,1-10.4,5,77.7,77.7,0,0,0,6.63,10.85,105.73,105.73,0,0,0,31.6-18.83C129.24,49.25,123.07,26.47,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53S36.18,40.36,42.45,40.36,53.83,46,53.83,53,48.72,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.24,60,73.24,53S78.41,40.36,84.69,40.36,96.07,46,96.07,53,91,65.69,84.69,65.69Z"/>
            </svg>
            <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" style={{ 
              color: '#5865F2', 
              textDecoration: 'none', 
              fontWeight: '955',
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              borderBottom: '2px solid #5865F2' 
            }}>
              discord
            </a>
          </div>

          {/* YouTube */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ color: '#ef4444' }}>
              <path d="M23.498 6.163c-.05-1.963-.586-3.417-1.425-4.526C20.84.383 19.38 0 17.5 0 12 0 6 0 6 0S.77 0 .502 6.163C0 8.083 0 12 0 12s0 3.917.502 5.837C1.002 19.797 1.6 20.89 3.028 21.026c2.482.238 6.234.238 8.973.238s6.491 0 8.973-.238c1.428-.136 2.026-1.23 2.506-2.82.478-1.92.478-5.837.478-5.837s0-3.917-.478-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
            </svg>
            <a href="https://youtube.com/shorts/utl7XBQZCWg?feature=share" target="_blank" rel="noreferrer" style={{ 
              color: '#ef4444', 
              textDecoration: 'none', 
              fontWeight: '955',
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              borderBottom: '2px solid #ef4444' 
            }}>
              youtube
            </a>
          </div>
        </div>

        {/* Center: by swing sports */}
        <div style={{
          fontFamily: "'Baloo 2', cursive, sans-serif",
          fontWeight: '955',
          fontSize: '1.0rem',
          color: theme.textPrimary,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          textAlign: 'center',
          flex: isMobileDirect ? 'none' : 1,
          marginTop: isMobileDirect ? '4px' : '0'
        }}>
          by swing sports
        </div>

        {/* Right: privacy, support, contact */}
        {!isMobileDirect && (
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
            <a 
              href="#privacy" 
              onClick={(e) => { e.preventDefault(); setShowPrivacy(true); }} 
              style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', cursor: 'pointer', borderBottom: '2px solid #ff4d5a' }}
            >
              privacy
            </a>
            <a 
              href="#feedback" 
              onClick={(e) => { e.preventDefault(); onOpenFeedback('bug', 'landing_footer'); }} 
              style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', cursor: 'pointer', borderBottom: '2px solid #ff4d5a' }}
            >
              support
            </a>
            <a href="mailto:swingsportsofficial@gmail.com" style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', borderBottom: '2px solid #ff4d5a' }}>
              contact
            </a>
          </div>
        )}
      </footer>

      {showPrivacy && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: theme.modalOverlay,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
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
            backgroundColor: theme.modalBg,
            border: 'none',
            borderRadius: '0px',
            padding: '32px',
            boxShadow: theme.cardShadow,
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
                backgroundColor: '#ff4d5a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '0px',
                padding: '8px 20px',
                fontFamily: "'Space Grotesk', sans-serif",
                fontWeight: '950',
                fontSize: '1rem',
                textTransform: 'uppercase',
                cursor: 'pointer',
                boxShadow: 'none',
                transition: 'transform 0.1s'
              }}
            >
              ← BACK
            </button>

            <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: '955', fontSize: '2.5rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: theme.textPrimary }}>
              PRIVACY POLICY
            </h1>

            <p style={{ fontSize: '1rem', color: theme.textMuted, fontWeight: '900', margin: 0 }}>
              Last updated: 15-06-2026
            </p>

            <div style={{
              backgroundColor: theme.modalSubBg,
              border: 'none',
              borderRadius: '0px',
              padding: '16px',
              fontSize: '1.05rem',
              fontWeight: '900',
              lineHeight: '1.5',
              color: theme.textPrimary
            }}>
              <strong>PostHog Analytics Notice:</strong> This website uses PostHog to analyze user interactions, capture gameplay telemetry (like room creation and game outcomes), and help us improve the game. By using this site, you agree to the collection and processing of aggregate data as described here and in the PostHog Privacy Policy.
            </div>

            <div style={{
              fontSize: '1.05rem',
              fontWeight: '900',
              lineHeight: '1.6',
              color: theme.textSecondary,
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}>
              <p>Welcome to <strong>Swing Sports Cricket Simulator</strong>. Here is a quick and simple breakdown of how we treat your privacy.</p>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>1) We Do Not Sell Your Info</h3>
                <p style={{ margin: 0 }}>First things first: we absolutely do <strong>not</strong> sell your data to anyone. Any data processing is done purely by our infrastructure partners, Supabase and PostHog, solely to keep the game running smoothly.</p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>2) What We Keep Tabs On</h3>
                <p style={{ margin: 0 }}>While you're playing cricket in your bedroom, the game processes:</p>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li><strong>Your Player Name:</strong> Completely optional! Enter whatever nickname or pseudonym you want for the leaderboard.</li>
                  <li><strong>Gameplay Statistics:</strong> Runs scored, wickets taken, balls faced, boundaries hit, and your selected game settings.</li>
                  <li><strong>Under-the-Hood Telemetry:</strong> Temporary signals to link your phone controller to your computer.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>3) Where Does Everything Go?</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li><strong>Real-time Motion Streams:</strong> Your phone's gyroscope angles and tap inputs are processed live in-memory and relayed directly between your phone and computer. This sensor stream is <strong>never</strong> saved to a database.</li>
                  <li><strong>The Leaderboard:</strong> When you submit a high score, your player name, runs, wickets, balls faced, and the timestamp are saved to our database.</li>
                  <li><strong>Game Analytics:</strong> Anonymous event logs are sent to PostHog to help us spot bugs and balance the physics.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>4) Cookies & Web Tech Stuff</h3>
                <p style={{ margin: 0 }}>We don't use tracking cookies of our own. Our analytics and database services might use standard local storage or cookies in your browser to remember pairing states and active sessions.</p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>5) How We Detect Devices</h3>
                <p style={{ margin: 0 }}>We check your browser's user agent locally on your device to figure out if you're loading the site on a phone (so we can show the bat controller screen) or a laptop (so we can show the main stadium game). We don't store this check on our servers.</p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>6) Why We Need This Data</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li>To host and display the public high-score leaderboard.</li>
                  <li>To calibrate and relay your physical phone swings to the virtual cricket bat in real-time.</li>
                  <li>To analyze general game performance, track down bugs, and improve the physics.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>7) Your Control & Rights</h3>
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  <li>You can use any fake name or pseudonym when entering the leaderboard.</li>
                  <li>If you ever want your leaderboard scores deleted, just let us know and we'll wipe them.</li>
                </ul>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>8) Data Lifespan</h3>
                <p style={{ margin: 0 }}>Leaderboard scores remain active until we run routine database cleanups or when you request deletion.</p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955' }}>9) Hit Us Up</h3>
                <p style={{ margin: 0 }}>Have any questions or need a score deleted? Drop us a line on our <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" className="underline font-bold" style={{ color: '#ff4d5a' }}>Discord Server</a>.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFaq && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: theme.modalOverlay,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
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
            backgroundColor: theme.modalBg,
            border: 'none',
            borderRadius: '0px',
            padding: '32px',
            boxShadow: theme.cardShadow,
            maxHeight: '90vh',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            position: 'relative'
          }}>
            <button 
              onClick={() => setShowFaq(false)}
              style={{
                alignSelf: 'flex-start',
                backgroundColor: '#ff4d5a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '0px',
                padding: '8px 20px',
                fontFamily: "'Space Grotesk', sans-serif",
                fontWeight: '955',
                fontSize: '1rem',
                textTransform: 'uppercase',
                cursor: 'pointer',
                boxShadow: 'none',
                transition: 'transform 0.1s'
              }}
            >
              ← BACK
            </button>

            <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: '955', fontSize: '2.5rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: theme.textPrimary }}>
              Frequently Asked Questions
            </h1>

            <div style={{
              fontSize: '1.05rem',
              fontWeight: '900',
              lineHeight: '1.6',
              color: theme.textSecondary,
              display: 'flex',
              flexDirection: 'column',
              gap: '20px'
            }}>
              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  My phone controller isn't pairing or connecting. What should I do?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  First, check that both your phone and computer are connected to the exact same Wi-Fi network. If they are on the same network and it still won't connect, try switching off cellular/mobile data on your phone. This forces your phone to route all traffic exclusively through Wi-Fi, bypassing mobile carrier firewalls that block the direct peer-to-peer connection.
                </p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  Do I need VR or a special controller?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  No. Just the phone in your hand and the computer screen in front of you.
                </p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  Do I need to install an app or make an account?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  No. You don't have to download anything or sign up. It runs completely inside your phone and laptop web browsers.
                </p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  How does it know I'm swinging?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  Your phone has built-in motion sensors (gyroscope and accelerometer). When you scan the QR code, the laptop reads those orientation angles in real-time.
                </p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  Do I need to allow sensor access on my phone?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  Yes. Your mobile browser will ask for permission to access your phone's motion and orientation sensors. This is completely safe and is strictly required to transmit your physical swings to the game screen in real-time.
                </p>
              </div>

              <div>
                <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                  What data is being collected?
                </h3>
                <p style={{ margin: 0, color: theme.textMuted }}>
                  We do not collect any personal information or account data. The game only processes your real-time motion data to handle the gameplay, alongside anonymous web analytics via Microsoft Clarity and PostHog to help us track performance and find bugs. For a full breakdown, please refer to our Privacy Policy.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CHASE TARGET SELECTION MODAL */}
      {showChaseModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: theme.modalOverlay,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            maxWidth: '480px',
            width: '100%',
            backgroundColor: theme.modalBg,
            border: '3px solid var(--ink)',
            borderRadius: '24px',
            padding: '32px',
            boxShadow: '0 12px 0 var(--ink)',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '20px',
            boxSizing: 'border-box'
          }}>
            <button 
              onClick={() => setShowChaseModal(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                backgroundColor: '#ef4444',
                color: '#ffffff',
                border: '2px solid var(--ink)',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: '900',
                fontSize: '1rem',
                cursor: 'pointer'
              }}
            >
              ✕
            </button>

            <h2 style={{
              fontFamily: "'Bungee', sans-serif",
              fontSize: '1.8rem',
              color: '#db2777',
              margin: '0',
              textAlign: 'center',
              textTransform: 'uppercase'
            }}>
              CHASE TARGET
            </h2>

            <p style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: '1rem',
              fontWeight: '700',
              color: theme.textSecondary,
              margin: 0,
              textAlign: 'center'
            }}>
              Select your target score to chase with infinite balls:
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', width: '100%', marginTop: '8px' }}>
              <button
                onClick={() => {
                  setShowChaseModal(false);
                  if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                    document.body.requestPointerLock?.();
                  }
                  onPlayNow({
                    mode: 'chase',
                    target: 50,
                    overs: 'unlimited',
                    controlMode: activeControlMode
                  });
                }}
                className="play-btn-3d neo-btn"
                style={{
                  padding: '24px 16px',
                  backgroundColor: 'var(--sun)',
                  color: 'var(--ink)',
                  border: '3px solid var(--ink)',
                  boxShadow: '0 6px 0 var(--ink)',
                  borderRadius: '16px',
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '1.5rem',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>50</span>
                <span style={{ fontSize: '0.8rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>RUNS CHASE</span>
              </button>

              <button
                onClick={() => {
                  setShowChaseModal(false);
                  if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                    document.body.requestPointerLock?.();
                  }
                  onPlayNow({
                    mode: 'chase',
                    target: 100,
                    overs: 'unlimited',
                    controlMode: activeControlMode
                  });
                }}
                className="play-btn-3d neo-btn"
                style={{
                  padding: '24px 16px',
                  backgroundColor: '#db2777',
                  color: '#ffffff',
                  border: '3px solid var(--ink)',
                  boxShadow: '0 6px 0 var(--ink)',
                  borderRadius: '16px',
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '1.5rem',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>100</span>
                <span style={{ fontSize: '0.8rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>RUNS CHASE</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUEL MULTIPLAYER MODAL */}
      {showDuelModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: theme.modalOverlay,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box'
        }}>
          <div className="pairing-card-left" style={{
            maxWidth: '600px',
            width: '100%',
            backgroundColor: theme.modalBg,
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '0px',
            padding: '32px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 10px 10px -5px rgba(0, 0, 0, 0.3)',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            boxSizing: 'border-box',
            maxHeight: '92vh',
            overflowY: 'auto'
          }}>
            {/* Close Button */}
            <button 
              onClick={() => setShowDuelModal(false)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                backgroundColor: '#ef4444',
                color: '#ffffff',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'monospace',
                fontWeight: 900,
                fontSize: '1.25rem',
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                zIndex: 10
              }}
            >
              ×
            </button>
 
            <h1 style={{ fontFamily: "'Bungee', sans-serif", fontSize: '2.2rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: theme.textPrimary, textAlign: 'center' }}>
              DUEL MODE
            </h1>
 
            {duelModalStep === 'menu' ? (
              /* CREATE / JOIN Split Panels */
              <div style={{ display: 'flex', flexDirection: 'row', width: '100%', minHeight: '260px', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '12px', overflow: 'hidden' }}>
                {/* Create Panel */}
                <button 
                  onClick={() => {
                    setShowDuelModal(false);
                    trackEvent('duel_create_clicked');
                    onPlayNow({ mode: 'duel', action: 'create' });
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#1e293b',
                    color: '#ffffff',
                    fontFamily: "'Bungee', sans-serif",
                    fontSize: '2.2rem',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s',
                    borderRight: '1px solid rgba(255, 255, 255, 0.1)',
                    padding: '24px',
                    boxSizing: 'border-box'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#4ecb71'}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#1e293b'}
                >
                  CREATE
                  <span style={{ fontSize: '0.8rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 'bold', marginTop: '10px', opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Start a new lobby</span>
                </button>
 
                {/* Join Panel */}
                <button 
                  onClick={() => {
                    setDuelModalStep('join');
                    trackEvent('duel_join_view_opened');
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#1e293b',
                    color: '#ffffff',
                    fontFamily: "'Bungee', sans-serif",
                    fontSize: '2.2rem',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s',
                    borderLeft: '1px solid rgba(255, 255, 255, 0.1)',
                    padding: '24px',
                    boxSizing: 'border-box'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#ff4d5a'}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#1e293b'}
                >
                  JOIN
                  <span style={{ fontSize: '0.8rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 'bold', marginTop: '10px', opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Enter friend's code</span>
                </button>
              </div>
            ) : (
              /* Join Code Entry Input */
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.5rem', padding: '20px 0' }}>
                <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900, color: theme.textPrimary, margin: 0, textTransform: 'uppercase', fontSize: '1.3rem', letterSpacing: '0.05em' }}>
                  Enter Lobby Room Code
                </h2>
                <input 
                  type="text" 
                  maxLength={4}
                  value={joinRoomCode}
                  onChange={(e) => setJoinRoomCode(e.target.value.toUpperCase())}
                  placeholder="ABCD"
                  style={{
                    fontSize: '2.5rem',
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: 900,
                    letterSpacing: '0.2em',
                    textAlign: 'center',
                    width: '240px',
                    padding: '12px',
                    border: '1.5px solid rgba(0, 0, 0, 0.15)',
                    borderRadius: '12px',
                    backgroundColor: '#ffffff',
                    color: 'var(--ink)',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.06)',
                    outline: 'none',
                    textTransform: 'uppercase'
                  }}
                  autoFocus
                />
                <div style={{ display: 'flex', gap: '1rem', width: '100%', maxWidth: '320px', marginTop: '1rem' }}>
                  <button 
                    onClick={() => setDuelModalStep('menu')}
                    style={{
                      flex: 1,
                      padding: '14px',
                      backgroundColor: '#ffffff',
                      color: 'var(--ink)',
                      border: '1px solid rgba(0, 0, 0, 0.15)',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
                      borderRadius: '8px',
                      fontFamily: "'Bungee', sans-serif",
                      fontWeight: 900,
                      cursor: 'pointer',
                      fontSize: '0.9rem',
                      letterSpacing: '0.05em',
                      transition: 'transform 0.1s'
                    }}
                  >
                    BACK
                  </button>
                  <button 
                    disabled={joinRoomCode.length < 4}
                    onClick={() => {
                      setShowDuelModal(false);
                      trackEvent('duel_join_submitted', { room_code: joinRoomCode });
                      onPlayNow({ mode: 'duel', action: 'join', roomCode: joinRoomCode });
                    }}
                    style={{
                      flex: 1,
                      padding: '14px',
                      backgroundColor: joinRoomCode.length < 4 ? '#cbd5e1' : 'var(--green)',
                      color: '#ffffff',
                      border: 'none',
                      boxShadow: joinRoomCode.length < 4 ? 'none' : '0 2px 4px rgba(0,0,0,0.1)',
                      borderRadius: '8px',
                      fontFamily: "'Bungee', sans-serif",
                      fontWeight: 900,
                      cursor: joinRoomCode.length < 4 ? 'not-allowed' : 'pointer',
                      fontSize: '0.9rem',
                      letterSpacing: '0.05em',
                      transition: 'transform 0.1s'
                    }}
                  >
                    JOIN
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* CHASE TARGET SELECTION MODAL */}
      {showChaseModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: theme.modalOverlay,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box'
        }}>
          <div className="pairing-card-left" style={{
            maxWidth: '560px',
            width: '100%',
            backgroundColor: theme.modalBg,
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '0px',
            padding: '32px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 10px 10px -5px rgba(0, 0, 0, 0.3)',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            boxSizing: 'border-box',
            maxHeight: '92vh',
            overflowY: 'auto'
          }}>
            {/* Close Button */}
            <button 
              onClick={() => setShowChaseModal(false)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                backgroundColor: '#ef4444',
                color: '#ffffff',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'monospace',
                fontWeight: 900,
                fontSize: '1.25rem',
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                zIndex: 10
              }}
            >
              ×
            </button>

            <h1 style={{ fontFamily: "'Bungee', sans-serif", fontSize: '2.2rem', margin: '0 0 4px 0', textTransform: 'uppercase', color: theme.textPrimary, textAlign: 'center' }}>
              CHASE MODE
            </h1>
            <p style={{ margin: '0 0 12px 0', color: theme.textSecondary, fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900', textAlign: 'center', fontSize: '1rem' }}>
              Chase the target as fast as possible. Wickets cost you 5 runs!
            </p>

            <div style={{ display: 'flex', flexDirection: 'row', gap: '16px', width: '100%', minHeight: '160px' }}>
              {/* 50 Runs Option */}
              <button 
                onClick={() => {
                  setShowChaseModal(false);
                  if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                    document.body.requestPointerLock?.();
                  }
                  onPlayNow({
                    mode: 'chase',
                    target: 50,
                    controlMode: activeControlMode
                  });
                }}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: '#1e293b',
                  color: '#ffffff',
                  fontFamily: "'Bungee', sans-serif",
                  border: 'none',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  transition: 'transform 0.15s, background-color 0.2s',
                  padding: '24px 16px',
                  boxSizing: 'border-box'
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#ff4d5a'; e.currentTarget.style.transform = 'scale(1.03)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#1e293b'; e.currentTarget.style.transform = 'scale(1)'; }}
              >
                <span style={{ fontSize: '3rem', lineHeight: 1 }}>50</span>
                <span style={{ fontSize: '1.2rem', marginTop: '6px', opacity: 0.9 }}>RUNS</span>
              </button>

              {/* 100 Runs Option */}
              <button 
                onClick={() => {
                  setShowChaseModal(false);
                  if (activeControlMode === 'mouse' && typeof document !== 'undefined') {
                    document.body.requestPointerLock?.();
                  }
                  onPlayNow({
                    mode: 'chase',
                    target: 100,
                    controlMode: activeControlMode
                  });
                }}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: '#1e293b',
                  color: '#ffffff',
                  fontFamily: "'Bungee', sans-serif",
                  border: 'none',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  transition: 'transform 0.15s, background-color 0.2s',
                  padding: '24px 16px',
                  boxSizing: 'border-box'
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#4ecb71'; e.currentTarget.style.transform = 'scale(1.03)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#1e293b'; e.currentTarget.style.transform = 'scale(1)'; }}
              >
                <span style={{ fontSize: '3rem', lineHeight: 1 }}>100</span>
                <span style={{ fontSize: '1.2rem', marginTop: '6px', opacity: 0.9 }}>RUNS</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showLeaderboard && (
        <MonthlyLeaderboard onClose={() => setShowLeaderboard(false)} isDarkMode={isDarkMode} />
      )}
    </div>
  );
}

export default LandingPage;
