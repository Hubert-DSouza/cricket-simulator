import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { io } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { CricketGame } from '../game/CricketGame';
import { Play, RotateCcw, Smartphone, HelpCircle, AlertTriangle, Activity } from 'lucide-react';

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
    speedMin: 125,
    speedMax: 145,
    lengths: ['yorker', 'full', 'good', 'short', 'bouncer'],
    lines: ['outside-off', 'off', 'middle'],
    movements: ['none', 'inswing', 'outswing', 'seam-off']
  },
  MEDIUM_FAST: {
    nameType: "MEDIUM-FAST",
    names: ["H. PANDYA", "C. WOAKES", "M. MARSH", "J. HOLDER", "T. SOUTHEE", "B. STOKES", "S. CURRAN", "K. JAMEISON"],
    speedMin: 105,
    speedMax: 125,
    lengths: ['yorker', 'full', 'good', 'short'],
    lines: ['outside-off', 'off', 'middle', 'leg'],
    movements: ['none', 'inswing', 'outswing', 'seam-off', 'seam-leg']
  },
  SPINNER: {
    nameType: "SPINNER",
    names: ["R. ASHWIN", "R. KHAN", "N. LYON", "A. ZAMPA", "Y. CHAHAL", "M. ALl", "J. SUBRAMANIAN", "K. YADAV"],
    speedMin: 75,
    speedMax: 95,
    lengths: ['full', 'good', 'short'],
    lines: ['outside-off', 'off', 'middle', 'leg'],
    movements: ['off-spin', 'leg-spin', 'none']
  }
};

const getBowlerForOver = (overIndex, seed) => {
  const rng = seededRandom(seed + "_over_" + overIndex);
  const classes = ['FAST', 'MEDIUM_FAST', 'SPINNER'];
  const bowlerClass = classes[Math.floor(rng() * classes.length)];
  const classData = BOWLERS[bowlerClass];
  
  const nameIndex = Math.floor(rng() * classData.names.length);
  const name = classData.names[nameIndex];
  
  return {
    name,
    type: classData.nameType,
    classKey: bowlerClass
  };
};

