import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { io } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { CricketGame } from '../game/CricketGame';
import * as THREE from 'three';
import { supabase } from '../lib/supabaseClient';
import { soundManager } from '../utils/soundEffects';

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
    names: ["M. STARC", "P. CUMMINS", "J. BUMRAH", "S. BROAD", "J. ARCHER", "M. WOOD", "K. RABADA", "M. SHAMI"],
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
    names: ["H. PANDYA", "C. WOAKES", "M. MARSH", "J. HOLDER", "T. SOUTHEE", "B. STOKES", "S. CURRAN", "K. JAMEISON"],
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
    names: ["R. ASHWIN", "R. KHAN", "N. LYON", "A. ZAMPA", "Y. CHAHAL", "M. ALl", "J. SUBRAMANIAN", "K. YADAV"],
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

function GameScreen({ socket, initialRoomCode, initialLocalIp, initialPairingUrl, initialControllerConnected, gameModeConfig, onBackToMenu, playerName }) {
  const [matchSeed, setMatchSeed] = useState(() => Math.random().toString(36).substr(2, 9).toUpperCase());
  const [roomCode, setRoomCode] = useState(initialRoomCode || '');
  const [localIp, setLocalIp] = useState(initialLocalIp || '');
  const [status, setStatus] = useState('playing'); // directly starts in playing mode
  const [controlMode, setControlMode] = useState(initialControllerConnected ? 'phone' : 'mouse'); // phone, mouse, keyboard
  const [controllerConnected, setControllerConnected] = useState(initialControllerConnected);
  
  const mode = gameModeConfig?.mode || 'practice';

  // Ambient crowd noise background control
  useEffect(() => {
    if (mode !== 'practice') {
      soundManager.playCrowd();
    }
    return () => {
      soundManager.stopCrowd();
    };
  }, [mode]);

  const role = gameModeConfig?.role || 'host'; // 'host' or 'guest'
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
  const [wicketDetails, setWicketDetails] = useState(null); // { type: 'caught' | 'bowled', fielder: string }

  const submitScore = async () => {
    if (!supabase) {
      setLeaderboardError('Leaderboard database is not configured yet.');
      setLeaderboardStatus('error');
      return;
    }
    setLeaderboardStatus('submitting');
    setLeaderboardError('');
    try {
      const { error } = await supabase
        .from('leaderboard')
        .insert([
          {
            player_name: playerName || 'GUEST',
            runs: score,
            balls_faced: balls
          }
        ]);
      if (error) throw error;
      setLeaderboardStatus('submitted');
      const bestSurvival = parseInt(localStorage.getItem('cricket_best_survival_balls') || '0');
      if (balls > bestSurvival) {
        localStorage.setItem('cricket_best_survival_balls', balls.toString());
      }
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
  const [fov, setFov] = useState(65);
  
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

  useEffect(() => {
    const applyToGames = (g) => {
      if (g) {
        g.showPreviewPath = showPreviewPath;
        g.showHitPath = showHitPath;
        g.battingAssistEnabled = battingAssistEnabled;
        g.battingAssistStrength = battingAssistStrength;
      }
    };
    applyToGames(gameRef.current);
    applyToGames(gameLeftRef.current);
    applyToGames(gameRightRef.current);
  }, [showPreviewPath, showHitPath, battingAssistEnabled, battingAssistStrength]);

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

    const setupDataChannel = (dc) => {
      dc.onopen = () => {
        setWebrtcState('WebRTC Connected');
        setDiagnosticsLog('DC Opened');
        
        if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
        webrtcPingIntervalRef.current = setInterval(() => {
          if (dc.readyState === 'open') {
            dc.send(JSON.stringify({ type: 'webrtc-ping', timestamp: Date.now() }));
          }
        }, 2000);
      };
      dc.onclose = () => {
        setDiagnosticsLog('DC Closed');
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
          } else if (data.alpha !== undefined) {
            packetCountRef.current++;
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
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          setWebrtcState('WebRTC Failed');
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc-signal', { sdp: pc.localDescription });
        setDiagnosticsLog('Offer Sent');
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
      if (transportModeRef.current === 'socketio') {
        if (mode === 'duel') {
          // Route to local (left) game only when the packet is from our own controller
          const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
          const targetGame = data.playerId === localPlayerId ? gameLeftRef.current : null;
          if (targetGame) targetGame.updateOrientation(data.alpha, data.beta, data.gamma);
        } else {
          if (gameRef.current) gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
        }
      }
    });

    socket.on('bat-calibrate', (data) => {
      if (mode === 'duel') {
        // Only calibrate the local (left) game — ignore the opponent's calibrate signal
        const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
        if (data && data.playerId && data.playerId !== localPlayerId) return;
        if (gameLeftRef.current) {
          gameLeftRef.current.offsetAlpha = null;
          setStatusMsg('Bat calibrated! Stance recentered.');
        }
      } else {
        if (gameRef.current) {
          gameRef.current.offsetAlpha = null;
          setStatusMsg('Bat calibrated! Stance recentered.');
        }
      }
    });

    socket.on('desktop-bowl', () => {
      if (mode === 'duel') {
        setWaitingForBowl(false);
        setDuelBowlReady({ host: false, guest: false });
        startCountdown();
      } else {
        triggerBowlSingle();
      }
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

    return () => {
      clearInterval(statsInterval);
      if (peerConnectionRef.current) peerConnectionRef.current.close();
      if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
    };
  }, [socket, currentBallIndex, matchSeed, duelState]);

  const updatePreviewRef = useRef(null);

  const updateTrajectoryPreview = () => {
    const localGame = mode === 'duel' ? (role === 'host' ? gameLeftRef.current : gameRightRef.current) : gameRef.current;
    if (!localGame) return;

    const speed = sliderSpeed / 3.6;

    let targetX = 0;
    if (deliveryLine === 'outside-off') targetX = 0.305;
    else if (deliveryLine === 'off') targetX = 0.165;
    else if (deliveryLine === 'middle') targetX = 0.0;
    else if (deliveryLine === 'leg') targetX = -0.225;
    else if (deliveryLine === 'outside-leg') targetX = -0.425;

    let targetY = 0.65;
    if (deliveryLength === 'yorker') targetY = 0.2;
    else if (deliveryLength === 'full') targetY = 0.475;
    else if (deliveryLength === 'good') targetY = 0.825;
    else if (deliveryLength === 'short') targetY = 1.325;
    else if (deliveryLength === 'bouncer') targetY = 1.775;

    let spinType = 'none';
    let spinVal = 0;
    if (deliveryMovement === 'inswing') {
      spinType = 'swing';
      spinVal = -1.0;
    } else if (deliveryMovement === 'outswing') {
      spinType = 'swing';
      spinVal = 1.0;
    } else if (deliveryMovement === 'seam-off') {
      spinType = 'seam-off';
      spinVal = -0.475;
    } else if (deliveryMovement === 'seam-leg') {
      spinType = 'seam-leg';
      spinVal = 0.475;
    } else if (deliveryMovement === 'off-spin') {
      spinType = 'off-spin';
      spinVal = -0.875;
    } else if (deliveryMovement === 'leg-spin') {
      spinType = 'leg-spin';
      spinVal = 0.875;
    }

    localGame.predictTrajectory(speed, targetY, targetX, spinType, spinVal, deliveryLength);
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
        if (event === 'ball-stopped') {
          if (updatePreviewRef.current) {
            setTimeout(() => {
              updatePreviewRef.current();
            }, 1000);
          }
        }
      }, mode);
      game.setControlMode(controlMode);
      game.showHitPath = showHitPath;
      game.battingAssistEnabled = battingAssistEnabled;
      game.battingAssistStrength = battingAssistStrength;
      if (game.camera) {
        game.camera.fov = fov;
        game.camera.updateProjectionMatrix();
      }
      gameRef.current = game;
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
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const drawRadar = () => {
      if (!canvas) return;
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
      ctx.arc(cx, cy, 15 * scale, 0, Math.PI * 2); // Inner ring (30-yard circle / 27m equivalent)
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 5 * scale, 0, Math.PI * 2); // Close-in ring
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
  }, [status, mode]);

  const startCountdown = () => {
    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown(prev => {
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
    if (gameRef.current) {
      const totalLimit = oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6;
      const currentScore = gameRef.current.score || 0;
      const currentWickets = (gameRef.current.runsLog || []).filter(x => x === 'W').length;
      
      const isOver = (mode === 'chase' && (currentScore >= targetScore || ballsRef.current >= totalLimit)) ||
                     (mode === 'survival' && currentWickets >= 1);
        
      if (isOver) return;

      setHitSpeed('');
      
      let speedKmH = slidersRef.current.speed;
      let lengthParam = slidersRef.current.length;
      let lineParam = slidersRef.current.line;
      let movementParam = slidersRef.current.movement;

      let rngX = Math.random();
      let rngY = Math.random();
      let rngSpin = Math.random();

      let speedOffset = 0;
      let lineOffset = 0;
      let lengthOffset = 0;

      if (mode === 'chase' || mode === 'survival') {
        const overIndex = Math.floor(ballsRef.current / 6);
        const ballIndex = ballsRef.current % 6;
        const bowler = getBowlerForOver(overIndex, matchSeed);
        const ballParams = getBallParams(overIndex, ballIndex, matchSeed, bowler.classKey);
        
        speedKmH = ballParams.speed;
        speedOffset = ballParams.speedOffset;
        lengthParam = ballParams.movement === 'none' ? (ballParams.length === 'bouncer' ? 'good' : ballParams.length) : ballParams.length;
        lineParam = ballParams.line;
        movementParam = ballParams.movement;
        
        rngX = ballParams.rngVal1;
        rngY = ballParams.rngVal2;
        rngSpin = ballParams.rngVal3;

        lineOffset = ballParams.lineOffset;
        lengthOffset = ballParams.lengthOffset;

        setSliderSpeed(Math.round(speedKmH + speedOffset));
        setDeliveryLength(lengthParam);
        setDeliveryLine(lineParam);
        setDeliveryMovement(movementParam);
      } else if (isRandomizedRef.current) {
        const bowler = getActiveBowler();
        const classData = BOWLERS[bowler.classKey];
        
        // Pick one of the delivery types (STOCK, VARIATION, SURPRISE) randomly
        const deliveryTypes = ['STOCK', 'VARIATION', 'SURPRISE'];
        const deliveryType = deliveryTypes[Math.floor(Math.random() * deliveryTypes.length)];
        const profile = classData.deliveries[deliveryType];
        
        speedKmH = profile.speedMin + Math.random() * (profile.speedMax - profile.speedMin);
        let len = profile.lengths[Math.floor(Math.random() * profile.lengths.length)];
        lineParam = profile.lines[Math.floor(Math.random() * profile.lines.length)];
        let movement = profile.movements[Math.floor(Math.random() * profile.movements.length)];
        
        if (movement === 'main' && bowler.classKey === 'SPINNER') {
          movement = bowler.mainSpinType || 'off-spin';
        }
        movementParam = movement;
        lengthParam = movementParam === 'none' ? (len === 'bouncer' ? 'good' : len) : len;

        // Apply random offsets
        speedOffset = -2 + Math.random() * 4;
        lineOffset = -0.15 + Math.random() * 0.3;
        lengthOffset = -0.15 + Math.random() * 0.3;

        setSliderSpeed(Math.round(speedKmH + speedOffset));
        setDeliveryLength(lengthParam);
        setDeliveryLine(lineParam);
        setDeliveryMovement(movementParam);
      }

      const speed = (speedKmH + speedOffset) / 3.6;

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
      gameRef.current.ballInFlight = false;
      gameRef.current.ballFlightTime = 0;
      gameRef.current.gameStatus = 'ready';
      gameRef.current.ballState = 'none';
      gameRef.current.wicketType = null;
      gameRef.current.catchingFielder = null;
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
      }
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      setStatusMsg('Game reset. Pitch a ball!');
      setLeaderboardStatus('idle');
      setWicketDetails(null);
      setMatchSeed(Math.random().toString(36).substr(2, 9).toUpperCase());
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

  const pairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}&role=${role}`
      : `${window.location.origin}/cricket.html?room=${roomCode}&role=${role}`
  ) : '';
  
  const wickets = mode === 'duel' ? duelWickets[role] : runsLog.filter(x => x === 'W').length;
  const oversStr = mode === 'duel' ? `${Math.floor(currentBallIndex / 6)}.${currentBallIndex % 6}` : `${Math.floor(balls / 6)}.${balls % 6}`;
  const totalLimit = oversLimit === 'unlimited' ? Infinity : parseInt(oversLimit) * 6;
  const targetScore = gameModeConfig?.target || 0;
  
  const isGameOver = mode !== 'duel' && (
    (mode === 'chase' && (score >= targetScore || balls >= totalLimit)) ||
    (mode === 'survival' && wickets >= 1)
  );
  const didWinChase = mode === 'chase' && score >= targetScore;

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
        <div className="absolute inset-0 bg-[rgba(25,18,36,0.85)] backdrop-blur-md z-[9999] flex justify-center items-center p-6">
          <div className="flex flex-col items-center text-center gap-5 p-8 border-4 border-black" style={{ borderRadius: '24px', boxShadow: '0 12px 0 var(--ink)', maxWidth: '400px', width: '90%', backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
            <h2 className="text-2xl font-black uppercase tracking-wider text-rose-500" style={{ fontFamily: "'Baloo 2', sans-serif" }}>Connection Lost</h2>
            <p className="text-xs font-bold leading-relaxed">The phone controller was disconnected. Please check that the app is still open on your phone or scan the QR code to pair again.</p>
            <div className="swing-qr-glow-frame flex items-center justify-center p-3.5" style={{ border: '3.5px solid var(--ink)', borderRadius: '16px', backgroundColor: '#000000' }}>
              <QRCodeCanvas value={pairingUrl} size={150} bgColor="#000000" fgColor="#ffffff" />
            </div>
            {roomCode && (
              <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '1.1rem', fontWeight: '900', color: 'var(--ink)' }}>
                ROOM CODE: <span style={{ color: 'var(--purple)', fontSize: '1.4rem', letterSpacing: '1px' }}>{roomCode}</span>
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
              style={{ backgroundColor: 'var(--sun)', color: 'var(--ink)', border: '2.5px solid var(--ink)', borderRadius: '999px', padding: '12px 24px', fontFamily: "'Baloo 2', sans-serif", fontWeight: '900', fontSize: '0.9rem', textTransform: 'uppercase', boxShadow: '0 4px 0 var(--ink)', cursor: 'pointer', width: '100%' }}
            >
              Switch to Mouse Control instead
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
                  ⚡ {playerName} (YOU) — LOCAL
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
                  👁 OPPONENT — REPLICA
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
                  <div className="text-yellow-400 font-bold mb-1 text-[11px]">⚡ LOCAL (YOU)</div>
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

          {/* Left panel for practice Nets */}
          {mode === 'practice' && (
            <div className="absolute left-6 z-10 pointer-events-auto flex flex-col gap-3" style={{ width: '230px', top: '24px', bottom: '24px', height: 'calc(100% - 48px)' }}>
              
              {/* Options Card */}
              <div className="nets-options-card flex-1 flex flex-col gap-2 overflow-y-auto no-scrollbar" style={{ padding: '14px 12px', minHeight: 0 }}>
                <button onClick={() => { if (onBackToMenu) onBackToMenu(); else window.location.reload(); }} className="nets-btn-reset" style={{ padding: '6px 12px', fontSize: '0.85rem', marginBottom: '10px' }}>Exit</button>
                <label className="nets-label-box select-none cursor-pointer" style={{ marginBottom: '10px', padding: '0.45rem 0.6rem' }}>
                  <span className="font-black text-[11px] uppercase tracking-wide">Random Delivery</span>
                  <input type="checkbox" checked={isRandomized} onChange={(e) => setIsRandomized(e.target.checked)} className="accent-[var(--purple)] h-3.5 w-3.5 cursor-pointer" />
                </label>
                <div className="nets-slider-box" style={{ marginBottom: '10px', padding: '0.45rem 0.6rem' }}>
                  <div className="flex justify-between font-black text-[11px] uppercase tracking-wide">
                    <span>Speed:</span>
                    <span className="text-[var(--purple)]">{sliderSpeed} KM/H</span>
                  </div>
                  <input type="range" min="70" max="155" step="1" value={sliderSpeed} disabled={isRandomized} onChange={(e) => setSliderSpeed(parseInt(e.target.value))} className="w-full cursor-pointer h-1 accent-[var(--purple)]" />
                </div>
                
                <div className="nets-select-row" style={{ marginBottom: '10px', padding: '0.45rem 0.6rem', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}>
                  <span className="font-black text-[11px] uppercase tracking-wide text-left">Length</span>
                  <select value={deliveryLength} disabled={isRandomized} onChange={(e) => setDeliveryLength(e.target.value)} className="nets-select-input" style={{ width: '100%', fontSize: '0.75rem', padding: '2px' }}>
                    <option value="yorker">Yorker</option>
                    <option value="full">Full Length</option>
                    <option value="good">Good Length</option>
                    <option value="short">Short Ball</option>
                    <option value="bouncer">Bouncer</option>
                  </select>
                </div>
                <div className="nets-select-row" style={{ marginBottom: '10px', padding: '0.45rem 0.6rem', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}>
                  <span className="font-black text-[11px] uppercase tracking-wide text-left">Line</span>
                  <select value={deliveryLine} disabled={isRandomized} onChange={(e) => setDeliveryLine(e.target.value)} className="nets-select-input" style={{ width: '100%', fontSize: '0.75rem', padding: '2px' }}>
                    <option value="outside-off">Outside Off</option>
                    <option value="off">Off Stump</option>
                    <option value="middle">Middle Stump</option>
                    <option value="leg">Leg Stump</option>
                    <option value="outside-leg">Outside Leg</option>
                  </select>
                </div>
                <div className="nets-select-row" style={{ marginBottom: '0', padding: '0.45rem 0.6rem', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}>
                  <span className="font-black text-[11px] uppercase tracking-wide text-left">Spin/Cut</span>
                  <select value={deliveryMovement} disabled={isRandomized} onChange={(e) => setDeliveryMovement(e.target.value)} className="nets-select-input" style={{ width: '100%', fontSize: '0.75rem', padding: '2px' }}>
                    <option value="none">Straight</option>
                    <option value="inswing">Inswing</option>
                    <option value="outswing">Outswing</option>
                    <option value="seam-off">Off-Cutter</option>
                    <option value="seam-leg">Leg-Cutter</option>
                    <option value="off-spin">Off-Spin</option>
                    <option value="leg-spin">Leg-Spin</option>
                  </select>
                </div>
              </div>

              {/* Pitch Ball Button at bottom of Sidebar */}
              <button
                onClick={triggerBowlSingle}
                className="pairing-btn-action px-2 py-3 flex items-center justify-center gap-1 font-black uppercase border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
                style={{ backgroundColor: 'var(--green)', color: '#fff', textShadow: '1px 1px 0px var(--ink)', fontSize: '0.85rem', width: '100%', borderRadius: '8px', flexShrink: 0 }}
              >
                PITCH BALL (SPACE)
              </button>
            </div>
          )}

          {/* TV Broadcaster HUD Scoreboard */}
          {mode !== 'practice' && !isGameOver && !(mode === 'duel' && duelState === 'finished') && (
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
                          {role === 'host' ? '⚡ YOU (LOCAL)' : '👁 OPPONENT'}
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
                          {role === 'guest' ? '⚡ YOU (LOCAL)' : '👁 OPPONENT'}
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
                <div className="flex-1 flex items-stretch border-3 border-black shadow-[4px_4px_0px_var(--ink)] overflow-hidden" style={{ height: '64px' }}>
                  <div className="flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'var(--ink)', width: '130px', minWidth: '130px', flexShrink: 0 }}>
                    <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '2rem', fontWeight: 900, lineHeight: 1 }}>
                      {score}<span className="opacity-60 mx-2">/</span>{wickets}
                    </div>
                  </div>
                  <div className="flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: '#334155' }}>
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
                              <span key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', minWidth: '20px', minHeight: '20px', borderRadius: '4px', border: '2px solid var(--ink)', backgroundColor: run === 6 ? 'var(--purple)' : run === 4 ? 'var(--sky)' : run === 'W' ? 'var(--coral)' : '#ffffff', color: run === 'W' || run === 6 ? '#ffffff' : 'var(--ink)', fontFamily: "'Baloo 2', sans-serif", fontSize: '12px', fontWeight: '800', lineHeight: 1, boxSizing: 'border-box' }}>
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
                  <div className="flex-1 flex flex-col justify-between py-2 px-4 text-left border-l-2 border-black" style={{ backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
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
                  <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '110px' }}>
                    <div className="flex items-baseline justify-center h-[28px]">
                      <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        {balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}
                      </div>
                    </div>
                    <div className="flex items-center justify-center h-[20px]">
                      <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>RUN RATE</div>
                    </div>
                  </div>
                  <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '100px' }}>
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
                  className="pairing-btn-action px-2 py-3 flex items-center justify-center gap-1 font-black uppercase border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
                  style={{ backgroundColor: 'var(--green)', color: '#fff', textShadow: '1px 1px 0px var(--ink)', fontSize: '0.85rem', width: '150px', borderRadius: '8px', flexShrink: 0 }}
                >
                  PITCH BALL (SPACE)
                </button>
              )}

            </div>
          )}

          {/* Innings Completed Game Over Overlay */}
          {isGameOver && (
            <div className={wicketDetails?.type === 'caught' ? "absolute inset-0 bg-slate-800/35 backdrop-grayscale flex items-center justify-start z-50 pointer-events-auto p-4 md:pl-24" : "absolute inset-0 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center z-50 pointer-events-auto p-4"}>
              <div className="border-4 border-black p-8 max-w-sm w-full text-center flex flex-col gap-6" style={{ borderRadius: '24px', boxShadow: '0 12px 0 var(--ink)', backgroundColor: 'var(--cream)', color: 'var(--ink)', fontFamily: "'Space Grotesk', sans-serif" }}>
                <div>
                  {mode === 'chase' ? (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: didWinChase ? 'var(--green)' : 'var(--coral)', borderRadius: '999px' }}>
                        {didWinChase ? 'Target Achieved!' : 'Innings Over'}
                      </span>
                      <h2 className="text-3xl font-black uppercase tracking-tight mt-3" style={{ color: didWinChase ? 'var(--green)' : 'var(--coral)', fontFamily: "'Baloo 2', sans-serif" }}>
                        {didWinChase ? 'You Won!' : 'You Lost'}
                      </h2>
                      <p className="text-sm font-bold mt-1" style={{ color: 'var(--ink)', opacity: 0.85 }}>Chased: {score}/{wickets} (Target: {targetScore})</p>
                    </>
                  ) : mode === 'survival' ? (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: 'var(--coral)', borderRadius: '999px' }}>
                        {wicketDetails?.type === 'caught' ? 'Caught Out' : 'Bowled Out'}
                      </span>
                      <h2 className="text-5xl font-black uppercase tracking-tight mt-4" style={{ color: 'var(--ink)', fontFamily: "'Baloo 2', sans-serif" }}>
                        {score} Runs
                      </h2>
                      <p className="text-sm font-bold text-slate-600 mt-2">
                        Survived {balls} {balls === 1 ? 'ball' : 'balls'}
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: 'var(--purple)', borderRadius: '999px' }}>Innings Completed</span>
                      <h2 className="text-3xl font-black uppercase tracking-tight mt-3" style={{ color: 'var(--ink)', fontFamily: "'Baloo 2', sans-serif" }}>Score: {score}/{wickets}</h2>
                      <p className="text-sm font-bold mt-1" style={{ color: 'var(--ink)', opacity: 0.85 }}>Completed in {oversStr} overs</p>
                    </>
                  )}
                </div>
                
                <div className="p-4 text-left text-xs font-bold flex flex-col gap-3" style={{ backgroundColor: '#ffffff', borderRadius: '16px', border: '3px solid var(--ink)', boxShadow: '0 6px 0 var(--ink)', color: 'var(--ink)' }}>
                  <div className="flex justify-between items-center pb-0.5">
                    <span style={{ color: 'var(--ink)', opacity: 0.7 }}>Run Rate:</span>
                    <span className="font-black text-sm" style={{ color: 'var(--ink)' }}>{balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}</span>
                  </div>
                  <div className="flex justify-between items-center pb-0.5">
                    <span style={{ color: 'var(--ink)', opacity: 0.7 }}>Sixes (6s):</span>
                    <span className="font-black text-sm" style={{ color: 'var(--purple)' }}>{runsLog.filter(x => x === 6).length}</span>
                  </div>
                  <div className="flex justify-between items-center pb-0.5">
                    <span style={{ color: 'var(--ink)', opacity: 0.7 }}>Boundaries (4s):</span>
                    <span className="font-black text-sm" style={{ color: 'var(--sky)' }}>{runsLog.filter(x => x === 4).length}</span>
                  </div>
                  {mode !== 'survival' && (
                    <div className="flex justify-between items-center">
                      <span style={{ color: 'var(--ink)', opacity: 0.7 }}>Wickets Lost:</span>
                      <span className="font-black text-sm" style={{ color: 'var(--coral)' }}>{wickets}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 mt-2">
                  {mode === 'survival' && (
                    <>
                      {leaderboardStatus === 'idle' && (
                        <button 
                          onClick={submitScore} 
                          className="w-full py-3 neo-btn neo-btn-purple"
                        >
                          Submit Score
                        </button>
                      )}
                      {leaderboardStatus === 'submitting' && (
                        <div className="text-center text-xs font-bold py-2 text-slate-500">
                          Submitting...
                        </div>
                      )}
                      {leaderboardStatus === 'submitted' && (
                        <div className="text-center text-xs font-bold py-2 text-emerald-600 border-2 border-emerald-500 bg-emerald-50" style={{ borderRadius: '12px' }}>
                          Score Submitted!
                        </div>
                      )}
                      {leaderboardStatus === 'error' && (
                        <div className="flex flex-col gap-2">
                          <div className="text-[10px] font-bold text-rose-500 text-center border-2 border-rose-500 p-2 bg-rose-50" style={{ borderRadius: '12px' }}>
                            {leaderboardError}
                          </div>
                          <button 
                            onClick={submitScore} 
                            className="w-full py-3 neo-btn neo-btn-rose"
                          >
                            Retry Submit
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  <button onClick={resetGame} className="w-full py-3 neo-btn neo-btn-green">Play Again</button>
                  <button onClick={onBackToMenu} className="w-full py-3 neo-btn neo-btn-white">Main Menu</button>
                </div>
              </div>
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

        </div>
      )}

      {/* TOP-RIGHT CONTROLS: SETTINGS & FIELD MAP */}
      {ReactDOM.createPortal(
        <>
          {status === 'playing' && duelState === 'playing' && (
            <div style={{ position: 'fixed', top: '24px', right: '24px', zIndex: 9000, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
              <button onClick={() => setShowSettings(true)} className="settings-trigger-btn">SETTINGS</button>
              {mode !== 'duel' && (
                <div className="flex flex-col items-center">
                  <div className="field-map-container">
                    <canvas ref={radarCanvasRef} width="120" height="120" className="rounded-full" />
                  </div>
                  <span className="field-map-label">FIELD MAP</span>
                </div>
              )}
            </div>
          )}

          {/* SETTINGS MODAL */}
          {showSettings && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 9100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', background: 'rgba(2,6,23,0.80)', backdropFilter: 'blur(4px)' }}>
              <div className="settings-modal-card w-full max-w-md flex flex-col max-h-[90vh] mx-auto my-auto">
                <div className="settings-modal-header">
                  <span>Game Settings</span>
                  <button onClick={() => setShowSettings(false)} className="settings-modal-close">✕</button>
                </div>
                <div className="p-3 flex flex-col overflow-y-auto" style={{ gap: '8px', minHeight: 0 }}>
                  <div className="settings-row-card">
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)', marginBottom: '4px' }}>Batter Input</span>
                    <div className="settings-input-group">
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
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="settings-row-card">
                    <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                      <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)' }}>Field of View (FOV)</span>
                      <span className="font-black text-xs font-mono" style={{ color: 'var(--purple)' }}>{fov}°</span>
                    </div>
                    <input
                      type="range"
                      min="40"
                      max="110"
                      step="1"
                      value={fov}
                      onChange={(e) => setFov(parseInt(e.target.value))}
                      className="w-full cursor-pointer h-1 accent-[var(--purple)] mt-2"
                    />
                  </div>
                  {roomCode && (
                    <div className="settings-row-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '12px', border: '2.5px dashed var(--ink)', borderRadius: '12px', backgroundColor: 'var(--cream)', color: 'var(--ink)', boxSizing: 'border-box' }}>
                      <span className="font-black text-xs uppercase tracking-wide block text-center" style={{ color: 'var(--ink)', margin: 0 }}>Phone Controller Pairing</span>
                      <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.25rem', fontWeight: 900, color: 'var(--coral)', backgroundColor: '#ffffff', border: '2px solid var(--ink)', borderRadius: '8px', padding: '4px 12px', boxShadow: '2px 2px 0 var(--ink)', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}>
                        CODE: {roomCode}
                      </div>
                      <div className="swing-qr-glow-frame flex items-center justify-center p-2" style={{ border: '2px solid var(--ink)', borderRadius: '8px', backgroundColor: '#000000', margin: '4px 0' }}>
                        <QRCodeCanvas value={pairingUrl} size={90} bgColor="#000000" fgColor="#ffffff" />
                      </div>
                      <span className="text-[9px] font-mono text-slate-500 break-all select-all text-center" style={{ wordBreak: 'break-all' }}>
                        {pairingUrl}
                      </span>
                    </div>
                  )}
                  <button
                    onClick={() => {
                      if (onBackToMenu) onBackToMenu();
                      else window.location.reload();
                    }}
                    className="settings-btn-action settings-btn-danger w-full text-center"
                    style={{ marginTop: '12px', width: '100%' }}
                  >
                    Exit to Main Lobby
                  </button>
                </div>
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
