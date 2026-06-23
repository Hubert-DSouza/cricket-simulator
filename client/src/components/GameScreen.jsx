import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { io } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { CricketGame } from '../game/CricketGame';
import * as THREE from 'three';
import { supabase } from '../lib/supabaseClient';
import { soundManager } from '../utils/soundEffects';
import { trackEvent } from '../utils/analytics';
import { log, setSocketForLogging, updateDebugState } from '../utils/logger';
import filter from 'leo-profanity';

// Seeded PRNG generator using a basic hashing function and LCG-like calculation
function seededRandom(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619);
  }
  h += 5122026;
  return function() {
    let t = h += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BOWLERS = {
  FAST: {
    nameType: "FAST BOWLER",
    names: ["M. SPARK", "P. CUMMONS", "J. BOOMRAH", "S. BRODER", "J. ARCHON", "M. WOODS", "K. RABADO", "M. SHAMIR"],
    deliveries: {
      STOCK: {
        speedMin: 125,
        speedMax: 140,
        lengths: ['good'],
        lines: ['outside-off'],
        movements: ['none', 'seam-off']
      },
      VARIATION: {
        speedMin: 130,
        speedMax: 150,
        lengths: ['full'],
        lines: ['off'],
        movements: ['inswing', 'outswing']
      },
      SURPRISE: {
        speedMin: 140,
        speedMax: 155,
        lengths: ['bouncer', 'yorker'],
        lines: ['middle'],
        movements: ['none']
      }
    }
  },
  MEDIUM_FAST: {
    nameType: "MEDIUM-FAST",
    names: ["H. PANDER", "C. WOAKS", "M. MARSHALL", "J. HOLDERN", "T. SOUTHIE", "B. STOKER", "S. CURRON", "K. JAMESTON"],
    deliveries: {
      STOCK: {
        speedMin: 100,
        speedMax: 115,
        lengths: ['good'],
        lines: ['off'],
        movements: ['seam-off']
      },
      VARIATION: {
        speedMin: 110,
        speedMax: 120,
        lengths: ['full'],
        lines: ['middle'],
        movements: ['inswing', 'outswing']
      },
      SURPRISE: {
        speedMin: 115,
        speedMax: 125,
        lengths: ['short'],
        lines: ['leg'],
        movements: ['none']
      }
    }
  },
  SPINNER: {
    nameType: "SPINNER",
    names: ["R. ASHWINN", "R. KHANN", "N. LYONS", "A. ZAMBER", "Y. CHAHAR", "M. ALIQ", "J. SUBRAMAN", "K. YADOV"],
    deliveries: {
      STOCK: {
        speedMin: 70,
        speedMax: 80,
        lengths: ['good'],
        lines: ['off'],
        movements: ['main']
      },
      VARIATION: {
        speedMin: 80,
        speedMax: 85,
        lengths: ['full'],
        lines: ['middle'],
        movements: ['main']
      },
      SURPRISE: {
        speedMin: 85,
        speedMax: 100,
        lengths: ['good'],
        lines: ['middle'],
        movements: ['none']
      }
    }
  }
};

const getBowlerForOver = (overIndex, seed) => {
  const rng = seededRandom(seed + "_over_" + overIndex);
  const classes = ['FAST', 'MEDIUM_FAST', 'SPINNER'];
  const bowlerClass = classes[Math.floor(rng() * classes.length)];
  const classData = BOWLERS[bowlerClass];
  
  const nameIndex = Math.floor(rng() * classData.names.length);
  const name = classData.names[nameIndex];
  
  const bowler = {
    name,
    type: classData.nameType,
    classKey: bowlerClass
  };

  if (bowlerClass === 'SPINNER') {
    bowler.mainSpinType = nameIndex % 2 === 0 ? 'off-spin' : 'leg-spin';
  }

  return bowler;
};

const getBallParams = (overIndex, ballIndex, seed, bowlerClass) => {
  // Determine template A, B, or C
  const templateRng = seededRandom(seed + "_over_" + overIndex + "_template");
  const templates = [
    ['STOCK', 'STOCK', 'STOCK', 'VARIATION', 'STOCK', 'SURPRISE'], // A
    ['STOCK', 'STOCK', 'VARIATION', 'STOCK', 'STOCK', 'SURPRISE'], // B
    ['STOCK', 'VARIATION', 'STOCK', 'STOCK', 'SURPRISE', 'STOCK']  // C
  ];
  const templateIndex = Math.floor(templateRng() * templates.length);
  const currentTemplate = templates[templateIndex];
  const deliveryType = currentTemplate[ballIndex % 6];

  // Now generate the ball parameters using the specific rng for this over + ball
  const rng = seededRandom(seed + "_over_" + overIndex + "_ball_" + ballIndex);
  const classData = BOWLERS[bowlerClass];
  const deliveryProfile = classData.deliveries[deliveryType];

  const speed = deliveryProfile.speedMin + rng() * (deliveryProfile.speedMax - deliveryProfile.speedMin);
  const length = deliveryProfile.lengths[Math.floor(rng() * deliveryProfile.lengths.length)];
  const line = deliveryProfile.lines[Math.floor(rng() * deliveryProfile.lines.length)];
  let movement = deliveryProfile.movements[Math.floor(rng() * deliveryProfile.movements.length)];

  if (movement === 'main' && bowlerClass === 'SPINNER') {
    const bowlerRng = seededRandom(seed + "_over_" + overIndex);
    const classes = ['FAST', 'MEDIUM_FAST', 'SPINNER'];
    const calculatedBowlerClass = classes[Math.floor(bowlerRng() * classes.length)];
    const calculatedClassData = BOWLERS[calculatedBowlerClass];
    const nameIndex = Math.floor(bowlerRng() * calculatedClassData.names.length);
    const mainSpinType = nameIndex % 2 === 0 ? 'off-spin' : 'leg-spin';
    movement = mainSpinType;
  }

  // Speed offset: +/- 2 km/h
  const speedOffset = -2 + rng() * 4;
  // Line offset: +/- 0.15
  const lineOffset = -0.15 + rng() * 0.3;
  // Length offset: +/- 0.15
  const lengthOffset = -0.15 + rng() * 0.3;

  return {
    speed,
    length,
    line,
    movement,
    speedOffset,
    lineOffset,
    lengthOffset,
    rngVal1: rng(),
    rngVal2: rng(),
    rngVal3: rng()
  };
};

function GameScreen({ socket, initialRoomCode, initialLocalIp, initialPairingUrl, initialControllerConnected, gameModeConfig, onBackToMenu, playerName, onOpenFeedback, isDarkMode }) {
  const [matchSeed, setMatchSeed] = useState(() => Math.random().toString(36).substr(2, 9).toUpperCase());
  const [roomCode, setRoomCode] = useState(initialRoomCode || '');
  const [localIp, setLocalIp] = useState(initialLocalIp || '');
  const [status, setStatus] = useState('playing'); // directly starts in playing mode
  const [controlMode, setControlMode] = useState(initialControllerConnected ? 'phone' : 'mouse'); // phone, mouse, keyboard
  const [controllerConnected, setControllerConnected] = useState(initialControllerConnected);
  
  const mode = gameModeConfig?.mode || 'practice';

  // Ambient crowd noise background control
  useEffect(() => {
    if (mode !== 'practice' && mode !== 'calibration') {
      soundManager.playCrowd();
    }
    return () => {
      soundManager.stopCrowd();
    };
  }, [mode]);

  const role = gameModeConfig?.role || 'host'; // 'host' or 'guest'
  const [calibratedSuccess, setCalibratedSuccess] = useState(false);
  const initialOversLimit = mode === 'chase' ? (gameModeConfig?.overs || '1') : 'unlimited';
  const [oversLimit, setOversLimit] = useState(initialOversLimit);
  
  // Game HUD state
  const [score, setScore] = useState(0);
  const [balls, setBalls] = useState(0);
  const [statusMsg, setStatusMsg] = useState('Pitch a ball to start!');
  const [hitSpeed, setHitSpeed] = useState('');
  const [runsLog, setRunsLog] = useState([]);

  // Leaderboard States
  const [leaderboardStatus, setLeaderboardStatus] = useState('idle'); // 'idle', 'submitting', 'submitted', 'error'
  const [leaderboardError, setLeaderboardError] = useState('');
  const [hasSubmittedScore, setHasSubmittedScore] = useState(false);
  const [wicketDetails, setWicketDetails] = useState(null); // { type: 'caught' | 'bowled', fielder: string }
  const [currentScoreRank, setCurrentScoreRank] = useState(null);
  const [isNewHighScore, setIsNewHighScore] = useState(false);

  // Share Score States
  const [shareSuccess, setShareSuccess] = useState(false);

  const getScoreIdentity = (s) => {
    if (s < 10) return 'CRASHED OUT';
    if (s < 30) return 'NICE TRY';
    if (s < 60) return 'SOLID INNINGS';
    if (s < 100) return 'WORLD CLASS';
    return 'LEGENDARY';
  };



  const handleShareScore = async () => {
    const fours = runsLog.filter(x => x === 4).length;
    const sixes = runsLog.filter(x => x === 6).length;
    const shareText = `I scored ${score} in Swing Sports\n${fours} fours | ${sixes} sixes \nCan you beat me?\n🏏 https://swingsports.online`;
    
    // Track clicked share button event with score data
    trackEvent('share_to_group_chat_clicked', {
      score,
      fours,
      sixes,
      mode
    });

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    
    if (isMobile && navigator.share) {
      try {
        await navigator.share({
          title: 'Cricket by Swing Sports',
          text: shareText,
          url: 'https://swingsports.online'
        });
      } catch (err) {
        console.log('Error sharing via Web Share API:', err);
        copyShareToClipboard(shareText);
      }
    } else {
      copyShareToClipboard(shareText);
    }
  };

  const copyShareToClipboard = (text) => {
    navigator.clipboard.writeText(text)
      .then(() => {
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 2500);
      })
      .catch((err) => {
        console.error('Failed to copy text: ', err);
      });
  };

  const handleDownloadPolaroid = () => {
    const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
    if (!localGame || !localGame.renderer) return;

    // Render one frame to ensure buffer is fresh
    localGame.renderer.render(localGame.scene, localGame.camera);
    const webglCanvas = localGame.renderer.domElement;

    const canvas = document.createElement('canvas');
    canvas.width = 748;
    canvas.height = 448; // reduced bottom margin by 30px
    const ctx = canvas.getContext('2d');

    // 1. Fill cardboard background
    ctx.fillStyle = '#f7f5f0';
    ctx.fillRect(0, 0, 748, 448);

    // 2. Title "CRASHED OUT" or similar
    ctx.fillStyle = '#b91c1c';
    ctx.font = "bold 24px 'Bungee', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText(getScoreIdentity(score), 164, 52);

    // 3. Score & Balls count
    ctx.fillStyle = '#2d2440';
    ctx.font = "bold 56px 'Space Grotesk', sans-serif";
    ctx.fillText(score, 140, 110);
    ctx.font = "bold 16px 'Space Grotesk', sans-serif";
    ctx.fillStyle = '#64748b';
    ctx.fillText('(' + balls + ')', 195, 92);

    // 4. Subtitle
    ctx.fillStyle = '#64748b';
    ctx.font = "900 10px 'Space Grotesk', sans-serif";
    ctx.fillText('CAN YOUR FRIENDS BEAT IT?', 164, 140);

    // 5. Cricket Scorebook stats
    ctx.strokeStyle = '#2d2440';
    ctx.lineWidth = 1.5;

    const cols = [
      { label: '4S', val: runsLog.filter(x => x === 4).length, color: '#2d2440' },
      { label: '6S', val: runsLog.filter(x => x === 6).length, color: '#2d2440' },
      { label: 'RUN RATE', val: balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00', color: '#2d2440' }
    ];
    if (mode !== 'survival') {
      cols.push({ label: 'WKTS', val: wickets, color: '#2d2440' });
    }

    const colWidth = 260 / cols.length;
    cols.forEach((col, i) => {
      const colCenter = 34 + i * colWidth + colWidth / 2;
      if (i < cols.length - 1) {
        ctx.beginPath();
        ctx.moveTo(34 + (i + 1) * colWidth, 160);
        ctx.lineTo(34 + (i + 1) * colWidth, 222);
        ctx.stroke();
      }
      ctx.font = "bold 20px 'Space Grotesk', sans-serif";
      ctx.fillStyle = col.color;
      ctx.fillText(col.val, colCenter, 192);
      ctx.font = "bold 9px 'Space Grotesk', sans-serif";
      ctx.fillStyle = '#2d2440';
      ctx.fillText(col.label, colCenter, 210);
    });

    // 6. Leaderboard Rank
    if (mode === 'survival' && currentScoreRank !== null) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(34, 240, 260, 42);
      ctx.strokeStyle = '#2d2440';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(34, 240, 260, 42);
      
      ctx.font = "900 12px 'Space Grotesk', sans-serif";
      ctx.fillStyle = '#2d2440';
      ctx.fillText('LEADERBOARD RANK:', 164, 258);
      ctx.fillStyle = '#7c5cf0';
      ctx.fillText('#' + currentScoreRank, 164, 274);
    }

    // 7. Load and Draw WebGL Image
    const img = new Image();
    img.onload = () => {
      ctx.save();
      // Translate to photo window center
      ctx.translate(524, 204);
      ctx.rotate(0.8 * Math.PI / 180);
      ctx.translate(-210, -190);

      // Crop and draw
      const cw = webglCanvas.width;
      const ch = webglCanvas.height;
      let sw, sh, sx, sy;
      if (cw / ch > 1.105) {
        sh = ch;
        sw = ch * 1.105;
        sx = (cw - sw) / 2;
        sy = 0;
      } else {
        sw = cw;
        sh = cw / 1.105;
        sx = 0;
        sy = (ch - sh) / 2;
      }
      ctx.drawImage(webglCanvas, sx, sy, sw, sh, 0, 0, 420, 380);

      // Inner border
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 420, 380);
      ctx.restore();

      // Outer margins overlay (covers rotated image overlap)
      ctx.fillStyle = '#f7f5f0';
      ctx.fillRect(0, 0, 14, 448); // Left
      ctx.fillRect(734, 0, 14, 448); // Right
      ctx.fillRect(0, 0, 748, 14); // Top
      ctx.fillRect(0, 394, 748, 54); // Bottom

      // Caption
      const captionText = wicketDetails ? (wicketDetails.type === 'caught' ? `CAUGHT (${wicketDetails.fielder || 'FIELD'})` : 'BOWLED!') : '';
      ctx.fillStyle = '#475569';
      ctx.font = "bold 15px 'Space Grotesk', sans-serif";
      ctx.textAlign = 'center';
      ctx.fillText(captionText, 524, 427);

      // Watermark
      ctx.fillStyle = '#94a3b8';
      ctx.font = "800 11px 'Baloo 2', sans-serif";
      ctx.textAlign = 'right';
      ctx.fillText('SWING SPORTS', 734, 427);

      // Trigger download
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `swing_sports_cricket_${score}_runs.png`;
      link.href = dataUrl;
      link.click();
    };
    img.src = webglCanvas.toDataURL('image/png');
  };


  const submitScore = async () => {
    if (!supabase) {
      setLeaderboardError('Leaderboard database is not configured yet.');
      setLeaderboardStatus('error');
      return;
    }

    // 1. Client-Side Score Validation
    if (score <= 0) {
      setLeaderboardStatus('idle');
      return;
    }
    if (balls <= 0 || score > balls * 6) {
      setLeaderboardError('Invalid score submission.');
      setLeaderboardStatus('error');
      return;
    }

    // 2. Dual-Layer Rate Limiting
    // A. 1 Submission per match session
    if (hasSubmittedScore) {
      setLeaderboardError('Score already submitted for this match.');
      setLeaderboardStatus('error');
      return;
    }

    // B. Time-based throttle (minimum 5s cooldown for survival, 20s for others)
    const now = Date.now();
    const minCooldownMs = mode === 'survival' ? 5000 : 20000;
    if (now - lastSubmittedTimeRef.current < minCooldownMs) {
      const waitSec = Math.ceil((minCooldownMs - (now - lastSubmittedTimeRef.current)) / 1000);
      setLeaderboardError(`Please wait ${waitSec}s before submitting again.`);
      setLeaderboardStatus('error');
      return;
    }

    setLeaderboardStatus('submitting');
    setLeaderboardError('');
    try {
      const cleanName = filter.clean(playerName || 'GUEST');
      
      let playerId = localStorage.getItem('cricket_leaderboard_player_id');
      if (!playerId) {
        playerId = 'pl_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
        localStorage.setItem('cricket_leaderboard_player_id', playerId);
      }

      // Call the secure Edge Function (submit-score)
      console.log("Submitting score payload:", {
        player_id: playerId,
        playerId: playerId,
        player_name: cleanName,
        playerName: cleanName,
        runs: score,
        score: score,
        balls_faced: balls,
        balls: balls
      });
      const { data, error } = await supabase.functions.invoke('submit-score', {
        body: {
          player_id: playerId,
          playerId: playerId,
          player_name: cleanName,
          playerName: cleanName,
          runs: score,
          score: score,
          balls_faced: balls,
          balls: balls
        }
      });

      if (error) {
        console.error('Edge function invocation error:', error);
        if (error.context) {
          try {
            const bodyText = await error.context.text();
            console.error('Edge function response body:', bodyText);
          } catch (e) {
            console.error('Could not read error context response body:', e);
          }
        }
        throw error;
      }
      if (data && data.error) throw new Error(data.error);

      // Keep local storage perfectly updated based on status response
      if (data && (data.status === 'updated_score' || data.status === 'updated_all_time')) {
        localStorage.setItem('cricket_best_survival_runs', score.toString());
        localStorage.setItem('cricket_best_survival_balls', balls.toString());
        localStorage.setItem('cricket_leaderboard_player_name', cleanName);
      } else if (data && data.status === 'updated_name') {
        localStorage.setItem('cricket_leaderboard_player_name', cleanName);
      } else {
        console.log("No changes detected by server or skipped write.");
      }
      
      setLeaderboardStatus('submitted');
      setHasSubmittedScore(true);
      lastSubmittedTimeRef.current = Date.now();
    } catch (err) {
      console.error('Error submitting score:', err);
      setLeaderboardError('Failed to submit score.');
      setLeaderboardStatus('error');
    }
  };

  // Batting Duel States
  const [duelState, setDuelState] = useState(mode === 'duel' ? 'lobby' : 'playing'); // 'lobby', 'playing', 'finished'
  const [duelReady, setDuelReady] = useState({ host: false, guest: false });
  const [duelBowlReady, setDuelBowlReady] = useState({ host: false, guest: false }); // per-ball bowl readiness
  const [waitingForBowl, setWaitingForBowl] = useState(false); // true after ball stops, waiting for both to press bowl
  const [duelScores, setDuelScores] = useState({ host: 0, guest: 0 });
  const [duelWickets, setDuelWickets] = useState({ host: 0, guest: 0 });
  const [duelBallsProgress, setDuelBallsProgress] = useState({ host: 0, guest: 0 });
  const [currentBallIndex, setCurrentBallIndex] = useState(0);
  const [hostFeedback, setHostFeedback] = useState('');
  const [guestFeedback, setGuestFeedback] = useState('');
  const [countdown, setCountdown] = useState(0);

  const socketRef = useRef(null);
  
  // ThreeJS Refs
  const gameContainerRef = useRef(null);
  const gameLeftContainerRef = useRef(null);
  const gameRightContainerRef = useRef(null);
  
  const gameRef = useRef(null);
  const gameLeftRef = useRef(null);
  const gameRightRef = useRef(null);
  
  const radarCanvasRef = useRef(null);

  // Duel-only: 30hz bat-state transmission timer
  const batStateIntervalRef = useRef(null);

  const controlModeRef = useRef('phone');
  useEffect(() => {
    controlModeRef.current = controlMode;
  }, [controlMode]);

  const [ping, setPing] = useState(0);
  const oversLimitRef = useRef(initialOversLimit);
  useEffect(() => {
    oversLimitRef.current = oversLimit;
  }, [oversLimit]);

  const [isRandomized, setIsRandomized] = useState(mode === 'chase' || mode === 'survival');
  const isRandomizedRef = useRef(false);
  useEffect(() => {
    isRandomizedRef.current = isRandomized;
  }, [isRandomized]);

  const [fps, setFps] = useState(60);
  const [sensorHz, setSensorHz] = useState(0);
  const [packetHz, setPacketHz] = useState(0);
  const [netLatency, setNetLatency] = useState(0);
  const [serverLatency, setServerLatency] = useState(0);
  const [totalLatency, setTotalLatency] = useState(0);

  const [showDuelDebug, setShowDuelDebug] = useState(false);
  const [replicaNetFps, setReplicaNetFps] = useState(0);
  const [replicaLastPktAge, setReplicaLastPktAge] = useState(0);
  const [replicaBufferLength, setReplicaBufferLength] = useState(0);

  const packetCountRef = useRef(0);
  const lastStatsTimeRef = useRef(performance.now());

  useEffect(() => {
    const oneWay = ping / 2;
    const frameDelay = 1000 / (fps || 60);
    const estTotal = Math.round(oneWay + frameDelay + 25);
    setTotalLatency(estTotal);
  }, [ping, fps]);

  const [transportMode, setTransportMode] = useState('webrtc');
  const transportModeRef = useRef('webrtc');
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  const [webrtcState, setWebrtcState] = useState('Signaling Connected');
  const [webrtcPing, setWebrtcPing] = useState(0);
  const [diagnosticsLog, setDiagnosticsLog] = useState('Idle');
  const [showTutorial, setShowTutorial] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [fov, setFov] = useState(65);
  const [volume, setVolume] = useState(() => parseFloat(localStorage.getItem('cricket_master_volume') ?? '1.0'));

  // Tutorial states
  const [tutorialScene, setTutorialScene] = useState(1);
  const tutorialSceneRef = useRef(1);
  const [tutorialHits, setTutorialHits] = useState(0);
  const [tutorialComplete, setTutorialComplete] = useState(false);
  const [ballFrozenOnScreen, setBallFrozenOnScreen] = useState(false);
  const [tutorialAdvanceReady, setTutorialAdvanceReady] = useState(false);
  const [hideTutorialDialog, setHideTutorialDialog] = useState(false);
  const tutorialAdvanceReadyRef = useRef(false);
  useEffect(() => {
    tutorialAdvanceReadyRef.current = tutorialAdvanceReady;
  }, [tutorialAdvanceReady]);

  useEffect(() => {
    tutorialSceneRef.current = tutorialScene;
    if (gameRef.current) {
      gameRef.current.tutorialScene = tutorialScene;
    }
  }, [tutorialScene]);

  const handleTutorialCalibrate = () => {
    if (gameRef.current) {
      gameRef.current.offsetAlpha = null;
      setCalibratedSuccess(true);
      setStatusMsg('Bat calibrated! Stance recentered.');
      setTimeout(() => {
        setCalibratedSuccess(false);
        setTutorialAdvanceReady(true);
      }, 1500);
    }
  };

  const handleCalibrateSuccess = (data) => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (!localGame) return;

    if (data && data.qx !== undefined) {
      const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
      localGame.calibrateWithQ(phoneQ);
    } else if (data && data.alpha !== undefined) {
      localGame.calibrate(data.alpha, data.beta, data.gamma);
    } else {
      localGame.offsetAlpha = null;
    }

    setStatusMsg('Bat calibrated! Stance recentered.');
    
    if (mode === 'calibration') {
      setCalibratedSuccess(true);
      setTimeout(() => setCalibratedSuccess(false), 2000);
    }
    
    if (mode === 'tutorial' && tutorialSceneRef.current === 1) {
      setCalibratedSuccess(true);
      setTimeout(() => {
        setCalibratedSuccess(false);
        setTutorialAdvanceReady(true);
      }, 1500);
    }
  };

  const advanceTutorialScene = () => {
    const nextSceneMap = {
      1: 2,
      2: 3,
      3: 5,
    };
    const nextScene = nextSceneMap[tutorialSceneRef.current];
    if (nextScene) {
      setTutorialScene(nextScene);
      setTutorialAdvanceReady(false);
      setHideTutorialDialog(false);
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      if (gameRef.current) {
        gameRef.current.score = 0;
        gameRef.current.balls = 0;
        gameRef.current.runsLog = [];
        gameRef.current.updateJumbotron();
      }
      setTimeout(() => {
        if (prepareNextBallRef.current) {
          prepareNextBallRef.current(0);
        }
      }, 100);
    } else if (tutorialSceneRef.current === 5) {
      setTutorialComplete(true);
    }
  };
  
  useEffect(() => {
    if (gameRef.current && gameRef.current.camera) {
      gameRef.current.camera.fov = fov;
      gameRef.current.camera.updateProjectionMatrix();
    }
    if (gameLeftRef.current && gameLeftRef.current.camera) {
      gameLeftRef.current.camera.fov = fov;
      gameLeftRef.current.camera.updateProjectionMatrix();
    }
    if (gameRightRef.current && gameRightRef.current.camera) {
      gameRightRef.current.camera.fov = fov;
      gameRightRef.current.camera.updateProjectionMatrix();
    }
  }, [fov]);

  useEffect(() => {
    soundManager.setMasterVolume(volume);
  }, [volume]);

  useEffect(() => {
    document.body.classList.remove('fine-cursor');
    return () => {
      if (window.matchMedia('(pointer: fine)').matches) {
        document.body.classList.add('fine-cursor');
      }
    };
  }, []);

  useEffect(() => {
    if (gameModeConfig?.submode === 'controls') {
      setShowTutorial(true);
    }
  }, [gameModeConfig]);

  const [showPreviewPath, setShowPreviewPath] = useState(true);
  const [showHitPath, setShowHitPath] = useState(true);
  const [showPairingQr, setShowPairingQr] = useState(false);
  const [battingAssistEnabled, setBattingAssistEnabled] = useState(true);
  const [battingAssistStrength, setBattingAssistStrength] = useState(0.50);
  const [directSensorStreaming, setDirectSensorStreaming] = useState(false);
  const [mobileRates, setMobileRates] = useState({ sensorRate: 0, packetRate: 0 });
  const [disableShadows, setDisableShadows] = useState(false);

  useEffect(() => {
    const applyToGames = (g) => {
      if (g) {
        g.showPreviewPath = showPreviewPath;
        g.showHitPath = showHitPath;
        g.battingAssistEnabled = battingAssistEnabled;
        g.battingAssistStrength = battingAssistStrength;
        g.disableShadows = disableShadows;
      }
    };
    applyToGames(gameRef.current);
    applyToGames(gameLeftRef.current);
    applyToGames(gameRightRef.current);
  }, [showPreviewPath, showHitPath, battingAssistEnabled, battingAssistStrength, disableShadows]);

  useEffect(() => {
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('change-direct-streaming', directSensorStreaming);
    }
  }, [directSensorStreaming]);

  const directStreamingRef = useRef(false);
  useEffect(() => {
    directStreamingRef.current = directSensorStreaming;
  }, [directSensorStreaming]);

  const peerConnectionRef = useRef(null);
  const dataChannelRef = useRef(null);
  const webrtcPingIntervalRef = useRef(null);
  const iceCandidatesQueueRef = useRef([]);

  const ballsRef = useRef(0);
  useEffect(() => {
    ballsRef.current = balls;
  }, [balls]);

  const preparedBallRef = useRef({ rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 });
  const prepareNextBallRef = useRef(null);
  const lastSubmittedTimeRef = useRef(0);

  const [sliderSpeed, setSliderSpeed] = useState(75);
  const [deliveryLength, setDeliveryLength] = useState('good');
  const [deliveryLine, setDeliveryLine] = useState('middle');
  const [deliveryMovement, setDeliveryMovement] = useState('none');

  const slidersRef = useRef({ speed: 75, length: 'good', line: 'middle', movement: 'none' });
  useEffect(() => {
    slidersRef.current = { speed: sliderSpeed, length: deliveryLength, line: deliveryLine, movement: deliveryMovement };
  }, [sliderSpeed, deliveryLength, deliveryLine, deliveryMovement]);


  // Bind socket connection from prop
  useEffect(() => {
    if (!socket) return;
    socketRef.current = socket;
    setSocketForLogging(socket);
    updateDebugState('socket', 'Connected ✅');

    const setupDataChannel = (dc) => {
      dc.onopen = () => {
        setWebrtcState('WebRTC Connected');
        setDiagnosticsLog('DC Opened');
        log('webrtc_connected', { role: 'desktop' });
        updateDebugState('webrtc', 'Connected ✅');
        
        if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
        webrtcPingIntervalRef.current = setInterval(() => {
          if (dc.readyState === 'open') {
            dc.send(JSON.stringify({ type: 'webrtc-ping', timestamp: Date.now() }));
          }
        }, 2000);
      };
      dc.onclose = () => {
        setDiagnosticsLog('DC Closed');
        updateDebugState('webrtc', 'Disconnected ❌');
        if (webrtcPingIntervalRef.current) {
          clearInterval(webrtcPingIntervalRef.current);
          webrtcPingIntervalRef.current = null;
        }
      };
      dc.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'webrtc-pong') {
            const rtt = Date.now() - data.timestamp;
            setWebrtcPing(rtt);
          } else if (data.qx !== undefined) {
            packetCountRef.current++;
            if (packetCountRef.current % 100 === 0) {
              console.log("Desktop received WebRTC Quat:", data.qx.toFixed(3), data.qy.toFixed(3), data.qz.toFixed(3), data.qw.toFixed(3));
            }
            if (data.calibrate) {
              handleCalibrateSuccess(data);
            }
            if (transportModeRef.current === 'webrtc') {
              const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
              if (localGame) {
                const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
                localGame.updateOrientationQ(phoneQ);
              }
            }
          } else if (data.alpha !== undefined) {
            packetCountRef.current++;
            if (data.calibrate) {
              handleCalibrateSuccess(data);
            }
            if (transportModeRef.current === 'webrtc') {
              // In duel mode the WebRTC channel is always paired to the LOCAL (left) game
              const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
              if (localGame) {
                localGame.updateOrientation(data.alpha, data.beta, data.gamma);
              }
            }
          }
        } catch (err) {
          console.error('Error parsing WebRTC data channel packet:', err);
        }
      };
    };

    const initiateWebRTC = async () => {
      setWebrtcState('WebRTC Connecting');
      setDiagnosticsLog('PC Init');

      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      iceCandidatesQueueRef.current = [];

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
      peerConnectionRef.current = pc;

      const dc = pc.createDataChannel('controller-input', {
        ordered: false,
        maxRetransmits: 0
      });
      dataChannelRef.current = dc;
      setupDataChannel(dc);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc-signal', { candidate: event.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        setDiagnosticsLog(`State: ${pc.connectionState}`);
        if (pc.connectionState === 'connected') {
          setWebrtcState('WebRTC Connected');
          updateDebugState('webrtc', 'Connected ✅');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          setWebrtcState('WebRTC Failed');
          log('webrtc_failed', { state: pc.connectionState });
          updateDebugState('webrtc', 'Failed ❌');
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc-signal', { sdp: pc.localDescription });
        setDiagnosticsLog('Offer Sent');
        log('webrtc_offer_sent');
      } catch (err) {
        console.error('Failed to create WebRTC offer:', err);
        setWebrtcState('WebRTC Failed');
        setDiagnosticsLog('Offer Err');
      }
    };

     socket.on('controller-connected', ({ role: controllerRole }) => {
       // Normalize server-sent 'playerA'/'playerB' to 'host'/'guest' for comparison
       let normalizedControllerRole = controllerRole;
       if (controllerRole === 'playerA') normalizedControllerRole = 'host';
       if (controllerRole === 'playerB') normalizedControllerRole = 'guest';
       // In duel mode only accept our own controller, not the opponent's
       if (mode === 'duel' && normalizedControllerRole !== role) return;

       setControllerConnected(true);
       setStatus('playing');
       setControlMode('phone');
       setStatusMsg('Controller connected! Calibrate and swing!');
       setDiagnosticsLog('Ctrl Connected');
       trackEvent('controller_connected', { role: controllerRole });
       
       socket.emit('change-transport', transportModeRef.current);
       socket.emit('change-direct-streaming', directStreamingRef.current);
       initiateWebRTC();
      });
 
     if (initialControllerConnected) {
       socket.emit('change-transport', transportModeRef.current);
       socket.emit('change-direct-streaming', directStreamingRef.current);
       initiateWebRTC();
     }
 
     socket.on('controller-disconnected', ({ role: controllerRole } = {}) => {
        // In duel mode, ignore disconnect events from the opponent's controller
        if (mode === 'duel' && controllerRole) {
          let normalizedControllerRole = controllerRole;
          if (controllerRole === 'playerA') normalizedControllerRole = 'host';
          if (controllerRole === 'playerB') normalizedControllerRole = 'guest';
          if (normalizedControllerRole !== role) return;
        }
        setControllerConnected(false);
        if (controlModeRef.current === 'phone') {
          setStatus('controller-disconnected');
          setStatusMsg('Controller disconnected. Waiting to reconnect...');
        }
        setDiagnosticsLog('Ctrl Disconnected');
        updateDebugState('webrtc', 'Disconnected ❌');
        if (peerConnectionRef.current) {
          peerConnectionRef.current.close();
          peerConnectionRef.current = null;
        }
        if (webrtcPingIntervalRef.current) {
          clearInterval(webrtcPingIntervalRef.current);
          webrtcPingIntervalRef.current = null;
        }
        setWebrtcState('Signaling Connected');
      });

    // Receive WebRTC signaling updates
    socket.on('webrtc-signal', async (data) => {
      const pc = peerConnectionRef.current;
      
      try {
        if (data.sdp) {
          if (data.sdp.type === 'answer') {
            setDiagnosticsLog('Ans Recv');
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              while (iceCandidatesQueueRef.current.length > 0) {
                const cand = iceCandidatesQueueRef.current.shift();
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch (candErr) {
                  console.error('Failed to add queued candidate:', candErr);
                }
              }
            }
          }
        } else if (data.candidate) {
          setDiagnosticsLog('Cand Recv');
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            iceCandidatesQueueRef.current.push(data.candidate);
          }
        }
      } catch (err) {
        console.error('Error handling remote WebRTC signal:', err);
        setDiagnosticsLog('Sig Err');
      }
    });

    // Batting Duel Listeners
    socket.on('duel-ready-status', (readyStatus) => {
      setDuelReady(readyStatus);
    });

    socket.on('duel-start', () => {
      setDuelState('playing');
      // Don't auto-bowl — wait for both players to press bowl on their phones
      setWaitingForBowl(true);
      setDuelBowlReady({ host: false, guest: false });
    });

    socket.on('duel-bowl-ready-status', (status) => {
      setDuelBowlReady({ host: status.host || false, guest: status.guest || false });
    });

    socket.on('duel-score-update', ({ scores, wickets: wicks, balls: bProgress, lastOutcome }) => {
      setDuelScores(scores);
      setDuelWickets(wicks);
      setDuelBallsProgress(bProgress);

      if (lastOutcome) {
        const { role: scorer, runs, outcomeMsg } = lastOutcome;
        if (scorer !== role && (runs === 6 || runs === 4)) {
          soundManager.triggerCheer();
        }
        let outcomeBanner = 'DOT';
        if (runs === 6) outcomeBanner = 'SIX!';
        else if (runs === 4) outcomeBanner = 'FOUR!';
        else if (runs === 'W') outcomeBanner = 'OUT!';
        else if (runs > 0) outcomeBanner = `${runs} RUNS`;

        if (scorer === 'host') {
          setHostFeedback(outcomeBanner);
          setTimeout(() => setHostFeedback(''), 2200);
        } else {
          setGuestFeedback(outcomeBanner);
          setTimeout(() => setGuestFeedback(''), 2200);
        }
      }

      // Check if both players have finished the current ball index
      const limit = parseInt(oversLimit) * 6;
      if (bProgress.host === currentBallIndex + 1 && bProgress.guest === currentBallIndex + 1) {
        const nextIndex = currentBallIndex + 1;
        if (nextIndex < limit) {
          // Don't auto-bowl — wait for both players to signal ready on their phones
          setTimeout(() => {
            setCurrentBallIndex(nextIndex);
            setWaitingForBowl(true);
            setDuelBowlReady({ host: false, guest: false });
          }, 2600);
        } else {
          setTimeout(() => {
            setDuelState('finished');
          }, 2600);
        }
      }
    });

    socket.on('duel-reset', ({ matchSeed: newSeed }) => {
      setMatchSeed(newSeed);
      setDuelScores({ host: 0, guest: 0 });
      setDuelWickets({ host: 0, guest: 0 });
      setDuelBallsProgress({ host: 0, guest: 0 });
      setCurrentBallIndex(0);
      setDuelState('lobby');
      setDuelReady({ host: false, guest: false });
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
    });

    // Receive motion updates
    socket.on('bat-motion', (data) => {
      packetCountRef.current++;
      
      // Process calibration immediately via socket.io even if transport mode is webrtc
      if (data.calibrate) {
        console.log("Desktop: Received calibrate signal via SocketIO. Executing calibration.");
        handleCalibrateSuccess(data);
      }

      if (transportModeRef.current === 'socketio') {
        if (data.qx !== undefined) {
          if (packetCountRef.current % 100 === 0) {
            console.log("Desktop received socketio bat-motion Quat:", data.qx.toFixed(3), data.qy.toFixed(3), data.qz.toFixed(3), data.qw.toFixed(3));
          }
          const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
          if (mode === 'duel') {
            const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
            const targetGame = data.playerId === localPlayerId ? gameLeftRef.current : null;
            if (targetGame) {
              targetGame.updateOrientationQ(phoneQ);
            }
          } else {
            if (gameRef.current) {
              gameRef.current.updateOrientationQ(phoneQ);
            }
          }
        } else {
          if (mode === 'duel') {
            // Route to local (left) game only when the packet is from our own controller
            const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
            const targetGame = data.playerId === localPlayerId ? gameLeftRef.current : null;
            if (targetGame) {
              targetGame.updateOrientation(data.alpha, data.beta, data.gamma);
            }
          } else {
            if (gameRef.current) {
              gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
            }
          }
        }
      }
    });

    socket.on('bat-calibrate', (data) => {
      if (mode === 'duel') {
        // Only calibrate the local (left) game — ignore the opponent's calibrate signal
        const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
        if (data && data.playerId && data.playerId !== localPlayerId) return;
      }
      handleCalibrateSuccess(data);
    });

    // Bowler run-up pre-start: triggered when mobile countdown begins (at "Pitching in 3")
    socket.on('desktop-startrunup', () => {
      const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
      if (localGame && typeof localGame.startRunup === 'function') {
        localGame.startRunup();
      }
    });

    socket.on('mobile-play-again', () => {
      resetGame();
    });

    socket.on('desktop-bowl', () => {
      if (mode === 'duel') {
        setWaitingForBowl(false);
        setDuelBowlReady({ host: false, guest: false });
        startCountdown();
      } else {
        if (mode === 'tutorial' && tutorialAdvanceReadyRef.current) {
          advanceTutorialScene();
        } else {
          triggerBowlSingle();
        }
      }
    });

    socket.on('show-calibration-qr', () => {
      console.log("Desktop: Received show-calibration-qr event from server. Resetting bat stance.");
      handleCalibrateSuccess({});
    });

    // Receive view adjustment command from phone controller
    socket.on('desktop-adjust-view', (direction) => {
      const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
      if (localGame) {
        localGame.adjustView(direction);
      }
    });

    socket.on('sensor-ping', (data) => {
      socket.emit('sensor-pong', data);
    });

    socket.on('latency-report', (val) => {
      setPing(val);
      setNetLatency(Math.round(val / 2));
      setServerLatency(Math.max(1, Math.round(val * 0.12)));
    });

    // Receive opponent bat replica state
    socket.on('bat-state-update', (data) => {
      if (mode !== 'duel') return;
      if (gameRightRef.current) {
        gameRightRef.current.pushReplicaState(data);
      }
    });

    const statsInterval = setInterval(() => {
      const now = performance.now();
      const elapsed = (now - lastStatsTimeRef.current) / 1000;
      if (elapsed > 0.1) {
        const pHz = Math.round(packetCountRef.current / elapsed);
        setPacketHz(pHz);
        setSensorHz(pHz);
      }
      packetCountRef.current = 0;
      lastStatsTimeRef.current = now;

      if (gameRightRef.current) {
        setReplicaNetFps(gameRightRef.current.networkFps || 0);
        setReplicaBufferLength(gameRightRef.current.replicaBuffer?.length || 0);
      }
    }, 1000);

    const handleGlobalKeyDown = (e) => {
      if (e.key === 'c' || e.key === 'C') {
        console.log("Desktop: 'C' key pressed. Resetting bat stance.");
        handleCalibrateSuccess({});
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);

    return () => {
      clearInterval(statsInterval);
      if (peerConnectionRef.current) peerConnectionRef.current.close();
      if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
      window.removeEventListener('keydown', handleGlobalKeyDown);
      
      // Clean up socket event listeners to prevent memory leaks and duplicate handler bindings
      socket.off('controller-connected');
      socket.off('controller-disconnected');
      socket.off('bat-motion');
      socket.off('bat-calibrate');
      socket.off('desktop-startrunup');
      socket.off('desktop-bowl');
      socket.off('show-calibration-qr');
      socket.off('desktop-adjust-view');
      socket.off('sensor-ping');
      socket.off('latency-report');
      socket.off('bat-state-update');
      socket.off('duel-reset');
      socket.off('mobile-play-again');
      
      setSocketForLogging(null);
    };
  }, [socket, currentBallIndex, matchSeed, duelState]);

  const updatePreviewRef = useRef(null);

  const updateTrajectoryPreview = () => {
    const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
    if (!localGame) return;

    const speed = sliderSpeed / 3.6;

    // Use pre-generated offsets if prepared, else fallback to 0.5 center values
    const rng = preparedBallRef.current || { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0 };
    const { rngX, rngY, rngSpin, lineOffset, lengthOffset } = rng;

    let targetX = 0;
    if (deliveryLine === 'outside-off') targetX = 0.25 + rngX * 0.11;
    else if (deliveryLine === 'off') targetX = 0.11 + rngX * 0.11;
    else if (deliveryLine === 'middle') targetX = -0.05 + rngX * 0.1;
    else if (deliveryLine === 'leg') targetX = -0.15 - rngX * 0.15;
    else if (deliveryLine === 'outside-leg') targetX = -0.35 - rngX * 0.15;
    targetX += lineOffset;

    let targetY = 0.65;
    if (deliveryLength === 'yorker') targetY = 0.15 + rngY * 0.1;
    else if (deliveryLength === 'full') targetY = 0.4 + rngY * 0.15;
    else if (deliveryLength === 'good') targetY = 0.75 + rngY * 0.15;
    else if (deliveryLength === 'short') targetY = 1.25 + rngY * 0.15;
    else if (deliveryLength === 'bouncer') targetY = 1.65 + rngY * 0.25;
    targetY += lengthOffset;

    let spinType = 'none';
    let spinVal = 0;
    if (deliveryMovement === 'inswing') {
      spinType = 'swing';
      spinVal = -0.7 - rngSpin * 0.6;
    } else if (deliveryMovement === 'outswing') {
      spinType = 'swing';
      spinVal = 0.7 + rngSpin * 0.6;
    } else if (deliveryMovement === 'seam-off') {
      spinType = 'seam-off';
      spinVal = -0.35 - rngSpin * 0.25;
    } else if (deliveryMovement === 'seam-leg') {
      spinType = 'seam-leg';
      spinVal = 0.35 + rngSpin * 0.25;
    } else if (deliveryMovement === 'off-spin') {
      spinType = 'off-spin';
      spinVal = -0.65 - rngSpin * 0.45;
    } else if (deliveryMovement === 'leg-spin') {
      spinType = 'leg-spin';
      spinVal = 0.65 + rngSpin * 0.45;
    }
  };

  updatePreviewRef.current = updateTrajectoryPreview;

  useEffect(() => {
    if (mode !== 'duel') {
      updateTrajectoryPreview();
    }
  }, [sliderSpeed, deliveryLength, deliveryLine, deliveryMovement, status]);

  // Initialise Single Player Game
  useEffect(() => {
    if (mode === 'duel') return;

    if (gameContainerRef.current && !gameRef.current) {
      const game = new CricketGame(gameContainerRef.current, (event, value) => {
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') {
          setStatusMsg(value);
          if (value === 'SIXER!' || value === 'FOUR!') {
            soundManager.triggerCheer();
          }
        }
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'runs-log') setRunsLog([...value]);
        if (event === 'wicket-type') setWicketDetails(value);
        if (event === 'fps') setFps(value);
        if (event === 'haptic') {
          if (socketRef.current && socketRef.current.connected) {
            socketRef.current.emit('haptic-trigger', { type: value });
          }
        }
        if (event === 'tutorial-freeze') {
          setBallFrozenOnScreen(true);
        }
        if (event === 'tutorial-swing') {
          setBallFrozenOnScreen(false);
        }
        if (event === 'ball-stopped') {
          if (mode === 'tutorial') {
            const hitDetected = game.collisionDetected;
            if (tutorialSceneRef.current === 2) {
              setTutorialAdvanceReady(true);
            } else if (tutorialSceneRef.current === 3) {
              let currentHits = 0;
              if (hitDetected) {
                setTutorialHits(prev => {
                  currentHits = prev + 1;
                  if (currentHits >= 3) {
                    setTutorialAdvanceReady(true);
                  }
                  return currentHits;
                });
              }
              setTimeout(() => {
                const hitsVal = hitDetected ? currentHits : tutorialHits;
                if (hitsVal < 3) {
                  if (prepareNextBallRef.current) {
                    prepareNextBallRef.current(ballsRef.current);
                  }
                }
              }, 1000);
            } else if (tutorialSceneRef.current === 5) {
              const currentBalls = game.balls || 0;
              if (currentBalls >= 6) {
                setTutorialComplete(true);
              } else {
                setTimeout(() => {
                  if (prepareNextBallRef.current) {
                    prepareNextBallRef.current(ballsRef.current);
                  }
                }, 1000);
              }
            }
          } else {
            // If caught out, wait longer so the fielder is seen holding the ball
            const isCaughtOut = game.wicketType === 'caught';
            setTimeout(() => {
              if (prepareNextBallRef.current) {
                prepareNextBallRef.current(ballsRef.current);
              }
            }, isCaughtOut ? 3000 : 1000);
          }
        }
      }, mode);
      game.tutorialScene = tutorialSceneRef.current;
      game.setControlMode(controlMode);
      game.showHitPath = showHitPath;
      game.battingAssistEnabled = battingAssistEnabled;
      game.battingAssistStrength = battingAssistStrength;
      if (game.camera) {
        game.camera.fov = fov;
        game.camera.updateProjectionMatrix();
      }
      gameRef.current = game;

      // Prepare initial ball (index 0)
      setTimeout(() => {
        if (prepareNextBallRef.current) {
          prepareNextBallRef.current(0);
        }
      }, 100);
    }

    return () => {
      if (gameRef.current) {
        if (typeof gameRef.current.destroy === 'function') {
          gameRef.current.destroy();
        } else if (gameRef.current.renderer && gameRef.current.renderer.domElement) {
          gameRef.current.renderer.domElement.remove();
        }
        gameRef.current = null;
      }
    };
  }, [mode]);

  // Sync controlMode changes to the active game instance
  useEffect(() => {
    const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
    if (localGame) {
      localGame.setControlMode(controlMode);
    }
  }, [controlMode, mode, role]);

  // Initialise Multiplayer Duel Games
  useEffect(() => {
    if (mode !== 'duel') return;
    if (duelState !== 'playing') return;

    if (gameLeftContainerRef.current && !gameLeftRef.current) {
      const gameL = new CricketGame(gameLeftContainerRef.current, (event, value) => {
        // LEFT is always the LOCAL player — always authoritative regardless of host/guest
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') {
          setStatusMsg(value);
          if (value === 'SIXER!' || value === 'FOUR!') {
            soundManager.triggerCheer();
          }
        }
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'runs-log') setRunsLog([...value]);
        
        if (event === 'haptic' && socketRef.current?.connected) {
          socketRef.current.emit('haptic-trigger', { type: value });
        }

        if (event === 'ball-stopped') {
          socketRef.current.emit('duel-ball-outcome', {
            role: role, // use actual role ('host' or 'guest')
            runs: gameL.runsLog[gameL.runsLog.length - 1],
            wicketsCount: gameL.runsLog[gameL.runsLog.length - 1] === 'W' ? 1 : 0,
            ballIndex: currentBallIndex,
            outcomeMsg: gameL.gameStatus
          });
        }
      }, mode);
      // Left is always the local player's authoritative game
      gameL.setControlMode(controlMode);
      gameL.isReplica = false;
      gameL.showHitPath = showHitPath;
      gameL.battingAssistEnabled = battingAssistEnabled;
      gameL.battingAssistStrength = battingAssistStrength;
      gameLeftRef.current = gameL;

      // Start 30hz bat-state transmission: send local bat quaternion to server
      if (batStateIntervalRef.current) clearInterval(batStateIntervalRef.current);
      batStateIntervalRef.current = setInterval(() => {
        const state = gameL.getBatState();
        if (state && socketRef.current?.connected) {
          socketRef.current.emit('bat-state-update', state);
        }
      }, 33); // ~30 hz
    }

    if (gameRightContainerRef.current && !gameRightRef.current) {
      const gameR = new CricketGame(gameRightContainerRef.current, () => {
        // RIGHT is always the OPPONENT replica — no physics events, no scoring
      }, mode);
      // Replica: receives opponent bat state via pushStateUpdate, never runs collision code
      gameR.isReplica = true;
      gameR.setControlMode('none');
      gameR.showHitPath = showHitPath;
      gameR.battingAssistEnabled = battingAssistEnabled;
      gameR.battingAssistStrength = battingAssistStrength;
      gameRightRef.current = gameR;
    }

    return () => {
      // Stop bat-state transmission on unmount
      if (batStateIntervalRef.current) {
        clearInterval(batStateIntervalRef.current);
        batStateIntervalRef.current = null;
      }
      const cleanup = (ref) => {
        if (ref.current) {
          if (typeof ref.current.destroy === 'function') ref.current.destroy();
          else if (ref.current.renderer?.domElement) ref.current.renderer.domElement.remove();
          ref.current = null;
        }
      };
      cleanup(gameLeftRef);
      cleanup(gameRightRef);
    };
  }, [duelState, mode]);

  // Bind Space key for manual trigger
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space') {
        if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') {
          return;
        }
        e.preventDefault();
        if (mode === 'duel') {
          if (role === 'host' && duelState === 'playing') {
            socketRef.current.emit('duel-trigger-bowl');
          }
        } else {
          triggerBowlSingle();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [status, balls, duelState]);

  // Bind Mouse controls to local split screen bat
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (controlMode !== 'mouse') return;
      if (mode === 'calibration') return;
      const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
      if (!localGame) return;

      const rect = localGame.renderer.domElement.getBoundingClientRect();
      const x = -(((e.clientX - rect.left) / rect.width) * 2 - 1);
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      localGame.prevTargetEuler.copy(localGame.targetEuler);
      localGame.targetEuler.set(
        localGame.baseRotation.x + y * 1.0,
        localGame.baseRotation.y + x * 1.5,
        localGame.baseRotation.z - x * 0.4,
        'YXZ'
      );
      localGame.targetQ.setFromEuler(localGame.targetEuler);
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [controlMode, mode, role, duelState]);

  // Radar logic
  useEffect(() => {
    let animId;

    const drawRadar = () => {
      const canvas = radarCanvasRef.current;
      if (!canvas) {
        animId = requestAnimationFrame(drawRadar);
        return;
      }
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const scale = canvas.width / 80; // Total diameter shown is 80 meters (radius 40)

      ctx.strokeStyle = '#2d2440';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 35 * scale, 0, Math.PI * 2); // Boundary line at 35m
      ctx.stroke();

      ctx.strokeStyle = 'rgba(45, 36, 64, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 22 * scale, 0, Math.PI * 2); // Inner ring (2-run boundary at 22m)
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 6 * scale, 0, Math.PI * 2); // Close-in ring (1-run boundary at 6m)
      ctx.stroke();
      ctx.setLineDash([]);

      // Pitch layout (from Z = -11 to Z = 11, center is Z=0, width is 3.0m)
      ctx.fillStyle = 'rgba(255, 201, 60, 0.35)';
      ctx.fillRect(cx - (1.5 * scale), cy - (15.0 * scale), 3.0 * scale, 22.0 * scale);

      // Stumps / Wickets (Gold/Orange dots)
      ctx.fillStyle = '#ff9f1c';
      ctx.fillRect(cx - 2, cy - (15.0 * scale) - 2, 4, 4); // Bowler's stumps
      ctx.fillRect(cx - 2, cy + (7.0 * scale) - 2, 4, 4);  // Striker's stumps

      const activeGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;

      if (activeGame && activeGame.fielders) {
        ctx.fillStyle = '#7c5cf0'; // Fielder dots
        activeGame.fielders.forEach(f => {
          const screenX = cx + f.position.x * scale;
          const screenY = cy + (f.position.z - 4.0) * scale;
          ctx.beginPath();
          ctx.arc(screenX, screenY, 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      if (activeGame && activeGame.ball && activeGame.ballInFlight) {
        const bPos = activeGame.ball.position;
        const screenX = cx + bPos.x * scale;
        const screenY = cy + (bPos.z - 4.0) * scale;
        ctx.fillStyle = '#ff5a5f'; // Ball position
        ctx.beginPath();
        ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Striker batsman dot
      ctx.fillStyle = '#2d2440';
      ctx.beginPath();
      ctx.arc(cx, cy + (5.4 * scale), 4, 0, Math.PI * 2);
      ctx.fill();

      animId = requestAnimationFrame(drawRadar);
    };

    drawRadar();
    return () => cancelAnimationFrame(animId);
  }, [status, mode, duelState]);

  const startCountdown = () => {
    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown(prev => {
        if (prev === 2) {
          if (gameLeftRef.current && typeof gameLeftRef.current.startRunup === 'function') {
            gameLeftRef.current.startRunup();
          }
          if (gameRightRef.current && typeof gameRightRef.current.startRunup === 'function') {
            gameRightRef.current.startRunup();
          }
        }
        if (prev <= 1) {
          clearInterval(interval);
          triggerBowl();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const triggerBowlSingle = () => {
    if (status !== 'playing') return;
    if (mode === 'tutorial' && tutorialSceneRef.current === 1 && !tutorialAdvanceReadyRef.current) {
      return;
    }
    if (mode === 'tutorial' && tutorialAdvanceReadyRef.current) {
      advanceTutorialScene();
      return;
    }
    if (mode === 'tutorial' && tutorialSceneRef.current === 5) {
      setHideTutorialDialog(true);
    }
    if (gameRef.current) {
      const totalLimit = mode === 'tutorial'
        ? (tutorialSceneRef.current === 5 ? 6 : Infinity)
        : (oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6);
      const currentScore = gameRef.current.score || 0;
      const currentWickets = (gameRef.current.runsLog || []).filter(x => x === 'W').length;
      
      const isOver = (mode === 'chase' && (currentScore >= targetScore || ballsRef.current >= totalLimit)) ||
                     (mode === 'survival' && currentWickets >= 1) ||
                     (mode === 'tutorial' && tutorialSceneRef.current === 5 && ballsRef.current >= totalLimit);
        
      if (isOver) return;

      if (balls === 0) {
        trackEvent('game_started', { mode });
      }

      setHitSpeed('');
      
      let speedKmH = slidersRef.current.speed;
      let lengthParam = slidersRef.current.length;
      let lineParam = slidersRef.current.line;
      let movementParam = slidersRef.current.movement;

      if (mode === 'tutorial') {
        if (tutorialSceneRef.current === 2) {
          speedKmH = 75;
          lengthParam = 'full';
          lineParam = 'off';
          movementParam = 'none';
        } else if (tutorialSceneRef.current === 3) {
          speedKmH = 80;
          lengthParam = 'good';
          lineParam = 'middle';
          movementParam = 'none';
        }
      }

      // Use prepared parameters and offsets
      const rng = preparedBallRef.current || { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      const { rngX, rngY, rngSpin, lineOffset, lengthOffset } = rng;

      const speed = speedKmH / 3.6; // Speed state already includes speedOffset

      let targetX = 0;
      if (lineParam === 'outside-off') targetX = 0.25 + rngX * 0.11;
      else if (lineParam === 'off') targetX = 0.11 + rngX * 0.11;
      else if (lineParam === 'middle') targetX = -0.05 + rngX * 0.1;
      else if (lineParam === 'leg') targetX = -0.15 - rngX * 0.15;
      else if (lineParam === 'outside-leg') targetX = -0.35 - rngX * 0.15;
      targetX += lineOffset;

      let targetY = 0.65;
      if (lengthParam === 'yorker') targetY = 0.15 + rngY * 0.1;
      else if (lengthParam === 'full') targetY = 0.4 + rngY * 0.15;
      else if (lengthParam === 'good') targetY = 0.75 + rngY * 0.15;
      else if (lengthParam === 'short') targetY = 1.25 + rngY * 0.15;
      else if (lengthParam === 'bouncer') targetY = 1.65 + rngY * 0.25;
      targetY += lengthOffset;

      let spinType = 'none';
      let spinVal = 0;
      if (movementParam === 'inswing') {
        spinType = 'swing';
        spinVal = -0.7 - rngSpin * 0.6;
      } else if (movementParam === 'outswing') {
        spinType = 'swing';
        spinVal = 0.7 + rngSpin * 0.6;
      } else if (movementParam === 'seam-off') {
        spinType = 'seam-off';
        spinVal = -0.35 - rngSpin * 0.25;
      } else if (movementParam === 'seam-leg') {
        spinType = 'seam-leg';
        spinVal = 0.35 + rngSpin * 0.25;
      } else if (movementParam === 'off-spin') {
        spinType = 'off-spin';
        spinVal = -0.65 - rngSpin * 0.45;
      } else if (movementParam === 'leg-spin') {
        spinType = 'leg-spin';
        spinVal = 0.65 + rngSpin * 0.45;
      }

      gameRef.current.bowl(speed, targetY, targetX, spinType, spinVal, lengthParam);
    }
  };

  const triggerBowl = () => {
    if (currentBallIndex === 0) {
      trackEvent('game_started', { mode: 'duel' });
    }
    setHitSpeed('');
    
    const overIndex = Math.floor(currentBallIndex / 6);
    const ballIndex = currentBallIndex % 6;
    const bowler = getBowlerForOver(overIndex, matchSeed);
    const ballParams = getBallParams(overIndex, ballIndex, matchSeed, bowler.classKey);
    
    const speedKmH = ballParams.speed + ballParams.speedOffset;
    const lengthParam = ballParams.movement === 'none' ? (ballParams.length === 'bouncer' ? 'good' : ballParams.length) : ballParams.length;
    const lineParam = ballParams.line;
    const movementParam = ballParams.movement;
    
    const rngX = ballParams.rngVal1;
    const rngY = ballParams.rngVal2;
    const rngSpin = ballParams.rngVal3;

    const speed = speedKmH / 3.6;

    let targetX = 0;
    if (lineParam === 'outside-off') targetX = 0.25 + rngX * 0.11;
    else if (lineParam === 'off') targetX = 0.11 + rngX * 0.11;
    else if (lineParam === 'middle') targetX = -0.05 + rngX * 0.1;
    else if (lineParam === 'leg') targetX = -0.15 - rngX * 0.15;
    else if (lineParam === 'outside-leg') targetX = -0.35 - rngX * 0.15;
    targetX += ballParams.lineOffset;

    let targetY = 0.65;
    if (lengthParam === 'yorker') targetY = 0.15 + rngY * 0.1;
    else if (lengthParam === 'full') targetY = 0.4 + rngY * 0.15;
    else if (lengthParam === 'good') targetY = 0.75 + rngY * 0.15;
    else if (lengthParam === 'short') targetY = 1.25 + rngY * 0.15;
    else if (lengthParam === 'bouncer') targetY = 1.65 + rngY * 0.25;
    targetY += ballParams.lengthOffset;

    let spinType = 'none';
    let spinVal = 0;
    if (movementParam === 'inswing') {
      spinType = 'swing';
      spinVal = -0.7 - rngSpin * 0.6;
    } else if (movementParam === 'outswing') {
      spinType = 'swing';
      spinVal = 0.7 + rngSpin * 0.6;
    } else if (movementParam === 'seam-off') {
      spinType = 'seam-off';
      spinVal = -0.35 - rngSpin * 0.25;
    } else if (movementParam === 'seam-leg') {
      spinType = 'seam-leg';
      spinVal = 0.35 + rngSpin * 0.25;
    } else if (movementParam === 'off-spin') {
      spinType = 'off-spin';
      spinVal = -0.65 - rngSpin * 0.45;
    } else if (movementParam === 'leg-spin') {
      spinType = 'leg-spin';
      spinVal = 0.65 + rngSpin * 0.45;
    }

    if (gameLeftRef.current) {
      gameLeftRef.current.bowl(speed, targetY, targetX, spinType, spinVal, lengthParam);
    }
    if (gameRightRef.current) {
      gameRightRef.current.bowl(speed, targetY, targetX, spinType, spinVal, lengthParam);
    }
  };

  const resetGame = () => {
    if (mode === 'duel') {
      if (socketRef.current?.connected) {
        socketRef.current.emit('duel-rematch');
      }
      return;
    }

    if (gameRef.current) {
      gameRef.current.score = 0;
      gameRef.current.balls = 0;
      gameRef.current.runsLog = [];
      gameRef.current.updateJumbotron();
      gameRef.current.ballInFlight = false;
      gameRef.current.ballFlightTime = 0;
      gameRef.current.gameStatus = 'ready';
      gameRef.current.ballState = 'none';
      gameRef.current.wicketType = null;
      if (gameRef.current.batGroup) {
        gameRef.current.batGroup.visible = true;
      }
      gameRef.current.catchingFielder = null;

      // Reset bowler run-up states to prevent getting stuck
      gameRef.current.bowlerRunupActive = false;
      gameRef.current.bowlerRunupTime = 0.0;
      gameRef.current.bowlerRunupParams = null;
      gameRef.current.bowlerRunupPreloaded = false;

      if (gameRef.current.bowlerGroup) {
        gameRef.current.bowlerGroup.position.set(0, 0, -11.8);
      }
      if (gameRef.current.bowlerLeftLeg) gameRef.current.bowlerLeftLeg.rotation.x = 0;
      if (gameRef.current.bowlerRightLeg) gameRef.current.bowlerRightLeg.rotation.x = 0;
      if (gameRef.current.bowlerLeftArm) gameRef.current.bowlerLeftArm.rotation.x = 0;
      if (gameRef.current.bowlerShoulderPivot) gameRef.current.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
      if (gameRef.current.fakeBall) gameRef.current.fakeBall.visible = true;

      if (gameRef.current.pitchMarker) {
        gameRef.current.pitchMarker.visible = false;
      }
      // Reset fielders to initial positions immediately
      if (gameRef.current.fielders) {
        gameRef.current.fielders.forEach(f => {
          f.state = 'idle';
          f.position.copy(f.initialPosition);
          f.leftLeg.rotation.x = 0;
          f.rightLeg.rotation.x = 0;
          f.leftArm.rotation.x = 0;
          if (f.isBowler) {
            f.rightArm.rotation.x = Math.PI * 0.8;
            f.mesh.rotation.set(0, 0, 0);
          } else {
            f.rightArm.rotation.x = 0;
          }
        });
      }
      // Remove any active ball from scene
      if (gameRef.current.ball) {
        gameRef.current.scene.remove(gameRef.current.ball);
        gameRef.current.ball = null;
      }
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHasSubmittedScore(false);
      setHitSpeed('');
      setStatusMsg('Game reset. Pitch a ball!');
      setLeaderboardStatus('idle');
      setWicketDetails(null);
      setCurrentScoreRank(null);
      setIsNewHighScore(false);
      setHideTutorialDialog(false);
      setMatchSeed(Math.random().toString(36).substr(2, 9).toUpperCase());
      
      // Prepare the first ball for the new match and emit next-ball-ready
      prepareNextBall(0);
    }
  };

  const getActiveBowler = () => {
    const ballsCount = mode === 'duel'
      ? currentBallIndex
      : (gameRef.current?.ballInFlight ? Math.max(0, balls - 1) : balls);
    const overIndex = Math.floor(ballsCount / 6);
    return getBowlerForOver(overIndex, matchSeed);
  };
  const activeBowler = getActiveBowler();

  const prepareNextBall = (nextIndex) => {
    // Clear previous ball mesh from scene to prevent it from getting stuck on the pitch visually
    const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
    if (localGame && localGame.ball) {
      localGame.scene.remove(localGame.ball);
      localGame.ball = null;
    }

    if (mode === 'tutorial') {
      if (tutorialSceneRef.current === 2) {
        setSliderSpeed(75);
        setDeliveryLength('full');
        setDeliveryLine('off');
        setDeliveryMovement('none');
        preparedBallRef.current = { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      } else if (tutorialSceneRef.current === 3) {
        setSliderSpeed(80);
        setDeliveryLength('good');
        setDeliveryLine('middle');
        setDeliveryMovement('none');
        preparedBallRef.current = { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      } else if (tutorialSceneRef.current === 5) {
        const bowler = getActiveBowler();
        if (bowler) {
          const classData = BOWLERS[bowler.classKey];
          if (classData && classData.deliveries) {
            const deliveryTypes = ['STOCK', 'VARIATION', 'SURPRISE'];
            const deliveryType = deliveryTypes[Math.floor(Math.random() * deliveryTypes.length)];
            const profile = classData.deliveries[deliveryType];

            const speedKmH = profile.speedMin + Math.random() * (profile.speedMax - profile.speedMin);
            const len = profile.lengths[Math.floor(Math.random() * profile.lengths.length)];
            const lineParam = profile.lines[Math.floor(Math.random() * profile.lines.length)];
            let movement = profile.movements[Math.floor(Math.random() * profile.movements.length)];

            if (movement === 'main' && bowler.classKey === 'SPINNER') {
              movement = bowler.mainSpinType || 'off-spin';
            }
            const movementParam = movement;
            const lengthParam = movementParam === 'none' ? (len === 'bouncer' ? 'good' : len) : len;

            const speedOffset = -2 + Math.random() * 4;

            preparedBallRef.current = {
              rngX: Math.random(),
              rngY: Math.random(),
              rngSpin: Math.random(),
              lineOffset: -0.15 + Math.random() * 0.3,
              lengthOffset: -0.15 + Math.random() * 0.3,
              speedOffset: speedOffset
            };

            setSliderSpeed(Math.round(speedKmH + speedOffset));
            setDeliveryLength(lengthParam);
            setDeliveryLine(lineParam);
            setDeliveryMovement(movementParam);
          }
        }
      }
      return;
    }

    if (mode === 'chase' || mode === 'survival') {
      const overIndex = Math.floor(nextIndex / 6);
      const ballIndex = nextIndex % 6;
      const bowler = getBowlerForOver(overIndex, matchSeed);
      const ballParams = getBallParams(overIndex, ballIndex, matchSeed, bowler?.classKey || 'FAST');

      const speedKmH = ballParams.speed;
      const speedOffset = ballParams.speedOffset;
      const lengthParam = ballParams.movement === 'none' ? (ballParams.length === 'bouncer' ? 'good' : ballParams.length) : ballParams.length;
      const lineParam = ballParams.line;
      const movementParam = ballParams.movement;

      preparedBallRef.current = {
        rngX: ballParams.rngVal1,
        rngY: ballParams.rngVal2,
        rngSpin: ballParams.rngVal3,
        lineOffset: ballParams.lineOffset,
        lengthOffset: ballParams.lengthOffset,
        speedOffset: ballParams.speedOffset
      };

      setSliderSpeed(Math.round(speedKmH + speedOffset));
      setDeliveryLength(lengthParam);
      setDeliveryLine(lineParam);
      setDeliveryMovement(movementParam);
    } else if (isRandomized) {
      const bowler = getActiveBowler();
      if (bowler) {
        const classData = BOWLERS[bowler.classKey];
        if (classData && classData.deliveries) {
          const deliveryTypes = ['STOCK', 'VARIATION', 'SURPRISE'];
          const deliveryType = deliveryTypes[Math.floor(Math.random() * deliveryTypes.length)];
          const profile = classData.deliveries[deliveryType];

          const speedKmH = profile.speedMin + Math.random() * (profile.speedMax - profile.speedMin);
          const len = profile.lengths[Math.floor(Math.random() * profile.lengths.length)];
          const lineParam = profile.lines[Math.floor(Math.random() * profile.lines.length)];
          let movement = profile.movements[Math.floor(Math.random() * profile.movements.length)];

          if (movement === 'main' && bowler.classKey === 'SPINNER') {
            movement = bowler.mainSpinType || 'off-spin';
          }
          const movementParam = movement;
          const lengthParam = movementParam === 'none' ? (len === 'bouncer' ? 'good' : len) : len;

          const speedOffset = -2 + Math.random() * 4;

          preparedBallRef.current = {
            rngX: Math.random(),
            rngY: Math.random(),
            rngSpin: Math.random(),
            lineOffset: -0.15 + Math.random() * 0.3,
            lengthOffset: -0.15 + Math.random() * 0.3,
            speedOffset: speedOffset
          };

          setSliderSpeed(Math.round(speedKmH + speedOffset));
          setDeliveryLength(lengthParam);
          setDeliveryLine(lineParam);
          setDeliveryMovement(movementParam);
        }
      }
    } else {
      preparedBallRef.current = {
        rngX: 0.5,
        rngY: 0.5,
        rngSpin: 0.5,
        lineOffset: 0,
        lengthOffset: 0,
        speedOffset: 0
      };
    }

    // Don't signal the controller if the game is already over
    const totalLimitForEmit = oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6;
    const currentWicketsForEmit = gameRef.current ? (gameRef.current.runsLog || []).filter(x => x === 'W').length : 0;
    const currentScoreForEmit = gameRef.current ? (gameRef.current.score || 0) : 0;
    const targetScoreForEmit = gameModeConfig?.target || 0;
    const gameIsOver = mode !== 'duel' && mode !== 'tutorial' && (
      (mode === 'chase' && (currentScoreForEmit >= targetScoreForEmit || nextIndex >= totalLimitForEmit)) ||
      (mode === 'survival' && currentWicketsForEmit >= 1)
    );

    if (!gameIsOver && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('next-ball-ready', { index: nextIndex });
    }
  };

  prepareNextBallRef.current = prepareNextBall;

  useEffect(() => {
    if (isRandomized) {
      prepareNextBall(ballsRef.current);
    }
  }, [isRandomized]);



  const pairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}&role=${role}`
      : `${window.location.origin}/cricket.html?room=${roomCode}&role=${role}`
  ) : '';
  
  const wickets = mode === 'duel' ? duelWickets[role] : runsLog.filter(x => x === 'W').length;
  const oversStr = mode === 'duel' ? `${Math.floor(currentBallIndex / 6)}.${currentBallIndex % 6}` : `${Math.floor(balls / 6)}.${balls % 6}`;
  const totalLimit = oversLimit === 'unlimited' ? Infinity : parseInt(oversLimit) * 6;
  const targetScore = gameModeConfig?.target || 0;
  
  const isGameOver = mode !== 'duel' && mode !== 'tutorial' && (
    (mode === 'chase' && (score >= targetScore || balls >= totalLimit)) ||
    (mode === 'survival' && wickets >= 1)
  );
  const didWinChase = mode === 'chase' && score >= targetScore;

  // Track game completion in single player, fetch rank, and autosubmit
  useEffect(() => {
    if (isGameOver) {
      const finishedCount = parseInt(localStorage.getItem('cricket_games_finished') || '0', 10);
      localStorage.setItem('cricket_games_finished', (finishedCount + 1).toString());

      trackEvent('game_finished', {
        mode,
        score,
        balls: balls
      });

      // Notify mobile controller of game over
      if (socket) {
        socket.emit('game-over', {
          score,
          balls,
          fours: runsLog.filter(x => x === 4).length,
          sixes: runsLog.filter(x => x === 6).length
        });
      }

      if (mode === 'survival') {
        const checkHighScoreAndSubmit = async () => {
          const localBestRuns = parseInt(localStorage.getItem('cricket_best_survival_runs') || '0');
          const localBestBalls = parseInt(localStorage.getItem('cricket_best_survival_balls') || '999999');
          
          let playerId = localStorage.getItem('cricket_leaderboard_player_id');
          if (!playerId) {
            playerId = 'pl_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
            localStorage.setItem('cricket_leaderboard_player_id', playerId);
          }

          // 1. Check if new score is higher than local best
          const isNewHigh = localBestRuns === 0 || score > localBestRuns || (score === localBestRuns && balls < localBestBalls);
          if (isNewHigh) {
            setIsNewHighScore(true);
          }
          
          // 2. Always submit score so it registers on the daily leaderboard
          if (score > 0) {
            await submitScore();
          }

          // 2. Fetch current score's rank relative to leaderboard
          if (supabase) {
            try {
              const { count, error: countErr } = await supabase
                .rpc('get_player_rankings', {}, { count: 'exact', head: true })
                .or(`runs.gt.${score},and(runs.eq.${score},balls_faced.lt.${balls})`);
              
              if (countErr) throw countErr;
              setCurrentScoreRank(count !== null ? count + 1 : null);
            } catch (e) {
              console.error("Error fetching score rank via RPC:", e);
            }
          }
        };
        checkHighScoreAndSubmit();
      }
    }
  }, [isGameOver, score, balls]);

  // Track game completion in multiplayer duel
  useEffect(() => {
    if (mode === 'duel' && duelState === 'finished') {
      const finishedCount = parseInt(localStorage.getItem('cricket_games_finished') || '0', 10);
      localStorage.setItem('cricket_games_finished', (finishedCount + 1).toString());

      trackEvent('game_finished', {
        mode: 'duel',
        score: role === 'host' ? duelScores.host : duelScores.guest,
        balls: role === 'host' ? duelBallsProgress.host : duelBallsProgress.guest,
        hostScore: duelScores.host,
        guestScore: duelScores.guest
      });
    }
  }, [duelState]);

  // Lead calculation helper for duel HUD
  const getLeadText = () => {
    const diff = duelScores.host - duelScores.guest;
    if (diff === 0) return 'Scores Tied';
    return diff > 0 ? `Host +${diff}` : `Guest +${Math.abs(diff)}`;
  };

  // Momentum tensions logic
  const getTensionMessage = () => {
    const limit = parseInt(oversLimit) * 6;
    if (currentBallIndex !== limit - 1 || duelState !== 'playing') return '';
    
    // Last ball scenario
    const diff = duelScores.host - duelScores.guest;
    if (role === 'host') {
      if (diff === 0) return 'Need 1 run to win!';
      return diff > 0 ? `Defend the lead of ${diff}!` : `Need ${Math.abs(diff) + 1} to win!`;
    } else {
      if (diff === 0) return 'Need 1 run to win!';
      return diff < 0 ? `Defend the lead of ${Math.abs(diff)}!` : `Need ${diff + 1} to win!`;
    }
  };

  // Determine winner card details
  const getWinnerCard = () => {
    const p1 = duelScores.host;
    const p2 = duelScores.guest;
    if (p1 > p2) return { text: 'Host Wins!', desc: `Host ${p1} - ${p2} Guest` };
    if (p2 > p1) return { text: 'Guest Wins!', desc: `Guest ${p2} - ${p1} Host` };
    return { text: 'Match Drawn', desc: `Both scored ${p1} runs` };
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', backgroundColor: 'var(--ink)', color: '#f1f5f9', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      
      {/* 1. Duel Lobby View */}
      {mode === 'duel' && duelState === 'lobby' && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'var(--cream)', zIndex: 50, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', fontFamily: "'Nunito', sans-serif" }}>
          <div style={{ backgroundColor: '#ffffff', border: '4px solid var(--ink)', borderRadius: '24px', padding: '2.5rem 2rem', boxShadow: '0 12px 0 var(--ink)', maxWidth: '400px', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.5rem', boxSizing: 'border-box' }}>
            <h2 style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '2.2rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0, color: 'var(--ink)', textAlign: 'center', lineHeight: 1 }}>
              BATTING DUEL
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem', width: '100%' }}>
              <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 'bold', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Room Code</span>
              <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '2rem', fontWeight: 900, letterSpacing: '0.15em', color: 'var(--coral)', backgroundColor: 'var(--cream)', border: '2.5px solid var(--ink)', borderRadius: '12px', padding: '8px 16px', boxShadow: '0 4px 0 var(--ink)', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}>
                {roomCode}
              </div>
            </div>

            {/* Players Status Checklist */}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem', fontWeight: 'bold', fontSize: '0.85rem', textTransform: 'uppercase', backgroundColor: 'var(--cream)', padding: '1.25rem', border: '3px solid var(--ink)', boxShadow: '0 4px 0 var(--ink)', borderRadius: '12px', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--ink)' }}>Player 1 (Host):</span>
                <span style={{ color: duelReady.host ? 'var(--green)' : '#94a3b8', fontWeight: 900 }}>
                  {duelReady.host ? 'READY' : 'WAITING'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--ink)' }}>Player 2 (Guest):</span>
                <span style={{ color: duelReady.guest ? 'var(--green)' : '#94a3b8', fontWeight: 900 }}>
                  {duelReady.guest ? 'READY' : 'WAITING'}
                </span>
              </div>
            </div>

            {/* Local Client Readiness triggers */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%' }}>
              <button
                onClick={() => {
                  if (socketRef.current?.connected) {
                    socketRef.current.emit('duel-ready', { role });
                  }
                }}
                style={{ width: '100%', padding: '16px', color: '#ffffff', fontWeight: 900, fontSize: '1rem', textTransform: 'uppercase', letterSpacing: '0.05em', border: '3px solid var(--ink)', boxShadow: '0 6px 0 var(--ink)', borderRadius: '999px', backgroundColor: 'var(--green)', cursor: 'pointer', fontFamily: "'Baloo 2', sans-serif", transition: 'transform 0.1s, box-shadow 0.1s' }}
                onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 0 var(--ink)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 6px 0 var(--ink)'; }}
                onMouseDown={(e) => { e.currentTarget.style.transform = 'translateY(2px)'; e.currentTarget.style.boxShadow = '0 2px 0 var(--ink)'; }}
                onMouseUp={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 0 var(--ink)'; }}
              >
                {duelReady[role] ? 'YOU ARE READY' : 'READY UP'}
              </button>

              <button
                onClick={onBackToMenu}
                style={{ width: '100%', padding: '12px', color: 'var(--ink)', fontWeight: 900, fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em', border: '3px solid var(--ink)', boxShadow: '0 4px 0 var(--ink)', borderRadius: '999px', backgroundColor: '#ffffff', cursor: 'pointer', fontFamily: "'Baloo 2', sans-serif", transition: 'transform 0.1s, box-shadow 0.1s' }}
                onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)'; }}
                onMouseDown={(e) => { e.currentTarget.style.transform = 'translateY(2px)'; e.currentTarget.style.boxShadow = '0 1px 0 var(--ink)'; }}
                onMouseUp={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)'; }}
              >
                Leave Lobby
              </button>
            </div>

            {/* Pairing Widget inside Lobby */}
            {!controllerConnected && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', paddingTop: '1.25rem', borderTop: '2px dashed rgba(45,36,64,0.15)', width: '100%', marginTop: '0.5rem' }}>
                <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 'bold', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em' }}>PAIR CONTROLLER PHONE</span>
                <div className="swing-qr-glow-frame" style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', backgroundColor: '#000000', padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <QRCodeCanvas value={pairingUrl} size={120} bgColor="#000000" fgColor="#ffffff" />
                </div>
              </div>
            )}
          </div>
        </div>
      )}



      {/* Disconnection Warning Overlay */}
      {status === 'controller-disconnected' && mode !== 'duel' && (
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
          backdropFilter: 'blur(6px)',
          zIndex: 9999,
          display: 'flex', justifyContent: 'center', alignItems: 'center',
          padding: '24px', boxSizing: 'border-box'
        }}>
          <div style={{
            backgroundColor: 'var(--cream)',
            color: 'var(--ink)',
            maxWidth: '380px', width: '90%',
            padding: '32px 28px 28px 28px',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: '16px', textAlign: 'center',
          }}>
            <h2 style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.8rem', color: 'var(--coral)', margin: 0, lineHeight: 1 }}>
              CONNECTION LOST
            </h2>
            <p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.85rem', fontWeight: '600', color: 'var(--ink)', margin: 0, lineHeight: 1.5, opacity: 0.8 }}>
              The phone controller was disconnected. Check the app is still open or scan the QR code to pair again.
            </p>

            {/* QR Code — white bg, black code */}
            <div style={{ backgroundColor: '#ffffff', padding: '12px', display: 'inline-flex' }}>
              <QRCodeCanvas value={pairingUrl} size={150} bgColor="#ffffff" fgColor="#000000" />
            </div>

            {roomCode && (
              <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '0.9rem', color: 'var(--ink)', letterSpacing: '0.04em' }}>
                ROOM CODE: <span style={{ color: 'var(--purple)', fontSize: '1.2rem' }}>{roomCode}</span>
              </div>
            )}

            <button
              onClick={() => {
                setControlMode('mouse');
                const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
                if (localGame) localGame.setControlMode('mouse');
                setStatus('playing');
                setStatusMsg('Desktop Mouse control active!');
              }}
              className="neo-btn neo-btn-green"
              style={{ width: '100%', padding: '14px 20px', fontFamily: "'Bungee', sans-serif", fontSize: '0.85rem', letterSpacing: '0.04em' }}
            >
              SWITCH TO MOUSE CONTROL INSTEAD
            </button>
          </div>
        </div>
      )}

      {/* 2. Main Arena View */}
      {(status === 'playing' || status === 'controller-disconnected') && duelState === 'playing' && (
        <div className="w-full h-full absolute inset-0 z-0 flex flex-col">
          
          {/* Top-middle Overs Display for Duel Mode */}
          {mode === 'duel' && (
            <div className="absolute top-0 left-1/2 -translate-x-1/2 z-40 px-6 py-2 border-b-4 border-x-4 border-black shadow-[4px_4px_0px_var(--ink)] flex flex-col items-center pointer-events-none" style={{ backgroundColor: 'var(--purple)', color: 'white', borderBottomLeftRadius: '16px', borderBottomRightRadius: '16px' }}>
              <span className="text-[10px] font-black tracking-widest text-slate-300 uppercase">BALL</span>
              <div className="text-2xl font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                {currentBallIndex + 1} <span className="opacity-60 mx-1">/</span> {parseInt(oversLimit) * 6}
              </div>
            </div>
          )}

          {/* Dual Split Screen canvases for duel mode */}
          {mode === 'duel' ? (
            <div className="w-full h-full flex flex-row items-stretch overflow-hidden relative">
              {/* LEFT = Local player (always YOU) */}
              <div className="relative flex-1 border-r-4 border-black h-full bg-slate-900">
                <div ref={gameLeftContainerRef} className="w-full h-full absolute inset-0 z-0" />
                {/* Local score feedback banner */}
                {(role === 'host' ? hostFeedback : guestFeedback) && (
                  <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 font-black text-6xl uppercase animate-bounce text-yellow-400 drop-shadow-[4px_4px_0px_rgba(0,0,0,1)] font-mono" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {role === 'host' ? hostFeedback : guestFeedback}
                  </div>
                )}
                <div className="absolute bottom-20 left-4 z-20 bg-emerald-900/90 border-2 border-emerald-400 px-4 py-2 rounded font-black text-xs uppercase text-emerald-300">
                  {playerName} (YOU) — LOCAL
                </div>
                {/* Debug toggle button */}
                {mode === 'duel' && (
                  <button
                    onClick={() => setShowDuelDebug(p => !p)}
                    className="absolute top-3 left-3 z-30 bg-black/70 border border-slate-500 text-slate-300 text-[9px] font-mono px-2 py-1 rounded hover:bg-black"
                  >
                    {showDuelDebug ? 'HIDE DBG' : 'DBG'}
                  </button>
                )}
              </div>

              {/* RIGHT = Opponent replica (visual only) */}
              <div className="relative flex-1 h-full bg-slate-900">
                <div ref={gameRightContainerRef} className="w-full h-full absolute inset-0 z-0" />
                {/* Opponent score feedback banner */}
                {(role === 'host' ? guestFeedback : hostFeedback) && (
                  <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 font-black text-6xl uppercase animate-bounce text-yellow-400 drop-shadow-[4px_4px_0px_rgba(0,0,0,1)] font-mono" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {role === 'host' ? guestFeedback : hostFeedback}
                  </div>
                )}
                <div className="absolute bottom-20 right-4 z-20 bg-slate-900/90 border-2 border-slate-500 px-4 py-2 rounded font-black text-xs uppercase text-slate-400">
                  OPPONENT — REPLICA
                </div>
              </div>

              {/* Tension overlay message */}
              {getTensionMessage() && (
                <div className="absolute top-2/3 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 bg-rose-600/90 text-white border-4 border-black font-black uppercase text-xl px-6 py-3 shadow-[6px_6px_0px_var(--ink)] animate-pulse">
                  {getTensionMessage()}
                </div>
              )}

              {/* Sync Countdown indicator */}
              {countdown > 0 && (
                <div className="absolute inset-0 z-40 bg-black/40 backdrop-blur-xs flex items-center justify-center text-white flex-col gap-4 font-black">
                  <span className="text-lg tracking-widest text-slate-300 uppercase">BALL {currentBallIndex + 1} RELEASE IN</span>
                  <span className="text-8xl animate-ping" style={{ fontFamily: "'Baloo 2', sans-serif" }}>{countdown}</span>
                </div>
              )}
              {/* Waiting for bowl overlay — appears between balls */}
              {waitingForBowl && countdown === 0 && (
                <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm">
                  <div className="flex flex-col items-center gap-4 p-8 border-4 border-black bg-white text-black shadow-[8px_8px_0px_black] max-w-xs w-full" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
                    <div className="text-xl font-black uppercase tracking-tight">READY TO BOWL?</div>
                    <p className="text-xs font-bold text-center text-slate-600">Both players must press the <strong>BOWL</strong> button on their phone controller</p>
                    <div className="w-full flex flex-col gap-2 text-xs font-black uppercase">
                      <div className="flex justify-between items-center border-2 border-black px-4 py-2">
                        <span>HOST</span>
                        <span className={duelBowlReady.host ? 'text-emerald-600' : 'text-slate-400'}>
                          {duelBowlReady.host ? 'READY' : 'WAITING'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center border-2 border-black px-4 py-2">
                        <span>GUEST</span>
                        <span className={duelBowlReady.guest ? 'text-emerald-600' : 'text-slate-400'}>
                          {duelBowlReady.guest ? 'READY' : 'WAITING'}
                        </span>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-500 font-bold text-center">Ball will pitch automatically when both players are ready</div>
                  </div>
                </div>
              )}

              {/* Duel Debug Overlay */}
              {showDuelDebug && (
                <div className="absolute top-10 left-3 z-50 bg-black/90 border border-slate-600 text-slate-200 font-mono text-[10px] p-3 rounded min-w-[180px] pointer-events-none" style={{ lineHeight: '1.7' }}>
                  <div className="text-yellow-400 font-bold mb-1 text-[11px]">LOCAL (YOU)</div>
                  <div>FPS: <span className="text-green-400">{fps}</span></div>
                  <div>PACKET RATE: <span className="text-green-400">{packetHz} hz</span></div>
                  <div>RTT: <span className="text-green-400">{ping} ms</span></div>
                  <div>WebRTC: <span className="text-green-400">{webrtcPing} ms</span></div>
                  <div className="text-blue-400 font-bold mt-2 mb-1 text-[11px]">REPLICA (OPPONENT)</div>
                  <div>NET FPS: <span className="text-blue-300">{replicaNetFps}</span></div>
                  <div>INTERP DELAY: <span className="text-blue-300">100 ms</span></div>
                  <div>BUFFER: <span className="text-blue-300">{replicaBufferLength} frames</span></div>
                </div>
              )}
            </div>
          ) : (
            /* Standard Single Player canvas */
             <div ref={gameContainerRef} className="w-full h-full absolute inset-0 z-0" />
          )}

          {mode === 'calibration' && (
            <div style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: '100%',
              zIndex: 20,
              pointerEvents: 'auto',
              boxSizing: 'border-box',
              fontFamily: "'Space Grotesk', sans-serif",
              backgroundColor: '#f1f5f9',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              padding: '2vh 2vw',
              gap: 'clamp(16px, 4vh, 40px)',
              overflow: 'hidden'
            }}>
              {/* Header Box */}
              <div style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                maxWidth: '1080px'
              }}>
                {/* Video Tutorial Button */}
                <a
                  href="https://youtube.com/shorts/utl7XBQZCWg?feature=share"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    position: 'absolute',
                    left: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '6px 16px',
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    border: '3px solid #1e1b4b',
                    boxShadow: '0 4px 0 #1e1b4b',
                    borderRadius: '12px',
                    fontWeight: 900,
                    fontSize: 'clamp(0.75rem, 1.8vh, 0.9rem)',
                    textDecoration: 'none',
                    fontFamily: "'Space Grotesk', sans-serif",
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    cursor: 'pointer',
                    zIndex: 100,
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 6px 0 #1e1b4b';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 0 #1e1b4b';
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'translateY(2px)';
                    e.currentTarget.style.boxShadow = '0 2px 0 #1e1b4b';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 6px 0 #1e1b4b';
                  }}
                >
                  <span style={{ fontSize: '1.1em' }}>▶</span> Video Tutorial
                </a>

                <div style={{ border: '3.5px solid #1e1b4b', boxShadow: '0 4px 0 #1e1b4b', backgroundColor: '#1e1b4b', borderRadius: '10px', margin: '0 auto', padding: '6px 24px', display: 'inline-block' }}>
                  <h1 style={{ color: '#ffffff', fontSize: 'clamp(1.1rem, 3.2vh, 1.4rem)', fontWeight: 900, margin: 0, fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '0.05em', textAlign: 'center' }}>CALIBRATION GUIDE</h1>
                </div>
              </div>

              {/* Steps Container */}
              <div style={{
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'stretch',
                gap: 'clamp(16px, 3vw, 36px)',
                width: '100%',
                maxWidth: '1080px',
                padding: '0'
              }}>
                {/* Step 1 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '16px 20px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    position: 'relative'
                  }}>
                    <span style={{ fontSize: 'clamp(0.7rem, 1.8vh, 0.78rem)', fontWeight: '900', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: '2px' }}>
                      Pair Controller
                    </span>

                    {!controllerConnected ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                        <div style={{
                          border: '3px solid #1e1b4b',
                          borderRadius: '12px',
                          backgroundColor: '#ffffff',
                          padding: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 3px 0px #cbd5e1'
                        }}>
                          <QRCodeCanvas value={pairingUrl} size={80} bgColor="#ffffff" fgColor="#000000" />
                        </div>
                        <p style={{ fontSize: 'clamp(0.7rem, 1.6vh, 0.8rem)', fontWeight: '700', color: '#475569', margin: 0, lineHeight: '1.2' }}>
                          Scan to connect phone
                        </p>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                        <div style={{
                          width: '44px',
                          height: '44px',
                          backgroundColor: '#22c55e',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: '3px solid #1e1b4b',
                          boxShadow: '0 3px 0px #166534',
                          color: '#ffffff',
                          fontWeight: 'bold',
                          fontSize: '1.4rem'
                        }}>✓</div>
                        <span style={{ fontSize: '0.85rem', fontWeight: '900', color: '#22c55e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          Phone Paired
                        </span>
                      </div>
                    )}

                    {roomCode && (
                      <div style={{ borderTop: '2px dotted #cbd5e1', paddingTop: '8px', width: '100%', boxSizing: 'border-box', marginBottom: '2px' }}>
                        <span style={{ fontSize: 'clamp(0.6rem, 1.4vh, 0.65rem)', fontWeight: '800', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          Room Code
                        </span>
                        <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'clamp(1.1rem, 2.8vh, 1.4rem)', fontWeight: '900', color: '#ef4444', marginTop: '1px', letterSpacing: '1.5px' }}>
                          {roomCode}
                        </div>
                      </div>
                    )}
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 1</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Scan the QR code (or type the room code) to link your phone.
                  </p>
                </div>

                {/* Step 2 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '8px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
                  }}>
                    <img src="/calibration_step2.png" alt="Step 2 Position" style={{ height: '95%', width: 'auto', display: 'block', objectFit: 'contain' }} />
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 2</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Hold your phone like the picture and tap calibrate. <span style={{ color: '#94a3b8', fontSize: 'clamp(0.78rem, 1.9vh, 0.88rem)', fontWeight: '600', display: 'block', marginTop: '4px' }}>(You have to calibrate in this position only)</span><span style={{ color: '#ef4444', fontSize: 'clamp(0.95rem, 2.4vh, 1.15rem)', fontWeight: '800', display: 'block', marginTop: '6px' }}>(Do this again in-game if the tracking ever feels weird).</span>
                  </p>
                </div>

                {/* Step 3 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '8px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
                  }}>
                    <img src="/calibration_step3.png" alt="Step 3 Grip" style={{ height: '95%', width: 'auto', display: 'block', objectFit: 'contain', filter: 'brightness(1.25)' }} />
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 3</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Grip it like a cricket bat and swing away.
                    <span style={{ display: 'block', fontSize: 'clamp(0.68rem, 1.7vh, 0.76rem)', color: '#64748b', fontWeight: '600', marginTop: '4px', lineHeight: '1.3' }}>
                      <strong style={{ color: '#e11d48' }}>WARNING:</strong> nicking a ball straight to slips might cause unwanted frustration. please do not launch your phone through the screen. i cannot afford to buy you a new monitor ;)
                    </span>
                  </p>
                </div>
              </div>

              {/* Bottom Actions */}
              <div style={{
                display: 'flex',
                justifyContent: 'center',
                width: '100%',
                zIndex: 100
              }}>
                <button
                  onClick={onBackToMenu}
                  className="hover-btn-pulse"
                  style={{
                    padding: 'clamp(8px, 2vh, 14px) clamp(24px, 5vw, 44px)',
                    fontWeight: 900,
                    textTransform: 'uppercase',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 6px 0px #1e1b4b',
                    backgroundColor: '#fbbf24',
                    color: '#1a2235',
                    fontSize: 'clamp(0.85rem, 2.2vh, 1.05rem)',
                    fontFamily: "'Space Grotesk', sans-serif",
                    borderRadius: '16px',
                    letterSpacing: '0.05em',
                    cursor: 'pointer',
                    outline: 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  BACK TO MENU
                </button>
              </div>

              {/* Calibration Success Banner overlay */}
              {calibratedSuccess && (
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  backgroundColor: 'rgba(0, 0, 0, 0.6)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'auto',
                  zIndex: 200
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    padding: '24px',
                    textAlign: 'center',
                    boxShadow: '0 8px 0px #1e1b4b',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px',
                    borderRadius: '20px',
                    color: '#1e293b',
                    width: '300px'
                  }}>
                    <div style={{
                      width: '48px',
                      height: '48px',
                      backgroundColor: '#22c55e',
                      color: '#ffffff',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '1.25rem',
                      border: '3px solid #1e1b4b',
                      boxShadow: '0 4px 0px #166534'
                    }}>✓</div>
                    <h2 style={{ fontSize: '1.5rem', fontWeight: 900, textTransform: 'uppercase', margin: 0, fontFamily: "'Space Grotesk', sans-serif", color: '#1e1b4b' }}>Calibrated!</h2>
                    <p style={{ fontSize: '0.8rem', fontWeight: 'bold', opacity: 0.8, margin: 0, color: '#475569' }}>Phone aligned and synced with the digital bat stance.</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Right panel for practice Nets */}
          {mode === 'practice' && (
            <div className="absolute right-6 z-10 pointer-events-auto flex flex-col gap-4" style={{ width: '280px', top: '24px', bottom: '24px', height: 'calc(100% - 48px)' }}>
              
              {/* Options Card */}
              <div 
                className="flex-1 flex flex-col gap-4 overflow-y-auto no-scrollbar" 
                style={{ 
                  padding: '24px 20px', 
                  minHeight: 0,
                  backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
                  color: isDarkMode ? '#ffffff' : 'var(--ink)',
                  fontFamily: "'Space Grotesk', sans-serif",
                  borderRadius: '0px',
                  border: 'none',
                  boxShadow: 'none'
                }}
              >
                <div 
                  className="settings-modal-header" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    backgroundColor: 'transparent',
                    borderBottom: 'none',
                    color: isDarkMode ? '#ffffff' : 'var(--ink)',
                    fontFamily: "'Bungee', cursive",
                    fontWeight: 900,
                    textTransform: 'uppercase',
                    padding: 0,
                    marginBottom: 'calc(var(--settings-gap) * 0.4)'
                  }}
                >
                  <span style={{ fontSize: 'var(--settings-title-size)', letterSpacing: '0.05em' }}>Nets Options</span>
                </div>

                <button 
                  onClick={() => { if (onBackToMenu) onBackToMenu(); else window.location.reload(); }} 
                  className="settings-btn-action settings-btn-danger w-full text-center"
                  style={{ 
                    padding: '12px 16px',
                    fontSize: 'var(--settings-exit-size)',
                    fontFamily: "'Bungee', cursive",
                    backgroundColor: 'var(--coral)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '0px',
                    boxShadow: 'none',
                    cursor: 'pointer',
                    textTransform: 'uppercase',
                    width: '100%',
                    display: 'block',
                    marginBottom: '10px',
                    transition: 'transform 0.1s'
                  }}
                >
                  Exit
                </button>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '0px',
                  padding: 0,
                  marginBottom: 0
                }}>
                  <label className="flex items-center justify-between cursor-pointer select-none" style={{ margin: 0, width: '100%' }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Random Delivery</span>
                    <input 
                      type="checkbox" 
                      checked={isRandomized} 
                      onChange={(e) => setIsRandomized(e.target.checked)} 
                      className="accent-[var(--purple)] cursor-pointer" 
                      style={{ width: 'var(--settings-checkbox-size)', height: 'var(--settings-checkbox-size)', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '0px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Speed</span>
                    <span className="font-black text-xs font-mono" style={{ color: 'var(--purple)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-value-size)' }}>{sliderSpeed} KM/H</span>
                  </div>
                  <input 
                    type="range" 
                    min="70" 
                    max="155" 
                    step="1" 
                    value={sliderSpeed} 
                    disabled={isRandomized} 
                    onChange={(e) => setSliderSpeed(parseInt(e.target.value))} 
                    className="gamey-slider mt-2" 
                  />
                </div>
                
                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '0px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Length</span>
                  <select 
                    value={deliveryLength} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryLength(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '0px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="yorker" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Yorker</option>
                    <option value="full" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Full Length</option>
                    <option value="good" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Good Length</option>
                    <option value="short" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Short Ball</option>
                    <option value="bouncer" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Bouncer</option>
                  </select>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '0px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Line</span>
                  <select 
                    value={deliveryLine} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryLine(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '0px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="outside-off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outside Off</option>
                    <option value="off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off Stump</option>
                    <option value="middle" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Middle Stump</option>
                    <option value="leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg Stump</option>
                    <option value="outside-leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outside Leg</option>
                  </select>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '0px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Spin/Cut</span>
                  <select 
                    value={deliveryMovement} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryMovement(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '0px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="none" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Straight</option>
                    <option value="inswing" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Inswing</option>
                    <option value="outswing" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outswing</option>
                    <option value="seam-off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off-Cutter</option>
                    <option value="seam-leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg-Cutter</option>
                    <option value="off-spin" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off-Spin</option>
                    <option value="leg-spin" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg-Spin</option>
                  </select>
                </div>
              </div>

              {/* Pitch Ball Button at bottom of Sidebar */}
              <button
                onClick={triggerBowlSingle}
                className="transition hover:opacity-90 active:translate-y-[1px] flex items-center justify-center gap-1"
                style={{ 
                  backgroundColor: 'var(--green)', 
                  color: '#ffffff', 
                  padding: '14px 16px', 
                  fontSize: '1.1rem', 
                  fontFamily: "'Space Grotesk', sans-serif", 
                  fontWeight: 900,
                  letterSpacing: '0.04em', 
                  width: '100%', 
                  border: 'none', 
                  borderRadius: '0px', 
                  boxShadow: 'none', 
                  cursor: 'pointer', 
                  flexShrink: 0,
                  textTransform: 'uppercase'
                }}
              >
                PITCH BALL (SPACE)
              </button>
            </div>
          )}

          {/* TV Broadcaster HUD Scoreboard */}
          {mode !== 'practice' && mode !== 'calibration' && (!isGameOver || mode === 'tutorial') && !(mode === 'duel' && duelState === 'finished') && (mode !== 'tutorial' || tutorialScene === 3 || tutorialScene === 5) && (
            <div className="absolute inset-x-0 bottom-0 z-20 pointer-events-auto p-4 flex items-center justify-between gap-4 w-full" style={{ fontFamily: "'Nunito', sans-serif" }}>
              
              {mode === 'duel' ? (
                /* DUEL MULTIPLAYER HUD - Split Scorecards */
                <div className="w-full flex justify-between px-8" style={{ pointerEvents: 'none' }}>
                  {/* Host Scorecard (Left) */}
                  <div className="flex items-stretch border-3 border-black shadow-[4px_4px_0px_var(--ink)] overflow-hidden pointer-events-auto" style={{ height: '64px', minWidth: '350px' }}>
                    <div className="flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'var(--ink)', width: '100px', flexShrink: 0 }}>
                      <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '1.75rem', fontWeight: 900, lineHeight: 1 }}>
                        {duelScores.host}<span className="opacity-60 mx-1">/</span>{duelWickets.host}
                      </div>
                    </div>
                    <div className="flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: '#334155' }}>
                      <div className="flex items-baseline justify-between h-[28px]">
                        <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                          HOST
                        </div>
                        <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                          {duelScores.host} <span className="text-xs text-slate-400 font-normal">({duelBallsProgress.host})</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between h-[20px]">
                        <div className="text-[10px] font-black tracking-wider text-slate-300">
                          {role === 'host' ? 'YOU (LOCAL)' : 'OPPONENT'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col justify-between py-2 px-4 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '80px' }}>
                      <div className="flex items-baseline justify-center h-[28px]">
                        <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                          {duelBallsProgress.host > 0 ? ((duelScores.host / duelBallsProgress.host) * 6).toFixed(2) : '0.00'}
                        </div>
                      </div>
                      <div className="flex items-center justify-center h-[20px]">
                        <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>RUN RATE</div>
                      </div>
                    </div>
                  </div>

                  {/* Guest Scorecard (Right) */}
                  <div className="flex items-stretch border-3 border-black shadow-[4px_4px_0px_var(--ink)] overflow-hidden pointer-events-auto" style={{ height: '64px', minWidth: '350px' }}>
                    <div className="flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'var(--ink)', width: '100px', flexShrink: 0 }}>
                      <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '1.75rem', fontWeight: 900, lineHeight: 1 }}>
                        {duelScores.guest}<span className="opacity-60 mx-1">/</span>{duelWickets.guest}
                      </div>
                    </div>
                    <div className="flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: '#334155' }}>
                      <div className="flex items-baseline justify-between h-[28px]">
                        <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                          GUEST
                        </div>
                        <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                          {duelScores.guest} <span className="text-xs text-slate-400 font-normal">({duelBallsProgress.guest})</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between h-[20px]">
                        <div className="text-[10px] font-black tracking-wider text-slate-300">
                          {role === 'guest' ? 'YOU (LOCAL)' : 'OPPONENT'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col justify-between py-2 px-4 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '80px' }}>
                      <div className="flex items-baseline justify-center h-[28px]">
                        <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                          {duelBallsProgress.guest > 0 ? ((duelScores.guest / duelBallsProgress.guest) * 6).toFixed(2) : '0.00'}
                        </div>
                      </div>
                      <div className="flex items-center justify-center h-[20px]">
                        <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>RUN RATE</div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* SINGLE PLAYER HUD */
                <div className="flex-1 flex items-stretch border-3 border-black shadow-[4px_4px_0px_var(--ink)] overflow-hidden" style={{ height: '64px', backdropFilter: 'blur(8px)', borderRadius: '8px' }}>
                  <div className="flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'rgba(29, 27, 36, 0.75)', width: '130px', minWidth: '130px', flexShrink: 0 }}>
                    <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '2rem', fontWeight: 900, lineHeight: 1 }}>
                      {score}<span className="opacity-60 mx-2">/</span>{wickets}
                    </div>
                  </div>
                  <div className="flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: 'rgba(51, 65, 85, 0.75)' }}>
                    <div className="flex items-baseline justify-between h-[28px]">
                      <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                        {playerName || 'GUEST'}
                      </div>
                      <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        {score} <span className="text-xs text-slate-400 font-normal" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between h-[20px]">
                      <div className="text-[9px] font-black tracking-wider flex items-center gap-1" style={{ color: 'var(--cream)' }}>
                        {runsLog.length === 0 ? (
                          <span>WAITING BALL</span>
                        ) : (
                          <div style={{ display: 'flex', gap: '4px', items: 'center' }}>
                            {runsLog.slice(-6).map((run, idx) => (
                              <span key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', minWidth: '20px', minHeight: '20px', borderRadius: '4px', border: '2px solid var(--ink)', backgroundColor: run === 6 ? 'rgba(124, 58, 237, 0.85)' : run === 4 ? 'rgba(14, 165, 233, 0.85)' : run === 'W' ? 'rgba(244, 63, 94, 0.85)' : 'rgba(255, 255, 255, 0.95)', color: run === 'W' || run === 6 ? '#ffffff' : 'var(--ink)', fontFamily: "'Baloo 2', sans-serif", fontSize: '12px', fontWeight: '800', lineHeight: 1, boxSizing: 'border-box' }}>
                                {run}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="text-[8px] font-bold text-slate-400 font-mono">
                        4s: {runsLog.filter(x => x === 4).length} | 6s: {runsLog.filter(x => x === 6).length}
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 flex flex-col justify-between py-2 px-4 text-left border-l-2 border-black" style={{ backgroundColor: 'rgba(253, 246, 226, 0.85)', color: 'var(--ink)' }}>
                    <div className="flex items-baseline justify-between h-[28px]">
                      <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                        {activeBowler.name}
                      </div>
                      <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        0-{score}
                      </div>
                    </div>
                    <div className="flex items-center justify-between h-[20px]">
                      <div className="text-[8px] font-black uppercase tracking-wider text-slate-500">
                        {activeBowler.type}
                      </div>
                      <div className="text-[8px] font-bold text-slate-500 font-mono">
                        Overs: {oversStr}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'rgba(79, 70, 229, 0.8)', minWidth: '110px' }}>
                    <div className="flex items-baseline justify-center h-[28px]">
                      <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        {balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}
                      </div>
                    </div>
                    <div className="flex items-center justify-center h-[20px]">
                      <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>RUN RATE</div>
                    </div>
                  </div>
                  <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'rgba(79, 70, 229, 0.8)', minWidth: '100px' }}>
                    <div className="flex items-baseline justify-center h-[28px]">
                      <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>{oversStr}</div>
                    </div>
                    <div className="flex items-center justify-center h-[20px]">
                      <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>OVERS</div>
                    </div>
                  </div>
                </div>
              )}

              {mode !== 'duel' && (
                <button
                  onClick={triggerBowlSingle}
                  className="px-2 py-3 flex items-center justify-center gap-1 font-black uppercase transition"
                  style={{ backgroundColor: 'var(--green)', color: '#fff', fontSize: '0.85rem', width: '150px', height: '64px', borderRadius: '0px', border: 'none', boxShadow: 'none', cursor: 'pointer', flexShrink: 0, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900 }}
                >
                  PITCH BALL (SPACE)
                </button>
              )}
            </div>
          )}



          {/* DUEL RESULTS SCREEN OVERLAY */}
          {mode === 'duel' && duelState === 'finished' && (
            <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center z-50 pointer-events-auto p-4">
              <div className="border-4 border-black p-8 max-w-sm w-full text-center shadow-[8px_8px_0px_var(--ink)] flex flex-col gap-6" style={{ backgroundColor: 'var(--cream)', color: 'var(--ink)', fontFamily: "'Space Grotesk', sans-serif" }}>
                <div>
                  <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white bg-indigo-600">
                    DUEL COMPLETE
                  </span>
                  <h2 className="text-3xl font-black uppercase tracking-tight text-[var(--ink)] mt-3" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {getWinnerCard().text}
                  </h2>
                  <p className="text-sm font-black text-slate-700 mt-1">{getWinnerCard().desc}</p>
                </div>
                
                {/* Score Stats breakdown */}
                <div className="border-3 border-black p-4 text-left text-xs font-bold flex flex-col gap-3 shadow-[4px_4px_0px_var(--ink)]" style={{ backgroundColor: '#ffffff', color: 'var(--ink)' }}>
                  <div className="flex justify-between items-center border-b border-black/10 pb-1.5 font-black text-slate-700">
                    <span>STAT</span>
                    <span>HOST</span>
                    <span>GUEST</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-black/10 pb-1">
                    <span className="text-slate-500">Score:</span>
                    <span className="font-black">{duelScores.host} / {duelWickets.host}</span>
                    <span className="font-black">{duelScores.guest} / {duelWickets.guest}</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-black/10 pb-1">
                    <span className="text-slate-500">Balls:</span>
                    <span>{duelBallsProgress.host}</span>
                    <span>{duelBallsProgress.guest}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Strike Rate:</span>
                    <span>{duelBallsProgress.host > 0 ? ((duelScores.host / duelBallsProgress.host) * 100).toFixed(1) : '0'}</span>
                    <span>{duelBallsProgress.guest > 0 ? ((duelScores.guest / duelBallsProgress.guest) * 100).toFixed(1) : '0'}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-3 mt-2">
                  <button onClick={resetGame} className="w-full py-3 text-white font-black text-sm uppercase tracking-wider border-3 border-black shadow-[4px_4px_0px_var(--ink)]" style={{ backgroundColor: 'var(--green)' }}>Rematch</button>
                  <button onClick={onBackToMenu} className="w-full py-3 bg-white hover:bg-slate-100 text-[var(--ink)] font-black text-sm uppercase tracking-wider border-3 border-black shadow-[4px_4px_0px_var(--ink)]">New Duel</button>
                </div>
              </div>
            </div>
          )}

          {/* CUSTOM TUTORIAL HUD OVERLAYS */}
          {mode === 'tutorial' && (
            <div style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 100,
              fontFamily: "'Space Grotesk', sans-serif"
            }}>
              
              {/* Skip Buttons (top-left, clickable) */}
              <div style={{
                position: 'absolute',
                top: '24px',
                left: '24px',
                display: 'flex',
                gap: '12px',
                pointerEvents: 'auto'
              }}>
                <button
                  onClick={() => {
                    if (tutorialScene === 1) setTutorialScene(2);
                    else if (tutorialScene === 2) setTutorialScene(3);
                    else if (tutorialScene === 3) setTutorialScene(5);
                    else if (tutorialScene === 5) setTutorialComplete(true);
                  }}
                  className="neo-btn neo-btn-white px-4 py-2 text-xs"
                >
                  Skip
                </button>
                <button
                  onClick={onBackToMenu}
                  className="neo-btn neo-btn-rose px-4 py-2 text-xs"
                >
                  Exit Tutorial
                </button>
              </div>

              {/* Main Tutorial HUD Card */}
              {!tutorialComplete && !hideTutorialDialog && (
                <div style={{
                  position: 'absolute',
                  top: '50%',
                  left: tutorialScene === 1 ? '50%' : '40px',
                  transform: tutorialScene === 1 ? 'translate(-50%, -50%)' : 'translateY(-50%)',
                  width: '90%',
                  maxWidth: '450px',
                  backgroundColor: 'rgba(30, 27, 75, 0.85)',
                  backdropFilter: 'blur(10px)',
                  border: '3px solid #f1f5f9',
                  borderRadius: '20px',
                  padding: '24px',
                  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.4)',
                  color: '#ffffff',
                  textAlign: 'center',
                  pointerEvents: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  boxSizing: 'border-box'
                }}>
                  {/* Scene Header */}
                  <div style={{
                    fontSize: '0.8rem',
                    fontWeight: '900',
                    color: '#fbbf24',
                    textTransform: 'uppercase',
                    letterSpacing: '0.15em',
                    margin: 0
                  }}>
                    {tutorialScene === 1 && "HOLD YOUR BAT"}
                    {tutorialScene === 2 && "FIRST HIT"}
                    {tutorialScene === 3 && "MOVING BALL"}
                    {tutorialScene === 5 && "REAL GAME CHALLENGE"}
                  </div>

                  {/* Main Instruction */}
                  <h2 style={{
                    fontSize: '1.4rem',
                    fontWeight: '900',
                    margin: 0,
                    lineHeight: '1.3'
                  }}>
                    {tutorialScene === 1 && "Hold your phone like a cricket bat"}
                    {tutorialScene === 2 && "Prepare to swing"}
                    {tutorialScene === 3 && "Hit 3 moving deliveries"}
                    {tutorialScene === 5 && "Score as many runs as possible!"}
                  </h2>

                  {/* Body Text */}
                  <p style={{
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#cbd5e1',
                    margin: 0,
                    lineHeight: '1.4'
                  }}>
                    {tutorialScene === 1 && (tutorialAdvanceReady ? "Stance calibrated successfully!" : "Click calibrate to center your stance. (Follow calibration guide)")}
                    {tutorialScene === 2 && (tutorialAdvanceReady ? "Great shot! You successfully hit the ball." : "Press pitch ball to receive the delivery. Hit it hard!")}
                    {tutorialScene === 3 && (tutorialAdvanceReady ? "Nice job! You hit all 3 deliveries successfully." : "Practice your timing against moving deliveries.")}
                    {tutorialScene === 5 && "You have 1 over to score as many runs as possible. Good luck!"}
                  </p>

                  {/* Progress / Actions */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    {tutorialScene === 1 && !tutorialAdvanceReady && (
                      <button
                        onClick={handleTutorialCalibrate}
                        style={{
                          backgroundColor: '#fbbf24',
                          color: '#0f172a',
                          border: '2px solid #0f172a',
                          borderRadius: '12px',
                          padding: '12px 24px',
                          fontWeight: '900',
                          fontSize: '1rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          boxShadow: '0 4px 0 #0f172a',
                          width: '100%'
                        }}
                      >
                        Calibrate
                      </button>
                    )}

                    {tutorialScene === 2 && ballFrozenOnScreen && (
                      <div className="animate-pulse" style={{
                        fontSize: '1.8rem',
                        fontWeight: '900',
                        color: '#ef4444',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em'
                      }}>
                        SWING NOW!
                      </div>
                    )}

                    {tutorialScene === 3 && (
                      <div style={{
                        display: 'flex',
                        justifyContent: 'center',
                        gap: '16px',
                        margin: '8px 0 16px 0'
                      }}>
                        {[1, 2, 3].map((num) => {
                          const isHit = tutorialHits >= num;
                          return (
                            <div
                              key={num}
                              style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                backgroundColor: isHit ? '#dc2626' : '#64748b',
                                border: '2px solid #000000',
                                boxShadow: isHit ? '0 4px 0px rgba(0, 0, 0, 0.4)' : 'none',
                                position: 'relative',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'background-color 0.3s, transform 0.3s',
                                transform: isHit ? 'scale(1.1)' : 'scale(1.0)',
                              }}
                            >
                              <div style={{
                                position: 'absolute',
                                width: '100%',
                                height: '2px',
                                backgroundColor: isHit ? '#ffffff' : 'rgba(255, 255, 255, 0.4)',
                                transform: 'rotate(45deg)'
                              }} />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {tutorialAdvanceReady ? (
                      <button
                        onClick={advanceTutorialScene}
                        style={{
                          backgroundColor: '#22c55e',
                          color: '#ffffff',
                          border: '2px solid #0f172a',
                          borderRadius: '12px',
                          padding: '12px 24px',
                          fontWeight: '900',
                          fontSize: '1rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          boxShadow: '0 4px 0 #0f172a',
                          width: '100%'
                        }}
                      >
                        Press PITCH BALL to continue
                      </button>
                    ) : (
                      tutorialScene !== 1 && (!gameRef.current || !gameRef.current.ballInFlight) && (
                        <div style={{ width: '100%' }}>
                          <div style={{
                            backgroundColor: 'rgba(255, 255, 255, 0.1)',
                            borderRadius: '8px',
                            padding: '8px 12px',
                            fontSize: '0.8rem',
                            fontWeight: '700',
                            color: '#f8fafc',
                            lineHeight: '1.3'
                          }}>
                            Press Pitch Ball on phone to play
                          </div>
                          
                          {!controllerConnected && (
                            <button
                              onClick={triggerBowlSingle}
                              style={{
                                marginTop: '12px',
                                backgroundColor: 'var(--green)',
                                color: '#ffffff',
                                border: '2px solid #0f172a',
                                borderRadius: '8px',
                                padding: '8px 16px',
                                fontWeight: '900',
                                fontSize: '0.85rem',
                                textTransform: 'uppercase',
                                cursor: 'pointer',
                                boxShadow: '0 4px 0 #0f172a',
                                width: '100%'
                              }}
                            >
                              Pitch Ball
                            </button>
                          )}
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Tutorial Complete Success Modal */}
              {tutorialComplete && (
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: 'rgba(15, 23, 42, 0.85)',
                  backdropFilter: 'blur(8px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'auto',
                  zIndex: 200
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #000000',
                    padding: '32px 24px',
                    textAlign: 'center',
                    boxShadow: '8px 8px 0px #000000',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '16px',
                    borderRadius: '24px',
                    color: '#1e293b',
                    width: '90%',
                    maxWidth: '400px'
                  }}>
                    <div style={{
                      width: '64px',
                      height: '64px',
                      backgroundColor: '#22c55e',
                      color: '#ffffff',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '2rem',
                      border: '3px solid #000000',
                      boxShadow: '3px 3px 0px #000000'
                    }}>✓</div>
                    
                    <h2 style={{
                      fontSize: '2rem',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      margin: 0,
                      fontFamily: "'Space Grotesk', sans-serif",
                      color: 'var(--ink)'
                    }}>
                      Tutorial Complete!
                    </h2>
                    
                    <p style={{
                      fontSize: '0.9rem',
                      fontWeight: '700',
                      color: '#475569',
                      margin: 0,
                      lineHeight: '1.4'
                    }}>
                      Fantastic job! You've learned how to stand, time your swing, and score runs. Have fun in the real game!
                    </p>

                    {/* Stats Card */}
                    <div style={{
                      width: '100%',
                      backgroundColor: 'var(--cream)',
                      border: '3px solid #000000',
                      borderRadius: '16px',
                      padding: '16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      textAlign: 'left',
                      fontSize: '0.85rem',
                      fontWeight: '800',
                      boxSizing: 'border-box'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Challenge Score:</span>
                        <span style={{ color: 'var(--coral)', fontSize: '1.1rem' }}>{score} Runs</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Balls Faced:</span>
                        <span>{balls} / 6</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Wickets:</span>
                        <span>
                          {(runsLog || []).filter(x => x === 'W').length}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={onBackToMenu}
                      style={{
                        width: '100%',
                        padding: '14px',
                        backgroundColor: '#22c55e',
                        color: '#ffffff',
                        border: '3px solid #000000',
                        borderRadius: '999px',
                        boxShadow: '0 5px 0 #000000',
                        fontWeight: '900',
                        fontSize: '1rem',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        transition: 'transform 0.1s'
                      }}
                    >
                      Return to Main Menu
                    </button>
                  </div>
                </div>
              )}

            </div>
          )}
        </div>
      )}

      {/* TOP CONTROLS: SETTINGS (LEFT) & FIELD MAP (RIGHT) */}
      {ReactDOM.createPortal(
        <>
          {(status === 'playing' || status === 'controller-disconnected') && duelState === 'playing' && mode !== 'calibration' && (
            <>
              {/* Settings and Calibration Guide Trigger Buttons (Top Left) */}
              <div style={{ position: 'fixed', top: '24px', left: '24px', zIndex: isGameOver ? 40 : 10000, display: 'flex', gap: '8px' }}>
                <button onClick={() => setShowSettings(true)} className="settings-trigger-btn">SETTINGS</button>
                <button onClick={() => setShowGuide(true)} className="settings-trigger-btn">CALIBRATION GUIDE</button>
              </div>

              {/* Field Map Radar (Top Right) */}
              {mode !== 'duel' && mode !== 'practice' && status === 'playing' && (
                <div style={{ position: 'fixed', top: '24px', right: '24px', zIndex: isGameOver ? 40 : 10000 }}>
                  <div className="field-map-container">
                    <canvas ref={radarCanvasRef} width="120" height="120" className="rounded-full" />
                  </div>
                </div>
              )}
            </>
          )}
          {showGuide && (
            <div style={{ 
              position: 'fixed', 
              inset: 0, 
              zIndex: 10100, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              padding: '16px', 
              background: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)', 
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)'
            }}
            onClick={() => setShowGuide(false)}
            >
              <div 
                style={{ 
                  maxWidth: '1100px', 
                  maxHeight: '92vh',
                  width: '95vw',
                  height: 'fit-content',
                  borderRadius: '0px', 
                  border: '3px solid var(--ink)', 
                  boxShadow: '8px 8px 0px rgba(0,0,0,0.15)',
                  backgroundColor: '#202534',
                  color: '#ffffff',
                  position: 'relative',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  width: '100%',
                  marginBottom: '20px',
                  boxSizing: 'border-box'
                }}>
                  <h2 style={{ fontFamily: "'Bungee', cursive", color: '#ffffff', margin: 0, fontSize: '1.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Calibration Guide
                  </h2>
                  <button 
                    onClick={() => setShowGuide(false)} 
                    style={{
                      width: '32px',
                      height: '32px',
                      backgroundColor: 'var(--coral)',
                      color: '#ffffff',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: "'Space Grotesk', sans-serif",
                      fontSize: '14px',
                      fontWeight: '900',
                      cursor: 'pointer',
                      padding: 0,
                      boxSizing: 'border-box',
                      transition: 'opacity 0.15s, transform 0.1s'
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
                    onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.95)'; }}
                    onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                  >
                    ✕
                  </button>
                </div>
                
                <img 
                  src="/calibration.png" 
                  alt="Calibration Guide" 
                  style={{ 
                    maxWidth: '100%', 
                    maxHeight: '80vh', 
                    width: 'auto',
                    height: 'auto',
                    objectFit: 'contain',
                    display: 'block'
                  }} 
                  onError={(e) => {
                    e.target.style.display = 'none';
                    const fallback = e.target.nextSibling;
                    if (fallback) fallback.style.display = 'flex';
                  }}
                />
                <div style={{
                  display: 'none',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: isDarkMode ? '#94a3b8' : '#64748b',
                  fontFamily: "'Space Grotesk', sans-serif",
                  border: '3px solid var(--ink)',
                  backgroundColor: isDarkMode ? '#0d1527' : '#f1f5f9',
                  boxSizing: 'border-box',
                  width: '320px'
                }}>
                  <p style={{ fontWeight: 'bold', margin: '0 0 8px 0' }}>calibration.png not found!</p>
                  <p style={{ fontSize: '0.85rem' }}>Please place the calibration image in the public folder as: <code style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '2px 4px' }}>client/public/calibration.png</code></p>
                </div>
              </div>
            </div>
          )}
          {showSettings && (
            <div style={{ 
              position: 'fixed', 
              inset: 0, 
              zIndex: 10100, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              padding: '16px', 
              background: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)', 
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)'
            }}>
              <div 
                className="settings-modal-card w-full" 
                style={{ 
                  maxWidth: '760px', 
                  borderRadius: '0px', 
                  border: 'none', 
                  boxShadow: 'none',
                  backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
                  color: isDarkMode ? '#ffffff' : 'var(--ink)',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: '95vh',
                  overflow: 'hidden'
                }}
              >
                 <div 
                  className="settings-modal-header" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    backgroundColor: 'transparent',
                    borderBottom: 'none',
                    color: isDarkMode ? '#ffffff' : 'var(--ink)',
                    fontFamily: "'Bungee', cursive",
                    fontWeight: 900,
                    textTransform: 'uppercase'
                  }}
                >
                  <span style={{ fontSize: 'var(--settings-title-size)', letterSpacing: '0.05em' }}>GAME SETTINGS</span>
                  <button 
                    onClick={() => setShowSettings(false)} 
                    className="settings-modal-close"
                  >
                    <svg style={{ width: '55%', height: '55%' }} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                
                <div className="flex flex-col" style={{ padding: 'var(--settings-body-pad)', gap: 'var(--settings-gap)', minHeight: 0, overflow: 'visible' }}>
                  
                  {/* Two Columns Grid Container */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: '24px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    
                    {/* Left Column (Controls & Inputs) */}
                    <div style={{
                      flex: '1 1 300px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--settings-gap)',
                      minWidth: '280px'
                    }}>
                      {/* Row 1: Batter Input */}
                      <div className="settings-row-card" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Batter Input</span>
                        <div className="settings-input-group" style={{
                          display: 'flex',
                          gap: '8px',
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '0px',
                          padding: 0
                        }}>
                          {['phone', 'mouse'].map((m) => (
                            <button
                              key={m}
                              onClick={() => {
                                setControlMode(m);
                                const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
                                if (localGame) localGame.setControlMode(m);
                                setStatusMsg(`Input: ${m.toUpperCase()}`);
                              }}
                              className={`settings-input-btn ${controlMode === m ? 'settings-input-btn-active' : ''}`}
                              style={{
                                flex: 1,
                                padding: '10px 16px',
                                fontFamily: "'Space Grotesk', sans-serif",
                                fontWeight: 900,
                                fontSize: 'var(--settings-btn-size)',
                                textTransform: 'uppercase',
                                border: 'none',
                                background: controlMode === m ? 'var(--purple)' : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)'),
                                color: controlMode === m ? '#ffffff' : (isDarkMode ? 'rgba(255, 255, 255, 0.7)' : 'var(--ink)'),
                                cursor: 'pointer',
                                borderRadius: '0px',
                                boxShadow: 'none'
                              }}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Row 2: Sliders FOV & Volume */}
                      <div style={{ display: 'flex', gap: 'var(--settings-gap)' }}>
                        <div className="settings-row-card" style={{
                          flex: 1,
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '0px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                            <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>FOV</span>
                            <span className="font-black text-xs font-mono" style={{ color: 'var(--purple)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-value-size)' }}>{fov}°</span>
                          </div>
                          <input
                            type="range"
                            min="40"
                            max="110"
                            step="1"
                            value={fov}
                            onChange={(e) => setFov(parseInt(e.target.value))}
                            className="gamey-slider mt-2"
                          />
                        </div>

                        <div className="settings-row-card" style={{
                          flex: 1,
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '0px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                            <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Volume</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={volume}
                            onChange={(e) => setVolume(parseFloat(e.target.value))}
                            className="gamey-slider mt-2"
                          />
                        </div>
                      </div>

                      {/* Row 3: Show Pitching Line Checkbox */}
                      <div className="settings-row-card" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <label className="flex items-center justify-between cursor-pointer select-none" style={{ margin: 0, width: '100%' }}>
                          <span className="font-black text-xs uppercase tracking-wide" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Show Pitching Line</span>
                          <input
                            type="checkbox"
                            checked={showPreviewPath}
                            onChange={(e) => setShowPreviewPath(e.target.checked)}
                            className="accent-[var(--purple)] cursor-pointer"
                            style={{ width: 'var(--settings-checkbox-size)', height: 'var(--settings-checkbox-size)', cursor: 'pointer' }}
                          />
                        </label>
                      </div>

                      {/* Row 4: Disable Shadows Checkbox */}
                      <div className="settings-row-card" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <label className="flex items-center justify-between cursor-pointer select-none" style={{ margin: 0, width: '100%' }}>
                          <span className="font-black text-xs uppercase tracking-wide" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Disable Shadows</span>
                          <input
                            type="checkbox"
                            checked={disableShadows}
                            onChange={(e) => setDisableShadows(e.target.checked)}
                            className="accent-[var(--purple)] cursor-pointer"
                            style={{ width: 'var(--settings-checkbox-size)', height: 'var(--settings-checkbox-size)', cursor: 'pointer' }}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Right Column (Pairing & Feedback) */}
                    <div style={{
                      flex: '1 1 300px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--settings-gap)',
                      minWidth: '280px'
                    }}>
                      {/* Row 4: Phone Controller Pairing */}
                      {roomCode && (
                        <div className="settings-row-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--settings-row-gap)', border: 'none', backgroundColor: 'transparent', boxShadow: 'none', borderRadius: '0px' }}>
                          <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', margin: 0, fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)', whiteSpace: 'nowrap' }}>Phone Pairing</span>
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '16px',
                            boxSizing: 'border-box'
                          }}>
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div style={{ 
                                fontFamily: "'Space Grotesk', sans-serif", 
                                fontSize: 'var(--settings-code-size)', 
                                fontWeight: 900, 
                                color: 'var(--coral)', 
                                backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)', 
                                border: 'none', 
                                borderRadius: '0px', 
                                padding: '10px 14px', 
                                textAlign: 'center', 
                                width: '100%', 
                                boxSizing: 'border-box',
                                boxShadow: 'none'
                              }}>
                                CODE: {roomCode}
                              </div>
                              <span 
                                className="text-[9px] font-mono break-all select-all text-left" 
                                style={{ wordBreak: 'break-all', display: 'block', maxWidth: '320px', color: isDarkMode ? '#94a3b8' : '#475569', fontSize: 'var(--settings-url-size)' }}
                              >
                                {pairingUrl.replace(/^https?:\/\//i, '').substring(0, 36) + (pairingUrl.length > 36 ? '...' : '')}
                              </span>
                            </div>
                            
                            <div 
                              className="swing-qr-glow-frame flex items-center justify-center p-1 flex-shrink-0" 
                              style={{ 
                                border: 'none', 
                                borderRadius: '0px', 
                                backgroundColor: '#ffffff', 
                                margin: 0,
                                width: 'var(--settings-qr-size)',
                                height: 'var(--settings-qr-size)'
                              }}
                            >
                              <QRCodeCanvas value={pairingUrl} size={120} style={{ width: '100%', height: '100%' }} bgColor="#ffffff" fgColor="#000000" />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Row 5: Send Feedback */}
                      <div className="settings-row-card flex flex-col gap-2" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Send Feedback</span>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => {
                              setShowSettings(false);
                              onOpenFeedback('feature', 'pause_menu');
                            }} 
                            className="flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5"
                            style={{
                              backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                              color: isDarkMode ? '#ffffff' : 'var(--ink)',
                              border: 'none',
                              borderRadius: '0px',
                              boxShadow: 'none',
                              cursor: 'pointer',
                              fontFamily: "'Space Grotesk', sans-serif",
                              fontWeight: 900,
                              fontSize: 'var(--settings-feedback-btn-size)',
                              padding: '10px 0'
                            }}
                          >
                            Suggest Feature
                          </button>
                          <button 
                            onClick={() => {
                              setShowSettings(false);
                              onOpenFeedback('bug', 'pause_menu');
                            }} 
                            className="flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5"
                            style={{
                              backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                              color: isDarkMode ? '#ffffff' : 'var(--ink)',
                              border: 'none',
                              borderRadius: '0px',
                              boxShadow: 'none',
                              cursor: 'pointer',
                              fontFamily: "'Space Grotesk', sans-serif",
                              fontWeight: 900,
                              fontSize: 'var(--settings-feedback-btn-size)',
                              padding: '10px 0'
                            }}
                          >
                            Report Bug
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Exit to Main Lobby Button */}
                  <button
                    onClick={() => {
                      if (onBackToMenu) onBackToMenu();
                      else window.location.reload();
                    }}
                    className="settings-btn-action settings-btn-danger w-full text-center"
                    style={{ 
                      marginTop: 'calc(var(--settings-gap) * 0.4)', 
                      width: '100%', 
                      borderRadius: '0px',
                      border: 'none',
                      boxShadow: 'none',
                      backgroundColor: 'var(--coral)',
                      color: '#ffffff',
                      fontFamily: "'Bungee', cursive",
                      fontWeight: 900,
                      padding: '14px 20px',
                      cursor: 'pointer',
                      fontSize: 'var(--settings-exit-size)'
                    }}
                  >
                    EXIT TO MAIN LOBBY
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Innings Completed Game Over Overlay (Rendered inside portal for proper stacking) */}
          {isGameOver && mode !== 'tutorial' && (
            <div style={{
              position: 'fixed',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10050,
              pointerEvents: 'auto',
              padding: '16px',
              boxSizing: 'border-box',
              background: 'none',
              overflow: 'hidden',
            }}>
              
              {/* One unified frame wrapping both scorecard (left) and photo window (right) */}
              <div style={{
                display: 'flex',
                flexDirection: 'row',
                border: '14px solid #f7f5f0', // unified off-white cardboard border
                borderBottom: wicketDetails ? '54px solid #f7f5f0' : '14px solid #f7f5f0', // massive margin at bottom
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.82), 0 8px 32px rgba(0, 0, 0, 0.45)',
                maxHeight: '88vh',
                boxSizing: 'border-box',
                position: 'relative',
                flexShrink: 0,
              }}>

                {/* Scorecard - LEFT half, opaque off-white background */}
                <div style={{
                  backgroundColor: '#f7f5f0', // cardboard base color
                  color: 'var(--ink)',
                  padding: '38px 20px 24px 20px', // added more top padding to shift elements down
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center', // center elements vertically
                  width: '300px',
                  flexShrink: 0,
                  overflowY: 'hidden',
                  gap: '16px',
                  boxSizing: 'border-box',
                  borderRight: 'none', // removed vertical divider line
                }}>
                  <h2 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontSize: '2rem',
                    color: '#b91c1c',
                    margin: '0 0 4px 0',
                    textAlign: 'center',
                    lineHeight: 1.1,
                    letterSpacing: '0.02em'
                  }}>
                    {getScoreIdentity(score)}
                  </h2>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', textAlign: 'center' }}>
                    <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '4rem', color: 'var(--ink)', lineHeight: 1, marginTop: '4px' }}>
                      {score}
                      <span style={{ fontSize: '1.3rem', color: '#64748b', marginLeft: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                    </div>
                    <p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.8rem', fontWeight: '900', color: '#64748b', margin: '0 auto', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                      CAN YOUR FRIENDS BEAT IT?
                    </p>
                  </div>

                  <button onClick={handleShareScore} className="neo-btn neo-btn-sky play-btn-3d play-btn-3d-blue" style={{
                    padding: '12px 16px',
                    fontSize: '1.05rem',
                    fontFamily: "'Bungee', sans-serif",
                    letterSpacing: '0.04em',
                    width: '100%',
                    border: '3px solid var(--ink)',
                    boxShadow: 'none'
                  }}>
                    {shareSuccess ? 'COPIED!' : 'CHALLENGE A FRIEND'}
                  </button>

                  {/* Cricket Scorebook Print styled stats */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'row',
                    backgroundColor: 'transparent',
                    borderRadius: '0px',
                    boxShadow: 'none',
                    margin: '4px 0'
                  }}>
                    {[
                      { label: '4S', value: runsLog.filter(x => x === 4).length, color: 'var(--ink)' },
                      { label: '6S', value: runsLog.filter(x => x === 6).length, color: 'var(--ink)' },
                      { label: 'RUN RATE', value: balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00', color: 'var(--ink)' },
                      ...(mode !== 'survival' ? [{ label: 'WKTS', value: wickets, color: 'var(--ink)' }] : []),
                    ].map((col, i, arr) => (
                      <div key={col.label} style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flex: 1,
                        padding: '10px 4px',
                        borderRight: i < arr.length - 1 ? '2px solid var(--ink)' : 'none',
                        textAlign: 'center',
                      }}>
                        <span style={{
                          fontFamily: "'Space Grotesk', sans-serif",
                          fontSize: '1.65rem',
                          fontWeight: '900',
                          color: col.color,
                          lineHeight: 1.1,
                        }}>
                          {col.value}
                        </span>
                        <span style={{
                          fontFamily: "'Space Grotesk', sans-serif",
                          fontSize: '0.62rem',
                          fontWeight: '900',
                          textTransform: 'uppercase',
                          color: 'var(--ink)',
                          opacity: 0.8,
                          letterSpacing: '0.04em',
                          marginTop: '2px',
                        }}>
                          {col.label}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                    {mode === 'survival' && (
                      <>
                        {currentScoreRank !== null && (
                          <div className="neo-btn neo-btn-white" style={{ padding: '12px 16px', cursor: 'default', position: 'relative', flexDirection: 'column', gap: '2px', backgroundColor: isNewHighScore ? '#fffbeb' : '#ffffff', color: 'var(--ink)', boxShadow: 'none' }}>
                            {isNewHighScore && (
                              <div style={{ position: 'absolute', top: '-10px', left: '50%', transform: 'translateX(-50%)', backgroundColor: 'var(--sun)', color: 'var(--ink)', fontFamily: "'Bungee', sans-serif", fontSize: '0.6rem', padding: '2px 10px', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>
                                NEW HIGH SCORE! 🔥
                              </div>
                            )}
                            <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '1rem', fontWeight: '900', letterSpacing: '0.04em' }}>
                              LEADERBOARD RANK: <span style={{ color: 'var(--purple)', fontWeight: '900' }}>#{currentScoreRank}</span>
                            </span>
                          </div>
                        )}
                        {leaderboardStatus === 'submitting' && <div style={{ textAlign: 'center', fontSize: '0.82rem', fontWeight: '700', color: '#64748b', fontFamily: "'Space Grotesk', sans-serif" }}>Saving highscore...</div>}
                        {leaderboardStatus === 'error' && <div style={{ fontSize: '0.82rem', fontWeight: '700', color: '#e11d48', textAlign: 'center', padding: '8px', backgroundColor: '#fff1f2', fontFamily: "'Space Grotesk', sans-serif" }}>{leaderboardError}</div>}
                      </>
                    )}

                    <button onClick={resetGame} className="neo-btn neo-btn-green play-btn-3d" style={{ padding: '14px 16px', fontSize: '1.3rem', fontFamily: "'Bungee', sans-serif", letterSpacing: '0.04em', width: '100%', border: '3px solid var(--ink)', boxShadow: 'none' }}>
                      PLAY AGAIN
                    </button>

                    <button onClick={onBackToMenu} className="neo-btn neo-btn-white" style={{ padding: '12px 16px', fontSize: '1rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900', letterSpacing: '0.04em', backgroundColor: '#ffffff', color: 'var(--ink)', width: '100%', border: '3px solid var(--ink)', boxShadow: 'none' }}>
                      EXIT TO MENU
                    </button>

                    <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: '6px' }}>
                      <button onClick={() => onOpenFeedback('feature', 'scorecard')} style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '0.78rem', fontWeight: '700', fontFamily: "'Space Grotesk', sans-serif", textDecoration: 'underline', cursor: 'pointer', opacity: 0.8 }}>
                        SUGGEST FEATURE
                      </button>
                    </div>
                  </div>
                </div>

                {/* Photo window - RIGHT half, fully transparent to show 3D scene */}
                {wicketDetails && (
                  <div style={{
                    width: '420px',
                    alignSelf: 'stretch',
                    backgroundColor: 'transparent',
                    flexShrink: 0,
                    position: 'relative',
                    minHeight: '300px',
                    border: '2px solid rgba(0, 0, 0, 0.2)', // crisp dark inner border
                    boxShadow: 'inset 0 0 12px rgba(0, 0, 0, 0.3)', // inner vignette shadow
                    transform: 'rotate(0.8deg)', // 1-degree rotation style
                    margin: '6px',
                    boxSizing: 'border-box',
                  }} />
                )}

                {/* Wicket caption inside the bottom white border, centered under the photo window */}
                {wicketDetails && (
                  <span style={{
                    position: 'absolute',
                    bottom: '-36px', // centered vertically in the 54px bottom border
                    left: '306px',
                    width: '420px',
                    textAlign: 'center',
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: '900',
                    color: '#475569',
                    fontSize: '1rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    pointerEvents: 'none',
                  }}>
                    {wicketDetails.type === 'caught' ? `CAUGHT (${wicketDetails.fielder || 'FIELD'})` : 'BOWLED!'}
                  </span>
                )}

                {/* Brand watermark in the bottom-right corner */}
                {wicketDetails && (
                  <span style={{
                    position: 'absolute',
                    bottom: '-42px',
                    right: '8px',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    color: '#94a3b8',
                    fontSize: '0.62rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.1em',
                    pointerEvents: 'none',
                  }}>
                    SWING SPORTS
                  </span>
                )}

              </div>

            </div>
          )}
        </>,
        document.body
      )}

    </div>
  );
}

export default GameScreen;