const getBallParams = (overIndex, ballIndex, seed, bowlerClass) => {
  const rng = seededRandom(seed + "_over_" + overIndex + "_ball_" + ballIndex);
  const classData = BOWLERS[bowlerClass];
  
  const speed = classData.speedMin + rng() * (classData.speedMax - classData.speedMin);
  let length = classData.lengths[Math.floor(rng() * classData.lengths.length)];
  const line = classData.lines[Math.floor(rng() * classData.lines.length)];
  const movement = classData.movements[Math.floor(rng() * classData.movements.length)];

  // Check if a bouncer ('short' length) has already been bowled in this over
  if (length === 'short' && ballIndex > 0) {
    let bouncerAlreadyBowled = false;
    for (let prevIndex = 0; prevIndex < ballIndex; prevIndex++) {
      const prevRng = seededRandom(seed + "_over_" + overIndex + "_ball_" + prevIndex);
      const prevLength = classData.lengths[Math.floor(prevRng() * classData.lengths.length)];
      if (prevLength === 'short') {
        bouncerAlreadyBowled = true;
        break;
      }
    }
    if (bouncerAlreadyBowled) {
      length = 'good'; // Fallback to 'good' length to enforce the 1-bouncer-per-over rule
    }
  }
  
  return {
    speed,
    length,
    line,
    movement,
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
  const initialOversLimit = mode === 'chase' ? (gameModeConfig?.overs || '1') : 'unlimited';
  const [oversLimit, setOversLimit] = useState(initialOversLimit);
  
  // Game HUD state
  const [score, setScore] = useState(0);
  const [balls, setBalls] = useState(0);
  const [statusMsg, setStatusMsg] = useState('Pitch a ball to start!');
  const [hitSpeed, setHitSpeed] = useState('');
  const [runsLog, setRunsLog] = useState([]);

  const socketRef = useRef(null);
  const gameContainerRef = useRef(null);
  const gameRef = useRef(null);
  const radarCanvasRef = useRef(null);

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

  const packetCountRef = useRef(0);
  const lastStatsTimeRef = useRef(performance.now());

  useEffect(() => {
    const oneWay = ping / 2;
    const frameDelay = 1000 / (fps || 60);
    // Estimated latency includes: Phone capture + network + server routing + slerp/interpolation + render delay
    const estTotal = Math.round(oneWay + frameDelay + 25);
    setTotalLatency(estTotal);
  }, [ping, fps]);

  const [transportMode, setTransportMode] = useState('webrtc');
  const transportModeRef = useRef('webrtc');
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  const [webrtcState, setWebrtcState] = useState('Signaling Connected');
  const webrtcStateRef = useRef('Signaling Connected');
  useEffect(() => {
    webrtcStateRef.current = webrtcState;
  }, [webrtcState]);

  const [webrtcPing, setWebrtcPing] = useState(0);
  const [diagnosticsLog, setDiagnosticsLog] = useState('Idle');
  const [showTutorial, setShowTutorial] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [fov, setFov] = useState(65);
  
  useEffect(() => {
    // Remove custom cursor class in-game to keep normal pointer cursor
    document.body.classList.remove('fine-cursor');
    return () => {
      // Restore custom cursor when returning to menus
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
    if (gameRef.current) {
      gameRef.current.showPreviewPath = showPreviewPath;
      gameRef.current.showHitPath = showHitPath;
      gameRef.current.battingAssistEnabled = battingAssistEnabled;
      gameRef.current.battingAssistStrength = battingAssistStrength;
      if (typeof gameRef.current.predictTrajectory === 'function') {
        updateTrajectoryPreview();
      }
    }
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

  const [sliderSpeed, setSliderSpeed] = useState(75); // in km/h (40 - 140)
  const [deliveryLength, setDeliveryLength] = useState('good'); // short, good, full, yorker, bouncer
  const [deliveryLine, setDeliveryLine] = useState('middle'); // outside-off, off, middle, leg, outside-leg
  const [deliveryMovement, setDeliveryMovement] = useState('none'); // none, inswing, outswing, seam-off, seam-leg, off-spin, leg-spin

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
        console.log('WebRTC DataChannel opened!');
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
        console.log('WebRTC DataChannel closed');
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
              if (gameRef.current) {
                gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
              }
            }
          }
        } catch (err) {
          console.error('Error parsing WebRTC data channel packet:', err);
        }
      };
    };

    const initiateWebRTC = async () => {
      console.log('Initiating WebRTC PeerConnection...');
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
        console.log('WebRTC Connection State Change:', pc.connectionState);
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

     socket.on('controller-connected', () => {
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
 
     socket.on('controller-disconnected', () => {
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
            console.log('Desktop received answer');
            setDiagnosticsLog('Ans Recv');
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              
              // Process queued candidates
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

    // Receive WebRTC diagnostics from Mobile
    socket.on('webrtc-diag', (msg) => {
      setDiagnosticsLog(`Mob: ${msg}`);
    });

    // Receive mobile rates report (Raw sensor event rate and packet send rate)
    socket.on('desktop-rates-report', (rates) => {
      setMobileRates(rates);
    });

    // Receive motion updates
    socket.on('bat-motion', (data) => {
      packetCountRef.current++;
      if (transportModeRef.current === 'socketio') {
        if (gameRef.current) {
          gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
        }
      }
    });

    // Receive calibration trigger
    socket.on('bat-calibrate', () => {
      if (gameRef.current) {
        // Reset offsets so the next incoming frame becomes the neutral baseline
        gameRef.current.offsetAlpha = null; 
        setStatusMsg('Bat calibrated! Stance recentered.');
      }
    });

    // Receive bowl trigger from phone controller
    socket.on('desktop-bowl', () => {
      triggerBowl();
    });

    // Receive view adjustment command from phone controller
    socket.on('desktop-adjust-view', (direction) => {
      if (gameRef.current) {
        gameRef.current.adjustView(direction);
      }
    });

    // Respond to sensor-ping with sensor-pong to calculate round trip time
    socket.on('sensor-ping', (data) => {
      socket.emit('sensor-pong', data);
    });

    // Receive latency report from mobile
    socket.on('latency-report', (val) => {
      setPing(val);
      const oneWay = val / 2;
      setNetLatency(Math.round(oneWay));
      // Server processing latency: estimate 12% of RTT, minimum 1ms
      const serverEst = Math.max(1, Math.round(val * 0.12));
      setServerLatency(serverEst);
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
    }, 1000);

    return () => {
      // Shared socket is disconnected at App level, not here
      clearInterval(statsInterval);
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      if (webrtcPingIntervalRef.current) {
        clearInterval(webrtcPingIntervalRef.current);
      }
    };
  }, [socket]); // Empty dependency array means socket never disconnects on controlMode toggle!

  const updatePreviewRef = useRef(null);

  const updateTrajectoryPreview = () => {
    if (!gameRef.current) return;

    // Convert km/h to m/s
    const speed = sliderSpeed / 3.6;

    // Map line to targetX (averages/midpoints)
    let targetX = 0;
    if (deliveryLine === 'outside-off') targetX = 0.305;
    else if (deliveryLine === 'off') targetX = 0.165;
    else if (deliveryLine === 'middle') targetX = 0.0;
    else if (deliveryLine === 'leg') targetX = -0.225;
    else if (deliveryLine === 'outside-leg') targetX = -0.425;

    // Map length to targetY (averages/midpoints)
    let targetY = 0.65;
    if (deliveryLength === 'yorker') targetY = 0.2;
    else if (deliveryLength === 'full') targetY = 0.475;
    else if (deliveryLength === 'good') targetY = 0.825;
    else if (deliveryLength === 'short') targetY = 1.325;
    else if (deliveryLength === 'bouncer') targetY = 1.775;

    // Map movement to spinType and spinVal (averages/midpoints)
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

    gameRef.current.predictTrajectory(speed, targetY, targetX, spinType, spinVal, deliveryLength);
  };

  updatePreviewRef.current = updateTrajectoryPreview;

  // Trigger preview update when sliders change or game switches to playing
  useEffect(() => {
    updateTrajectoryPreview();
  }, [sliderSpeed, deliveryLength, deliveryLine, deliveryMovement, status]);

  // Initialize Three.js Game Engine once connected
  useEffect(() => {
    if (status === 'playing' && gameContainerRef.current && !gameRef.current) {
      const game = new CricketGame(gameContainerRef.current, (event, value) => {
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') setStatusMsg(value);
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'runs-log') setRunsLog([...value]);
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
      });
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
        // Find if destroy method is available, otherwise just clear references or create a stub destroy
        if (typeof gameRef.current.destroy === 'function') {
          gameRef.current.destroy();
        } else {
          // Fallback cleanup if destroy is not defined
          if (gameRef.current.renderer && gameRef.current.renderer.domElement) {
            gameRef.current.renderer.domElement.remove();
          }
        }
        gameRef.current = null;
      }
    };
  }, [status]);


  // Bind Space key for desktop-triggered bowling
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        triggerBowl();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [status, balls]);

  useEffect(() => {
    let animId;
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const drawRadar = () => {
      if (!canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Centered coordinate system
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const scale = canvas.width / 54; // boundary radius is 24m, let's fit it inside 27m radius

      // Draw outer boundary circle (4/6 runs)
      ctx.strokeStyle = '#2d2440'; // var(--ink)
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Draw 2-run boundary circle (10m radius)
      ctx.strokeStyle = 'rgba(45, 36, 64, 0.35)'; // var(--ink) with opacity
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 10 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Draw 1-run boundary circle (4m radius)
      ctx.strokeStyle = 'rgba(45, 36, 64, 0.45)'; // var(--ink) with opacity
      ctx.beginPath();
      ctx.arc(cx, cy, 4 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]); // Reset line dash for other drawings

      // Pitch styling centered on field center Z=4.0 (pitch runs from Z=-11.2 to Z=10.5)
      ctx.fillStyle = 'rgba(255, 201, 60, 0.35)'; // var(--sun) with opacity
      ctx.fillRect(cx - (1.52 * scale), cy - (15.2 * scale), 3.04 * scale, 21.7 * scale);

      // Draw wickets
      ctx.fillStyle = '#ff5a5f'; // var(--coral)
      // Batsman wickets at Z = 10.5
      ctx.fillRect(cx - 2.5, cy + (6.5 * scale) - 2.5, 5, 5);
      // Bowler wickets/machine at Z = -11.2
      ctx.fillRect(cx - 2.5, cy - (15.2 * scale) - 2.5, 5, 5);

      // Draw fielders relative to field center Z = 4.0
      if (gameRef.current && gameRef.current.fielders) {
        ctx.fillStyle = '#7c5cf0'; // var(--purple)
        gameRef.current.fielders.forEach(f => {
          const screenX = cx + f.position.x * scale;
          const screenY = cy + (f.position.z - 4.0) * scale;
          ctx.beginPath();
          ctx.arc(screenX, screenY, 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Draw ball relative to field center Z = 4.0
      if (gameRef.current && gameRef.current.ball && gameRef.current.ballInFlight) {
        const bPos = gameRef.current.ball.position;
        const screenX = cx + bPos.x * scale;
        const screenY = cy + (bPos.z - 4.0) * scale;
        ctx.fillStyle = '#ff5a5f'; // var(--coral)
        ctx.beginPath();
        ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Batsman (Player) at Z = 9.4 relative to field center Z = 4.0
      ctx.fillStyle = '#2d2440'; // var(--ink)
      ctx.beginPath();
      ctx.arc(cx, cy + (5.4 * scale), 4, 0, Math.PI * 2);
      ctx.fill();

      if (gameRef.current) {
        const multSpan = document.getElementById('telemetry-assist-mult') || document.getElementById('settings-assist-mult');
        if (multSpan) {
          multSpan.textContent = (gameRef.current.currentAssistMultiplier || 1.0).toFixed(2);
        }

        // Calculate deltaX, deltaY, deltaZ, targetPosX
        const deltaX = gameRef.current.targetEuler ? (gameRef.current.targetEuler.x - (gameRef.current.baseRotation ? gameRef.current.baseRotation.x : 0)) : 0;
        const deltaY = gameRef.current.targetEuler ? (gameRef.current.targetEuler.y - (gameRef.current.baseRotation ? gameRef.current.baseRotation.y : 0)) : 0;
        const deltaZ = gameRef.current.targetEuler ? (gameRef.current.targetEuler.z - (gameRef.current.baseRotation ? gameRef.current.baseRotation.z : 0)) : 0;
        const targetPosX = gameRef.current.batGroup ? gameRef.current.batGroup.position.x : 0;

        const dxSpan = document.getElementById('telemetry-delta-x') || document.getElementById('settings-delta-x');
        const dySpan = document.getElementById('telemetry-delta-y') || document.getElementById('settings-delta-y');
        const dzSpan = document.getElementById('telemetry-delta-z') || document.getElementById('settings-delta-z');
        const posxSpan = document.getElementById('telemetry-pos-x') || document.getElementById('settings-pos-x');

        if (dxSpan) dxSpan.textContent = deltaX.toFixed(3);
        if (dySpan) dySpan.textContent = deltaY.toFixed(3);
        if (dzSpan) dzSpan.textContent = deltaZ.toFixed(3);
        if (posxSpan) posxSpan.textContent = targetPosX.toFixed(3);
      }

      animId = requestAnimationFrame(drawRadar);
    };

    drawRadar();
    return () => cancelAnimationFrame(animId);
  }, [status]);

  const triggerBowl = () => {
    if (gameRef.current) {
      const totalLimit = oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6;
      const currentScore = gameRef.current.score || 0;
      const currentWickets = (gameRef.current.runsLog || []).filter(x => x === 'W').length;
      
      const isOver = 
        (mode === 'chase' && (currentScore >= targetScore || ballsRef.current >= totalLimit)) ||
        (mode === 'survival' && currentWickets >= 1);
        
      if (isOver) {
        return; // Block bowling if game is already over
      }

      setHitSpeed('');
      
      let speedKmH = slidersRef.current.speed;
      let lengthParam = slidersRef.current.length;
      let lineParam = slidersRef.current.line;
      let movementParam = slidersRef.current.movement;

      let rngX = Math.random();
      let rngY = Math.random();
      let rngSpin = Math.random();

      if (mode === 'chase' || mode === 'survival') {
        const overIndex = Math.floor(ballsRef.current / 6);
        const ballIndex = ballsRef.current % 6;
        const bowler = getBowlerForOver(overIndex, matchSeed);
        const ballParams = getBallParams(overIndex, ballIndex, matchSeed, bowler.classKey);
        
        speedKmH = ballParams.speed;
        lengthParam = ballParams.movement === 'none' ? (ballParams.length === 'bouncer' ? 'good' : ballParams.length) : ballParams.length; // Spinners don't have bouncers
        lineParam = ballParams.line;
        movementParam = ballParams.movement;
        
        rngX = ballParams.rngVal1;
        rngY = ballParams.rngVal2;
        rngSpin = ballParams.rngVal3;

        // Sync local React states to update the options card visually
        setSliderSpeed(Math.round(speedKmH));
        setDeliveryLength(lengthParam);
        setDeliveryLine(lineParam);
        setDeliveryMovement(movementParam);
      } else if (isRandomizedRef.current) {
        // Random speed between 40 and 75 km/h
        speedKmH = 40 + Math.random() * 35;

        // Length variations (excluding bouncer)
        const lengths = ['yorker', 'full', 'good', 'short'];
        lengthParam = lengths[Math.floor(Math.random() * lengths.length)];

        // Line variations (middle stump, off stump, outside off)
        const lines = ['outside-off', 'off', 'middle'];
        lineParam = lines[Math.floor(Math.random() * lines.length)];

        // Random movement/spin combination
        const movements = ['none', 'inswing', 'outswing', 'seam-off', 'off-spin', 'leg-spin'];
        movementParam = movements[Math.floor(Math.random() * movements.length)];

        // Sync local React states to update the options card visually
        setSliderSpeed(Math.round(speedKmH));
        setDeliveryLength(lengthParam);
        setDeliveryLine(lineParam);
        setDeliveryMovement(movementParam);
      }

      // Convert km/h to m/s for physics engine
      const speed = speedKmH / 3.6;

      // Map lineParam to targetX (positive is off-side / right for RH batsman)
      let targetX = 0;
      if (lineParam === 'outside-off') targetX = 0.25 + rngX * 0.11; // well within horizontal bat reach (0.25 to 0.36)
      else if (lineParam === 'off') targetX = 0.11 + rngX * 0.11; // close off-stump range (0.11 to 0.22)
      else if (lineParam === 'middle') targetX = -0.05 + rngX * 0.1; // middle-stump range (-0.05 to 0.05)
      else if (lineParam === 'leg') targetX = -0.15 - rngX * 0.15;
      else if (lineParam === 'outside-leg') targetX = -0.35 - rngX * 0.15;

      // Map lengthParam to realistic hitting height targetY at crease Z = 9.4
      let targetY = 0.65;
      if (lengthParam === 'yorker') targetY = 0.15 + rngY * 0.1;
      else if (lengthParam === 'full') targetY = 0.4 + rngY * 0.15;
      else if (lengthParam === 'good') targetY = 0.75 + rngY * 0.15;
      else if (lengthParam === 'short') targetY = 1.25 + rngY * 0.15;
      else if (lengthParam === 'bouncer') targetY = 1.65 + rngY * 0.25;

      // Map movementParam to spinType and spinVal
      let spinType = 'none';
      let spinVal = 0;
      if (movementParam === 'inswing') {
        spinType = 'swing';
        spinVal = -0.7 - rngSpin * 0.6; // swing in to RH batsman (left)
      } else if (movementParam === 'outswing') {
        spinType = 'swing';
        spinVal = 0.7 + rngSpin * 0.6; // swing away from RH batsman (right)
      } else if (movementParam === 'seam-off') {
        spinType = 'seam-off';
        spinVal = -0.35 - rngSpin * 0.25; // cuts in on bounce
      } else if (movementParam === 'seam-leg') {
        spinType = 'seam-leg';
        spinVal = 0.35 + rngSpin * 0.25; // cuts away on bounce
      } else if (movementParam === 'off-spin') {
        spinType = 'off-spin';
        spinVal = -0.65 - rngSpin * 0.45; // off-spinner sharp break
      } else if (movementParam === 'leg-spin') {
        spinType = 'leg-spin';
        spinVal = 0.65 + rngSpin * 0.45; // leg-spinner sharp break
      }

      gameRef.current.bowl(speed, targetY, targetX, spinType, spinVal, lengthParam);
    }
  };

  const resetGame = () => {
    if (gameRef.current) {
      gameRef.current.score = 0;
      gameRef.current.balls = 0;
      gameRef.current.runsLog = [];
      gameRef.current.ballInFlight = false;
      gameRef.current.ballFlightTime = 0;
      if (gameRef.current.pitchMarker) {
        gameRef.current.pitchMarker.visible = false;
      }
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      setStatusMsg('Game reset. Pitch a ball!');
      setMatchSeed(Math.random().toString(36).substr(2, 9).toUpperCase());
    }
  };

  const handleTransportToggle = (mode) => {
    setTransportMode(mode);
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('change-transport', mode);
    }
  };

  const getActiveBowler = () => {
    if (mode === 'chase' || mode === 'survival') {
      const overIndex = Math.floor(balls / 6);
      return getBowlerForOver(overIndex, matchSeed);
    }
    return { name: 'M. STARC', type: 'FAST BOWLER' };
  };
  const activeBowler = getActiveBowler();

  const pairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}`
      : `${window.location.origin}/cricket.html?room=${roomCode}`
  ) : '';
  const strikeRate = balls > 0 ? ((score / balls) * 100).toFixed(1) : '0.0';
  const wickets = runsLog.filter(x => x === 'W').length;
  const oversStr = Math.floor(balls / 6) + '.' + (balls % 6);
  const totalLimit = oversLimit === 'unlimited' ? Infinity : parseInt(oversLimit) * 6;
  
  const targetScore = gameModeConfig?.target || 0;
  const isGameOver = 
    (mode === 'chase' && (score >= targetScore || balls >= totalLimit)) ||
    (mode === 'survival' && wickets >= 1);
  const didWinChase = mode === 'chase' && score >= targetScore;

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950 text-slate-100">
      


      {/* Disconnection Warning Overlay */}
      {status === 'controller-disconnected' && (
        <div className="absolute inset-0 bg-[rgba(25,18,36,0.85)] backdrop-blur-md z-[9999] flex justify-center items-center p-6">
          <div 
            className="flex flex-col items-center text-center gap-5 p-8 border-4 border-black" 
            style={{ 
              borderRadius: '24px', 
              boxShadow: '0 12px 0 var(--ink)', 
              maxWidth: '400px', 
              width: '90%',
              backgroundColor: 'var(--cream)',
              color: 'var(--ink)'
            }}
          >
            <AlertTriangle className="w-16 h-16 text-rose-500 animate-bounce" style={{ filter: 'drop-shadow(2px 2px 0 var(--ink))' }} />
            
            <h2 className="text-2xl font-black uppercase tracking-wider text-rose-500" style={{ fontFamily: "'Baloo 2', sans-serif", margin: 0 }}>
              Connection Lost
            </h2>
            
            <p className="text-xs font-bold leading-relaxed" style={{ color: 'var(--ink)', opacity: 0.85, margin: 0 }}>
              The phone controller was disconnected. Please check that the app is still open on your phone or scan the QR code to pair again.
            </p>

            <div className="swing-qr-glow-frame flex items-center justify-center p-3.5" style={{ border: '3.5px solid var(--ink)', borderRadius: '16px', backgroundColor: '#000000' }}>
              <QRCodeCanvas value={pairingUrl} size={150} bgColor="#000000" fgColor="#ffffff" />
            </div>

            {roomCode && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem', width: '100%' }}>
                <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wider">Pairing Code</span>
                <div 
                  style={{ 
                    fontFamily: "'Space Grotesk', sans-serif", 
                    fontSize: '1.5rem', 
                    fontWeight: '900', 
                    letterSpacing: '0.15em', 
                    color: 'var(--coral)',
                    backgroundColor: '#ffffff',
                    border: '2.5px solid var(--ink)',
                    borderRadius: '12px',
                    padding: '4px 12px',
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

            <button
              onClick={() => {
                setControlMode('mouse');
                if (gameRef.current) gameRef.current.setControlMode('mouse');
                setStatus('playing');
                setStatusMsg('Desktop Mouse control active!');
              }}
              style={{
                backgroundColor: 'var(--sun)',
                color: 'var(--ink)',
                border: '2.5px solid var(--ink)',
                borderRadius: '999px',
                padding: '12px 24px',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '900',
                fontSize: '0.9rem',
                textTransform: 'uppercase',
                boxShadow: '0 4px 0 var(--ink)',
                cursor: 'pointer',
                width: '100%',
                transition: 'transform 0.1s, box-shadow 0.1s',
                marginTop: '6px'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1.5px)';
                e.currentTarget.style.boxShadow = '0 5.5px 0 var(--ink)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
              }}
            >
              Switch to Mouse Control instead
            </button>
          </div>
        </div>
      )}

      {/* Playing / Three.js Arena screen */}
      {status === 'playing' && (
        <div className="w-full h-full absolute inset-0 z-0">
          {/* Game Canvas Container */}
          <div ref={gameContainerRef} className="w-full h-full absolute inset-0 z-0" />

          {/* LEFT COLUMN: REDESIGNED NETS SIMULATOR OPTIONS PANEL (ONLY IN NETS MODE) */}
          {mode === 'practice' && (
            <div className="absolute left-6 z-10 pointer-events-auto flex flex-col gap-3" style={{ width: '290px', top: 0, bottom: '96px', margin: 'auto 0', height: 'fit-content' }}>
              <div className="nets-options-card">
                
                {/* Reset Match Button */}
                <button
                  onClick={resetGame}
                  className="nets-btn-reset"
                >
                  Reset Match
                </button>

                {/* Random Delivery */}
                <label className="nets-label-box select-none cursor-pointer">
                  <span className="font-black text-xs uppercase tracking-wide">Random Delivery</span>
                  <input
                    type="checkbox"
                    checked={isRandomized}
                    onChange={(e) => setIsRandomized(e.target.checked)}
                    className="accent-[var(--purple)] h-4 w-4 cursor-pointer"
                  />
                </label>

                {/* Speed Slider */}
                <div className="nets-slider-box">
                  <div className="flex justify-between font-black text-xs uppercase tracking-wide">
                    <span>Speed:</span>
                    <span className="text-[var(--purple)]">{sliderSpeed} KM/H</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="140"
                    step="1"
                    value={sliderSpeed}
                    disabled={isRandomized}
                    onChange={(e) => setSliderSpeed(parseInt(e.target.value))}
                    className="w-full cursor-pointer h-1.5 accent-[var(--purple)]"
                  />
                </div>

                {/* Dropdowns Group */}
                <div className="flex flex-col gap-1">
                  {/* Length */}
                  <div className="nets-select-row">
                    <span className="font-black text-xs uppercase tracking-wide">Length</span>
                    <select
                      value={deliveryLength}
                      disabled={isRandomized}
                      onChange={(e) => setDeliveryLength(e.target.value)}
                      className="nets-select-input"
                    >
                      <option value="yorker">Yorker</option>
                      <option value="full">Full Length</option>
                      <option value="good">Good Length</option>
                      <option value="short">Short Ball</option>
                      <option value="bouncer">Bouncer</option>
                    </select>
                  </div>

                  {/* Line */}
                  <div className="nets-select-row">
                    <span className="font-black text-xs uppercase tracking-wide">Line</span>
                    <select
                      value={deliveryLine}
                      disabled={isRandomized}
                      onChange={(e) => setDeliveryLine(e.target.value)}
                      className="nets-select-input"
                    >
                      <option value="outside-off">Outside Off</option>
                      <option value="off">Off Stump</option>
                      <option value="middle">Middle Stump</option>
                      <option value="leg">Leg Stump</option>
                      <option value="outside-leg">Outside Leg</option>
                    </select>
                  </div>

                  {/* Spin */}
                  <div className="nets-select-row">
                    <span className="font-black text-xs uppercase tracking-wide">Spin/Cut</span>
                    <select
                      value={deliveryMovement}
                      disabled={isRandomized}
                      onChange={(e) => setDeliveryMovement(e.target.value)}
                      className="nets-select-input"
                    >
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

              </div>
            </div>
          )}



          {/* TV-BROADCAST HUD SCOREBOARD TICKER (REDESIGNED SEGMENTED STYLE) */}
          <div className="absolute inset-x-0 bottom-0 z-20 pointer-events-auto p-4 flex items-center justify-between gap-4 w-full" style={{ fontFamily: "'Nunito', sans-serif" }}>
            {/* Segmented Scoreboard Bar */}
            <div className="flex-1 flex items-stretch border-3 border-black shadow-[4px_4px_0px_var(--ink)] overflow-hidden" style={{ height: '64px' }}>
              
              {/* Segment 1: Runs / Wickets (Dark blue/ink background) */}
              <div className="flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'var(--ink)', width: '130px', minWidth: '130px', flexShrink: 0 }}>
                <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '2rem', fontWeight: 900, lineHeight: 1 }}>
                  {score}<span className="opacity-60 mx-2">/</span>{wickets}
                </div>
              </div>

              {/* Segment 2: Striker Batter Details (Darker grey/blue background) */}
              <div className="flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: '#334155' }}>
                {/* Row 1 */}
                <div className="flex items-baseline justify-between h-[28px]">
                  <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                    {playerName || 'GUEST'}
                  </div>
                  <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {score} <span className="text-xs text-slate-400 font-normal" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                  </div>
                </div>
                {/* Row 2 */}
                <div className="flex items-center justify-between h-[20px]">
                  <div className="text-[9px] font-black tracking-wider flex items-center gap-1" style={{ color: 'var(--cream)' }}>
                    {runsLog.length === 0 ? (
                      <span>WAITING BALL</span>
                    ) : (
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        {runsLog.slice(-6).map((run, idx) => (
                          <span
                            key={idx}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '20px',
                              height: '20px',
                              minWidth: '20px',
                              minHeight: '20px',
                              borderRadius: '4px',
                              border: '2px solid var(--ink)',
                              backgroundColor:
                                run === 6 ? 'var(--purple)' :
                                run === 4 ? 'var(--sky)' :
                                run === 'W' ? 'var(--coral)' : '#ffffff',
                              color: run === 'W' || run === 6 ? '#ffffff' : 'var(--ink)',
                              fontFamily: "'Baloo 2', sans-serif",
                              fontSize: '12px',
                              fontWeight: '800',
                              lineHeight: 1,
                              boxSizing: 'border-box'
                            }}
                          >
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

              {/* Segment 3: Bowler Details (Cream/off-white background) */}
              <div className="flex-1 flex flex-col justify-between py-2 px-4 text-left border-l-2 border-black" style={{ backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
                {/* Row 1 */}
                <div className="flex items-baseline justify-between h-[28px]">
                  <div className="text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                    {activeBowler.name}
                  </div>
                  <div className="text-lg font-black font-mono leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    0-{score}
                  </div>
                </div>
                {/* Row 2 */}
                <div className="flex items-center justify-between h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider text-slate-500">
                    {activeBowler.type}
                  </div>
                  <div className="text-[8px] font-bold text-slate-500 font-mono">
                    Overs: {oversStr}
                  </div>
                </div>
              </div>

              {/* Segment 4: Run Rate (Purple/blue background) */}
              <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '110px' }}>
                {/* Row 1 */}
                <div className="flex items-baseline justify-center h-[28px]">
                  <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}
                  </div>
                </div>
                {/* Row 2 */}
                <div className="flex items-center justify-center h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>
                    RUN RATE
                  </div>
                </div>
              </div>

              {/* Segment 5: Overs Completed (Purple/blue background) */}
              <div className="flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'var(--purple)', minWidth: '100px' }}>
                {/* Row 1 */}
                <div className="flex items-baseline justify-center h-[28px]">
                  <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {oversStr}
                  </div>
                </div>
                {/* Row 2 */}
                <div className="flex items-center justify-center h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>
                    OVERS
                  </div>
                </div>
              </div>

            </div>

            {/* Pitch Ball Button */}
            <button
              onClick={triggerBowl}
              className="pairing-btn-action px-6 py-4 flex items-center gap-2 font-black uppercase border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
              style={{
                backgroundColor: 'var(--green)',
                color: '#fff',
                textShadow: '1px 1px 0px var(--ink)',
                fontSize: '1.1rem',
                height: '64px',
                borderRadius: 0
              }}
            >
              <Play className="w-5 h-5 fill-current" /> PITCH BALL (SPACE)
            </button>
          </div>

          {/* Innings Completed Game Over Overlay */}
          {isGameOver && (
            <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center z-50 pointer-events-auto p-4">
              <div 
                className="border-4 border-black p-8 max-w-sm w-full text-center shadow-[8px_8px_0px_var(--ink)] text-[var(--ink)] flex flex-col gap-6" 
                style={{ backgroundColor: 'var(--cream)', fontFamily: "'Space Grotesk', sans-serif" }}
              >
                <div>
                  {mode === 'chase' ? (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: didWinChase ? 'var(--green)' : 'var(--coral)' }}>
                        {didWinChase ? 'Target Achieved!' : 'Innings Over'}
                      </span>
                      <h2 className="text-3xl font-black uppercase tracking-tight text-[var(--ink)] mt-3" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        {didWinChase ? 'You Won!' : 'You Lost'}
                      </h2>
                      <p className="text-sm font-bold text-slate-700 mt-1">
                        Chased: {score}/{wickets} (Target: {targetScore})
                      </p>
                    </>
                  ) : mode === 'survival' ? (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: 'var(--coral)' }}>
                        Out! Game Over
                      </span>
                      <h2 className="text-3xl font-black uppercase tracking-tight text-[var(--ink)] mt-3" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        Survived {balls} Balls
                      </h2>
                      <p className="text-sm font-bold text-slate-700 mt-1">Final Score: {score} Runs</p>
                    </>
                  ) : (
                    <>
                      <span className="inline-block px-3 py-1 border-2 border-black text-xs font-black uppercase tracking-widest text-white" style={{ backgroundColor: 'var(--purple)' }}>
                        Innings Completed
                      </span>
                      <h2 className="text-3xl font-black uppercase tracking-tight text-[var(--ink)] mt-3" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        Score: {score}/{wickets}
                      </h2>
                      <p className="text-sm font-bold text-slate-700 mt-1">Completed in {oversStr} overs</p>
                    </>
                  )}
                </div>
                
                {/* Stats list */}
                <div className="bg-white border-3 border-black p-4 text-left text-xs font-bold flex flex-col gap-3 shadow-[4px_4px_0px_var(--ink)]">
                  <div className="flex justify-between items-center border-b border-slate-200 pb-1.5">
                    <span className="text-slate-600">Run Rate:</span>
                    <span className="text-[var(--ink)] font-black text-sm">{balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-slate-200 pb-1.5">
                    <span className="text-slate-600">Sixes (6s):</span>
                    <span className="font-black text-sm" style={{ color: 'var(--purple)' }}>{runsLog.filter(x => x === 6).length}</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-slate-200 pb-1.5">
                    <span className="text-slate-600">Boundaries (4s):</span>
                    <span className="font-black text-sm" style={{ color: 'var(--sky)' }}>{runsLog.filter(x => x === 4).length}</span>
                  </div>
                  {mode !== 'survival' && (
                    <div className="flex justify-between items-center">
                      <span className="text-slate-600">Wickets Lost:</span>
                      <span className="font-black text-sm" style={{ color: 'var(--coral)' }}>{wickets}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 mt-2">
                  {mode === 'survival' && (
                    <button
                      onClick={() => {
                        const txt = `I survived ${balls} balls and scored ${score} runs as ${playerName || 'GUEST'} in Survival Mode in Cricket Simulator! Can you beat me?`;
                        navigator.clipboard.writeText(txt);
                        alert('Score copied to clipboard! Share it with your friends.');
                      }}
                      className="w-full py-3 text-white font-black text-sm uppercase tracking-wider border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
                      style={{ backgroundColor: 'var(--purple)' }}
                    >
                      Share Score
                    </button>
                  )}
                  
                  <button
                    onClick={resetGame}
                    className="w-full py-3 text-white font-black text-sm uppercase tracking-wider border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
                    style={{ backgroundColor: 'var(--green)' }}
                  >
                    Play Again
                  </button>

                  <button
                    onClick={() => {
                      if (onBackToMenu) {
                        onBackToMenu();
                      } else {
                        window.location.reload();
                      }
                    }}
                    className="w-full py-3 bg-white hover:bg-slate-100 text-[var(--ink)] font-black text-sm uppercase tracking-wider border-3 border-black shadow-[4px_4px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition"
                  >
                    Main Menu
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      )}

      {/* TOP-RIGHT CONTROLS: SETTINGS & FIELD MAP ├óΓé¼ΓÇ¥ rendered at root level above canvas */}
      {/* ├óΓÇ¥Γé¼├óΓÇ¥Γé¼ GAME HUD OVERLAYS via Portal (renders directly into document.body) ├óΓÇ¥Γé¼├óΓÇ¥Γé¼ */}
      {ReactDOM.createPortal(
        <>
          {/* TOP-RIGHT: SETTINGS BUTTON + FIELD MAP */}
          {status === 'playing' && (
            <div
              style={{
                position: 'fixed',
                top: '24px',
                right: '24px',
                zIndex: 9000,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <button
                onClick={() => setShowSettings(true)}
                className="settings-trigger-btn"
              >
                SETTINGS
              </button>

              <div className="flex flex-col items-center">
                <div className="field-map-container">
                  <canvas
                    ref={radarCanvasRef}
                    width="120"
                    height="120"
                    className="rounded-full"
                  />
                </div>
                <span className="field-map-label">FIELD MAP</span>
              </div>
            </div>
          )}

          {/* SETTINGS MODAL */}
          {showSettings && (
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 9100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', background: 'rgba(2,6,23,0.80)', backdropFilter: 'blur(4px)' }}
            >
              <div className="settings-modal-card w-full max-w-md flex flex-col max-h-[90vh]">
                {/* Modal Header */}
                <div className="settings-modal-header">
                  <span>Game Settings</span>
                  <button
                    onClick={() => setShowSettings(false)}
                    className="settings-modal-close"
                  >
                    Γ£ò
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-3 flex flex-col overflow-y-auto" style={{ gap: '8px', minHeight: 0 }}>

                  {/* Batter Input Selection */}
                  <div className="settings-row-card" style={{ marginBottom: 0 }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)', marginBottom: '4px' }}>
                      Batter Input
                    </span>
                    <div className="settings-input-group" style={{ marginTop: '4px' }}>
                      {['phone', 'mouse', 'keyboard'].map((m) => (
                        <button
                          key={m}
                          onClick={() => {
                            setControlMode(m);
                            if (gameRef.current) gameRef.current.setControlMode(m);
                            setStatusMsg(`Input: ${m.toUpperCase()}`);
                          }}
                          className={`settings-input-btn ${controlMode === m ? 'settings-input-btn-active' : ''}`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>

                    {controlMode === 'phone' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-bold text-slate-500">Phone Status:</span>
                          <span className={`font-black uppercase flex items-center gap-1 ${status !== 'controller-disconnected' ? 'text-emerald-500' : 'text-rose-500'}`}>
                            <span style={{ fontSize: '0.75rem', lineHeight: 1 }}>ΓùÅ</span> {status !== 'controller-disconnected' ? 'CONNECTED' : 'DISCONNECTED'}
                          </span>
                        </div>

                        <button
                          onClick={() => setShowPairingQr(true)}
                          className="settings-btn-action w-full text-xs"
                        >
                          Show Pairing QR for Reconnection
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Visual Paths Options */}
                  <div className="settings-row-card" style={{ marginBottom: 0 }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)', marginBottom: '8px' }}>
                      Visual Paths
                    </span>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <label className="flex items-center justify-between cursor-pointer select-none text-xs">
                        <span className="font-bold text-slate-600">Hologram Path (Blue)</span>
                        <input
                          type="checkbox"
                          checked={showPreviewPath}
                          onChange={(e) => setShowPreviewPath(e.target.checked)}
                          className="accent-[var(--purple)] h-4 w-4 cursor-pointer"
                        />
                      </label>

                      <label className="flex items-center justify-between cursor-pointer select-none text-xs">
                        <span className="font-bold text-slate-600">Hit Trace Path (Red)</span>
                        <input
                          type="checkbox"
                          checked={showHitPath}
                          onChange={(e) => setShowHitPath(e.target.checked)}
                          className="accent-[var(--purple)] h-4 w-4 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Camera FOV Option */}
                  <div className="settings-row-card" style={{ marginBottom: 0 }}>
                    <div className="flex justify-between items-center" style={{ marginBottom: '6px' }}>
                      <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)' }}>
                        Camera FOV
                      </span>
                      <span className="font-mono text-xs font-bold text-slate-500">{fov}┬░</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] font-bold text-slate-400">Narrow</span>
                      <input
                        type="range"
                        min="45"
                        max="90"
                        value={fov}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          setFov(val);
                          if (gameRef.current && gameRef.current.camera) {
                            gameRef.current.camera.fov = val;
                            gameRef.current.camera.updateProjectionMatrix();
                          }
                        }}
                        style={{ accentColor: 'var(--purple)', cursor: 'pointer', flex: 1 }}
                      />
                      <span className="text-[10px] font-bold text-slate-400">Wide</span>
                    </div>
                  </div>

                  {/* Calibration & Telemetry Section */}
                  <div className="settings-row-card" style={{ marginBottom: 0 }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: 'var(--ink)', marginBottom: '6px' }}>
                      Calibration &amp; Telemetry
                    </span>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' }} className="font-mono text-[11px] text-slate-600">
                      <div className="flex justify-between">
                        <span>FPS:</span>
                        <span className="font-bold text-[var(--ink)]">{fps} fps</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Average Latency:</span>
                        <span className="font-bold text-[var(--ink)]">{ping} ms</span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setShowTutorial(true);
                        setShowSettings(false);
                      }}
                      className="settings-btn-action w-full"
                    >
                      Show Calibration Tutorial
                    </button>
                  </div>

                  {/* Exit to Main Menu */}
                  <button
                    onClick={() => {
                      if (onBackToMenu) {
                        onBackToMenu();
                      } else {
                        window.location.reload();
                      }
                    }}
                    className="settings-btn-action settings-btn-danger w-full text-center"
                    style={{ marginTop: '4px' }}
                  >
                    Exit to Main Lobby
                  </button>

                </div>
              </div>
            </div>
          )}

          {/* PAIRING QR MODAL POPUP */}
          {showPairingQr && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(45, 36, 64, 0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 9500
              }}
              onClick={() => setShowPairingQr(false)}
            >
              <div
                style={{
                  backgroundColor: '#ffffff',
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
                  boxSizing: 'border-box'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Close Button X */}
                <button
                  onClick={() => setShowPairingQr(false)}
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
                  Γ£ò
                </button>

                <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>
                  Pair Controller
                </h2>

                <div className="swing-qr-glow-frame flex items-center justify-center p-3" style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', backgroundColor: '#000000' }}>
                  <QRCodeCanvas
                    value={pairingUrl || 'https://swing.gg'}
                    size={160}
                    bgColor="#000000"
                    fgColor="#ffffff"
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

                <span className="text-xs font-bold leading-relaxed text-center" style={{ color: '#475569', fontFamily: "'Space Grotesk', sans-serif" }}>
                  Scan this QR code with your phone browser to pair it as a motion controller bat handle.
                </span>

                <button
                  onClick={() => setShowPairingQr(false)}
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
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {/* TUTORIAL MODAL */}
          {showTutorial && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 9100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', background: 'rgba(2,6,23,0.85)', backdropFilter: 'blur(4px)' }}>
              <div className="glass-panel max-w-md w-full p-6 border-slate-800 flex flex-col gap-6 relative text-left">
                <button
                  onClick={() => setShowTutorial(false)}
                  className="absolute top-4 right-4 text-slate-400 hover:text-slate-100 font-bold text-lg border-none bg-transparent cursor-pointer"
                >
                  Γ£ò
                </button>
                <div>
                  <h2 className="text-xl font-bold text-blue-400 border-b border-slate-800 pb-2 mb-4 flex items-center gap-2">
                    <Smartphone className="w-5 h-5 text-blue-400" />
                    How to Set Up &amp; Calibrate
                  </h2>

                  <div className="flex items-start gap-4 mb-4">
                    <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">1</div>
                    <div>
                      <h3 className="font-semibold text-sm text-slate-200">Hold like a Bat Handle</h3>
                      <p className="text-xs text-slate-400 mt-0.5">Hold your phone vertically in portrait mode, exactly like you are holding the handle of a cricket bat.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-4 mb-4">
                    <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">2</div>
                    <div>
                      <h3 className="font-semibold text-sm text-slate-200">Point at the Monitor</h3>
                      <p className="text-xs text-slate-400 mt-0.5">Stand facing your monitor, and point the top of your phone directly at the game screen. Keep it steady.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-4">
                    <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">3</div>
                    <div>
                      <h3 className="font-semibold text-sm text-slate-200">Tap "Calibrate Bat"</h3>
                      <p className="text-xs text-slate-400 mt-0.5">Tap the blue <strong>Calibrate</strong> button on your phone screen to sync the bat angle. Recalibrate anytime if it drifts!</p>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setShowTutorial(false)}
                  className="btn-primary py-2.5 text-sm font-bold w-full"
                >
                  Got it!
                </button>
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
