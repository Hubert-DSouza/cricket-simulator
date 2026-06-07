import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { CricketGame } from '../game/CricketGame';
import { Play, RotateCcw, Smartphone, HelpCircle, AlertTriangle, Activity } from 'lucide-react';

function GameScreen() {
  const [roomCode, setRoomCode] = useState('');
  const [localIp, setLocalIp] = useState('');
  const [status, setStatus] = useState('waiting-for-pairing'); // waiting-for-pairing, playing, controller-disconnected
  const [controlMode, setControlMode] = useState('phone'); // phone, mouse, keyboard
  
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
  const [oversLimit, setOversLimit] = useState('1');
  const oversLimitRef = useRef('1');
  useEffect(() => {
    oversLimitRef.current = oversLimit;
  }, [oversLimit]);

  const [isRandomized, setIsRandomized] = useState(false);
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

  // Initialize socket connection & room
  useEffect(() => {
    const socket = io(window.location.origin, {
      secure: true,
      rejectUnauthorized: false
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('create-room');
    });

    socket.on('room-created', ({ roomCode, localIp }) => {
      setRoomCode(roomCode);
      setLocalIp(localIp);
    });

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
      setStatus('playing');
      setControlMode('phone');
      setStatusMsg('Controller connected! Calibrate and swing!');
      setDiagnosticsLog('Ctrl Connected');
      
      socket.emit('change-transport', transportModeRef.current);
      initiateWebRTC();
    });

    socket.on('controller-disconnected', () => {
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
      socket.disconnect();
      clearInterval(statsInterval);
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      if (webrtcPingIntervalRef.current) {
        clearInterval(webrtcPingIntervalRef.current);
      }
    };
  }, []); // Empty dependency array means socket never disconnects on controlMode toggle!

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
      });
      game.setControlMode(controlMode);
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
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Draw 2-run boundary circle (10m radius)
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.4)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 10 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Draw 1-run boundary circle (4m radius)
      ctx.beginPath();
      ctx.arc(cx, cy, 4 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]); // Reset line dash for other drawings

      // Pitch styling centered on field center Z=4.0 (pitch runs from Z=-11.2 to Z=10.5)
      ctx.fillStyle = 'rgba(234, 179, 8, 0.25)';
      ctx.fillRect(cx - (1.52 * scale), cy - (15.2 * scale), 3.04 * scale, 21.7 * scale);

      // Draw wickets
      ctx.fillStyle = '#d97706';
      // Batsman stumps at Z = 10.5
      ctx.fillRect(cx - 2, cy + (6.5 * scale) - 2, 4, 4);
      // Bowler stumps/machine at Z = -11.2
      ctx.fillRect(cx - 2, cy - (15.2 * scale) - 2, 4, 4);

      // Draw fielders relative to field center Z = 4.0
      if (gameRef.current && gameRef.current.fielders) {
        ctx.fillStyle = '#3b82f6';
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
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Batsman (Player) at Z = 9.4 relative to field center Z = 4.0
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(cx, cy + (5.4 * scale), 4, 0, Math.PI * 2);
      ctx.fill();

      animId = requestAnimationFrame(drawRadar);
    };

    drawRadar();
    return () => cancelAnimationFrame(animId);
  }, [status]);

  const triggerBowl = () => {
    if (gameRef.current) {
      const totalLimit = oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6;
      if (ballsRef.current >= totalLimit) {
        return; // Block bowling if limit is reached
      }

      setHitSpeed('');
      
      let speedKmH = slidersRef.current.speed;
      let lengthParam = slidersRef.current.length;
      let lineParam = slidersRef.current.line;
      let movementParam = slidersRef.current.movement;

      if (isRandomizedRef.current) {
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
      if (lineParam === 'outside-off') targetX = 0.25 + Math.random() * 0.11; // well within horizontal bat reach (0.25 to 0.36)
      else if (lineParam === 'off') targetX = 0.11 + Math.random() * 0.11; // close off-stump range (0.11 to 0.22)
      else if (lineParam === 'middle') targetX = -0.05 + Math.random() * 0.1; // middle-stump range (-0.05 to 0.05)
      else if (lineParam === 'leg') targetX = -0.15 - Math.random() * 0.15;
      else if (lineParam === 'outside-leg') targetX = -0.35 - Math.random() * 0.15;

      // Map lengthParam to realistic hitting height targetY at crease Z = 9.4
      let targetY = 0.65;
      if (lengthParam === 'yorker') targetY = 0.15 + Math.random() * 0.1;
      else if (lengthParam === 'full') targetY = 0.4 + Math.random() * 0.15;
      else if (lengthParam === 'good') targetY = 0.75 + Math.random() * 0.15;
      else if (lengthParam === 'short') targetY = 1.25 + Math.random() * 0.15;
      else if (lengthParam === 'bouncer') targetY = 1.65 + Math.random() * 0.25;

      // Map movementParam to spinType and spinVal
      let spinType = 'none';
      let spinVal = 0;
      if (movementParam === 'inswing') {
        spinType = 'swing';
        spinVal = -0.7 - Math.random() * 0.6; // swing in to RH batsman (left)
      } else if (movementParam === 'outswing') {
        spinType = 'swing';
        spinVal = 0.7 + Math.random() * 0.6; // swing away from RH batsman (right)
      } else if (movementParam === 'seam-off') {
        spinType = 'seam-off';
        spinVal = -0.35 - Math.random() * 0.25; // cuts in on bounce
      } else if (movementParam === 'seam-leg') {
        spinType = 'seam-leg';
        spinVal = 0.35 + Math.random() * 0.25; // cuts away on bounce
      } else if (movementParam === 'off-spin') {
        spinType = 'off-spin';
        spinVal = -0.65 - Math.random() * 0.45; // off-spinner sharp break
      } else if (movementParam === 'leg-spin') {
        spinType = 'leg-spin';
        spinVal = 0.65 + Math.random() * 0.45; // leg-spinner sharp break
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
    }
  };

  const handleTransportToggle = (mode) => {
    setTransportMode(mode);
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('change-transport', mode);
    }
  };

  const pairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? `${window.location.protocol}//${localIp}:${window.location.port}/?room=${roomCode}`
      : `${window.location.origin}/?room=${roomCode}`
  ) : '';
  const strikeRate = balls > 0 ? ((score / balls) * 100).toFixed(1) : '0.0';
  const wickets = runsLog.filter(x => x === 'W').length;
  const oversStr = Math.floor(balls / 6) + '.' + (balls % 6);
  const totalLimit = oversLimit === 'unlimited' ? Infinity : parseInt(oversLimit) * 6;
  const isGameOver = balls >= totalLimit;

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col bg-slate-950 text-slate-100">
      
      {/* Waiting screen for Room Pairing */}
      {/* Waiting screen for Room Pairing */}
      {status === 'waiting-for-pairing' && (
        <div className="z-10 flex-1 flex flex-col justify-center items-center p-6 text-center max-w-xl mx-auto gap-8">
          <div className="flex flex-col items-center gap-3">
            <div className="w-16 h-16 rounded-full border border-blue-500/30 flex items-center justify-center bg-blue-500/10 shadow-lg shadow-blue-500/10">
              <Activity className="w-8 h-8 text-blue-400 animate-pulse" />
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-indigo-300">
              CRICKET SIMULATOR
            </h1>
            <p className="text-slate-400 text-sm">Motion-Controlled First-Person Batting Simulator</p>
          </div>

          <div className="w-full glass-panel p-8 flex flex-col items-center gap-6 border-slate-800">
            {pairingUrl ? (
              <>
                <div className="p-3 bg-white rounded-xl shadow-2xl">
                  <QRCodeCanvas value={pairingUrl} size={190} />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-xs text-slate-500 uppercase tracking-widest font-mono">Pairing Code</span>
                  <span className="text-4xl font-black text-blue-400 tracking-wider font-mono">{roomCode}</span>
                </div>
                <div className="text-slate-400 text-xs leading-relaxed max-w-sm">
                  Scan the QR code with your phone or visit:
                  <div className="text-blue-400 font-mono mt-1 select-all break-all">{pairingUrl}</div>
                </div>

                <div className="flex flex-col gap-3 w-full border-t border-slate-800 pt-4 mt-2">
                  <button
                    onClick={() => setShowTutorial(true)}
                    className="btn-primary"
                    style={{
                      width: '100%',
                      padding: '10px 16px',
                      fontSize: '0.85rem',
                      background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                      boxShadow: '0 4px 12px rgba(37, 99, 235, 0.2)'
                    }}
                  >
                    View Calibration Guide
                  </button>
                </div>

                {/* Direct Play Options */}
                <div className="flex flex-col gap-2 mt-2 pt-4 border-t border-slate-800 w-full">
                  <span className="text-xs text-slate-500 font-mono uppercase tracking-wider">Or play directly on desktop:</span>
                  <div className="flex gap-3 w-full">
                    <button
                      onClick={() => {
                        setControlMode('mouse');
                        setStatus('playing');
                        setStatusMsg('Desktop Mouse control active!');
                      }}
                      className="btn-primary"
                      style={{ flex: 1, padding: '10px 16px', fontSize: '0.85rem' }}
                    >
                      Use Mouse Control
                    </button>
                    <button
                      onClick={() => {
                        setControlMode('keyboard');
                        setStatus('playing');
                        setStatusMsg('Desktop Keyboard control active (WASD/Arrows)!');
                      }}
                      className="btn-primary"
                      style={{ flex: 1, padding: '10px 16px', fontSize: '0.85rem', background: 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)', boxShadow: '0 4px 12px rgba(124, 58, 237, 0.3)' }}
                    >
                      Use Keyboard Control
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-3 py-8">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-sm text-slate-400">Spinning up secure room...</p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4 text-xs text-slate-500 leading-relaxed">
            <div className="flex gap-2 items-center justify-center">
              <Smartphone className="w-4 h-4 text-slate-400" />
              <span>Make sure phone and computer are on the same Wi-Fi network.</span>
            </div>
            <p className="text-amber-500/80 bg-amber-500/5 border border-amber-500/10 rounded-lg p-3">
              Note: Because we run local HTTPS, you will see a certificate warning on your mobile device. Click "Advanced" or "Show Details" and choose "Proceed/Trust Certificate" to continue.
            </p>
          </div>
        </div>
      )}

      {/* Disconnection Warning Overlay */}
      {status === 'controller-disconnected' && (
        <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex flex-col justify-center items-center gap-6 p-6">
          <AlertTriangle className="w-20 h-20 text-rose-500 animate-bounce-subtle" />
          <h2 className="text-3xl font-black text-rose-400 uppercase tracking-wide">Connection Lost</h2>
          <p className="text-slate-300 text-center max-w-md">
            The phone controller was disconnected. Please check that the app is still open on your phone or scan the QR code to pair again.
          </p>
          <div className="p-4 bg-white rounded-lg">
            <QRCodeCanvas value={pairingUrl} size={150} />
          </div>
          <span className="text-sm font-mono text-slate-400">Room: {roomCode}</span>
          <button
            onClick={() => {
              setControlMode('mouse');
              setStatus('playing');
              setStatusMsg('Desktop Mouse control active!');
            }}
            className="btn-primary mt-4"
          >
            Switch to Mouse Control instead
          </button>
        </div>
      )}

      {/* Playing / Three.js Arena screen */}
      {status === 'playing' && (
        <div className="w-full h-full relative flex-1">
          {/* Game Canvas Container */}
          <div ref={gameContainerRef} className="w-full h-full absolute inset-0 z-0" />

          {/* Premium UI Overlay HUD */}
          <div className="absolute inset-x-0 top-0 p-6 z-10 pointer-events-none flex flex-row flex-wrap justify-between items-start gap-4">
            
            {/* Left Side: Match Status Banner & Radar HUD */}
            <div className="flex flex-col gap-3 pointer-events-auto">
              <div className="glass-panel p-4 border-slate-800 flex flex-col gap-1 shadow-2xl">
                <span className="text-[10px] uppercase tracking-widest text-slate-500 font-mono block">Match Status</span>
                <span className="text-sm font-extrabold text-blue-400 uppercase tracking-wider">{statusMsg}</span>
              </div>
              
              {/* Radar Canvas HUD */}
              <div className="glass-panel p-3 border-slate-800 shadow-2xl flex flex-col items-center gap-1.5" style={{ width: '150px' }}>
                <span className="text-[9px] uppercase tracking-widest text-slate-500 font-mono">Radar HUD</span>
                <canvas 
                  ref={radarCanvasRef} 
                  width="120" 
                  height="120" 
                  className="bg-slate-950/80 border border-slate-850 rounded-full shadow-inner"
                />
              </div>

              {/* Telemetry / Latency Debug Overlay */}
              <div className="glass-panel p-3 border-slate-800 shadow-2xl flex flex-col gap-1 text-[10px] font-mono" style={{ width: '150px' }}>
                <span className="text-[9px] uppercase tracking-widest text-slate-500 font-bold mb-1 block text-center">Telemetry</span>
                <div className="flex justify-between">
                  <span>FPS:</span>
                  <span className="text-emerald-400 font-bold">{fps}</span>
                </div>
                <div className="flex justify-between">
                  <span>Sens Hz:</span>
                  <span className="text-blue-400 font-bold">{controlMode === 'phone' ? sensorHz : 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pack Hz:</span>
                  <span className="text-blue-400 font-bold">{controlMode === 'phone' ? packetHz : 0}</span>
                </div>
                <div className="flex justify-between border-t border-slate-850 pt-1 mt-1">
                  <span>Sock Lat:</span>
                  <span className="text-amber-400 font-bold">{controlMode === 'phone' ? `${netLatency}ms` : '0ms'}</span>
                </div>
                <div className="flex justify-between">
                  <span>RTC Lat:</span>
                  <span className="text-amber-400 font-bold">{controlMode === 'phone' && webrtcState === 'WebRTC Connected' ? `${Math.round(webrtcPing / 2)}ms` : 'N/A'}</span>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1 mt-1 font-bold">
                  <span>Total:</span>
                  <span className="text-rose-400">
                    {controlMode === 'phone' 
                      ? (transportMode === 'webrtc' && webrtcState === 'WebRTC Connected'
                        ? `${Math.round(webrtcPing / 2 + 1000 / (fps || 60) + 10)}ms` 
                        : `${totalLatency}ms`)
                      : '16ms'}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1 mt-1 text-[8px] text-slate-500">
                  <span>Status:</span>
                  <span className={webrtcState === 'WebRTC Connected' ? 'text-green-500 font-bold' : webrtcState === 'WebRTC Connecting' ? 'text-yellow-500' : 'text-rose-500'}>
                    {webrtcState === 'WebRTC Connected' ? 'Direct P2P' : webrtcState === 'WebRTC Connecting' ? 'Connecting' : 'Relayed'}
                  </span>
                </div>
                <div className="flex justify-between text-[8px] text-slate-500">
                  <span>Diag:</span>
                  <span className="text-blue-400 font-bold">{diagnosticsLog}</span>
                </div>

                {/* Transport Mode Toggle */}
                {controlMode === 'phone' && (
                  <div className="flex flex-col gap-1 mt-2 pt-2 border-t border-slate-800">
                    <span className="text-[8px] uppercase tracking-widest text-slate-500 block text-center">Transport</span>
                    <div className="flex gap-1 p-0.5 rounded bg-slate-900 border border-slate-800">
                      <button
                        onClick={() => handleTransportToggle('socketio')}
                        style={{
                          flex: 1,
                          padding: '3px 2px',
                          fontSize: '8px',
                          fontWeight: 'bold',
                          borderRadius: '3px',
                          backgroundColor: transportMode === 'socketio' ? '#2563eb' : 'transparent',
                          color: transportMode === 'socketio' ? '#ffffff' : '#94a3b8',
                          border: 'none',
                          cursor: 'pointer'
                        }}
                      >
                        Socket
                      </button>
                      <button
                        onClick={() => handleTransportToggle('webrtc')}
                        disabled={webrtcState !== 'WebRTC Connected'}
                        style={{
                          flex: 1,
                          padding: '3px 2px',
                          fontSize: '8px',
                          fontWeight: 'bold',
                          borderRadius: '3px',
                          backgroundColor: transportMode === 'webrtc' ? '#2563eb' : 'transparent',
                          color: transportMode === 'webrtc' ? '#ffffff' : '#94a3b8',
                          border: 'none',
                          cursor: webrtcState === 'WebRTC Connected' ? 'pointer' : 'not-allowed',
                          opacity: webrtcState === 'WebRTC Connected' ? 1 : 0.5
                        }}
                      >
                        WebRTC
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Desktop Control Panel */}
            <div className="glass-panel p-5 flex flex-col gap-3 pointer-events-auto border-slate-800" style={{ maxHeight: 'calc(100vh - 120px)', overflowY: 'auto', width: '280px' }}>
              <button
                onClick={triggerBowl}
                className="btn-success flex items-center justify-center gap-2 py-3 px-5 text-sm uppercase tracking-wider font-bold"
              >
                <Play className="w-4 h-4 fill-current" /> Pitch Ball (Space)
              </button>
              <button
                onClick={resetGame}
                className="flex items-center justify-center gap-2 text-xs text-slate-400 hover:text-white transition py-2 px-4 border border-slate-800 rounded-lg hover:bg-slate-900"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Score
              </button>
              <button
                onClick={() => setShowTutorial(true)}
                className="flex items-center justify-center gap-2 text-xs text-blue-400 hover:text-blue-300 transition py-2 px-4 border border-blue-500/20 bg-blue-500/5 hover:bg-blue-500/10 rounded-lg"
              >
                <Smartphone className="w-3.5 h-3.5" /> Calibration Guide
              </button>

              {/* Ball Control Sliders */}
              <div className="flex flex-col gap-3 pt-3 border-t border-slate-800 text-xs text-slate-400">
                <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">Ball Pitch Settings</span>
                
                {/* Random Delivery Toggle */}
                <div className="flex items-center justify-between p-2 rounded-lg border border-slate-800" style={{ backgroundColor: 'rgba(2, 6, 23, 0.4)' }}>
                  <span className="font-mono text-[11px]" style={{ color: '#cbd5e1' }}>Random Delivery Mode</span>
                  <button
                    onClick={() => setIsRandomized(!isRandomized)}
                    className="relative flex items-center"
                    style={{
                      width: '36px',
                      height: '20px',
                      borderRadius: '10px',
                      backgroundColor: isRandomized ? '#2563eb' : '#1e293b',
                      border: 'none',
                      cursor: 'pointer',
                      transition: 'background-color 0.2s',
                      padding: '2px'
                    }}
                  >
                    <div
                      style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '50%',
                        backgroundColor: '#ffffff',
                        transition: 'transform 0.2s',
                        transform: isRandomized ? 'translateX(16px)' : 'translateX(0px)'
                      }}
                    />
                  </button>
                </div>

                 {/* Speed Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Speed:</span>
                    <span className="text-white font-bold">{sliderSpeed} km/h</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="140"
                    step="1"
                    value={sliderSpeed}
                    disabled={isRandomized}
                    onChange={(e) => setSliderSpeed(parseInt(e.target.value))}
                    className="w-full accent-blue-500 bg-slate-900 rounded-lg appearance-none cursor-pointer h-1.5"
                  />
                </div>

                {/* Length Dropdown */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Length:</span>
                    <span className="text-white font-bold capitalize">{deliveryLength}</span>
                  </div>
                  <select
                    value={deliveryLength}
                    disabled={isRandomized}
                    onChange={(e) => setDeliveryLength(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white cursor-pointer hover:bg-slate-950 transition"
                    style={{ outline: 'none' }}
                  >
                    <option value="yorker">Yorker</option>
                    <option value="full">Full Length</option>
                    <option value="good">Good Length</option>
                    <option value="short">Short Ball</option>
                    <option value="bouncer">Bouncer</option>
                  </select>
                </div>

                {/* Line Dropdown */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Line:</span>
                    <span className="text-white font-bold capitalize">{deliveryLine.replace('-', ' ')}</span>
                  </div>
                  <select
                    value={deliveryLine}
                    disabled={isRandomized}
                    onChange={(e) => setDeliveryLine(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white cursor-pointer hover:bg-slate-950 transition"
                    style={{ outline: 'none' }}
                  >
                    <option value="outside-off">Outside Off</option>
                    <option value="off">Off Stump</option>
                    <option value="middle">Middle Stump</option>
                    <option value="leg">Leg Stump</option>
                    <option value="outside-leg">Outside Leg</option>
                  </select>
                </div>

                {/* Movement Dropdown */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Movement / Spin:</span>
                    <span className="text-white font-bold capitalize">{deliveryMovement.replace('-', ' ')}</span>
                  </div>
                  <select
                    value={deliveryMovement}
                    disabled={isRandomized}
                    onChange={(e) => setDeliveryMovement(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white cursor-pointer hover:bg-slate-950 transition"
                    style={{ outline: 'none' }}
                  >
                    <option value="none">Straight / None</option>
                    <option value="inswing">Inswing</option>
                    <option value="outswing">Outswing</option>
                    <option value="seam-off">Off-Cutter</option>
                    <option value="seam-leg">Leg-Cutter</option>
                    <option value="off-spin">Off-Spin</option>
                    <option value="leg-spin">Leg-Spin</option>
                  </select>
                </div>
              </div>


              {/* Match Length / Overs Selector */}
              <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800">
                <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">Match Length</span>
                <select
                  value={oversLimit}
                  onChange={(e) => setOversLimit(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white cursor-pointer hover:bg-slate-950 transition"
                  style={{ outline: 'none' }}
                >
                  <option value="unlimited">Unlimited Overs</option>
                  <option value="1">1 Over (6 Balls)</option>
                  <option value="2">2 Overs (12 Balls)</option>
                  <option value="5">5 Overs (30 Balls)</option>
                </select>
              </div>

              {/* Control Mode Toggle in HUD */}
              <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800">
                <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">Control Options</span>
                <div className="flex gap-1 bg-slate-900/80 p-0.5 rounded-lg border border-slate-800">
                  {['phone', 'mouse', 'keyboard'].map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setControlMode(m);
                        if (gameRef.current) {
                          gameRef.current.setControlMode(m);
                        }
                        setStatusMsg(`Switched to: ${m.toUpperCase()}`);
                      }}
                      style={{
                        flex: 1,
                        padding: '4px 8px',
                        fontSize: '9px',
                        fontWeight: 'bold',
                        borderRadius: '6px',
                        textTransform: 'capitalize',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        backgroundColor: controlMode === m ? '#2563eb' : 'transparent',
                        color: controlMode === m ? '#ffffff' : '#94a3b8',
                        border: 'none'
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* Latency Indicator */}
              {ping > 0 && (
                <div className="flex items-center justify-between text-[10px] font-mono border-t border-slate-800 pt-2 text-slate-500">
                  <span>Controller Latency:</span>
                  <span className={`font-bold ${ping < 15 ? 'text-green-500' : ping < 45 ? 'text-yellow-500' : 'text-rose-500'}`}>
                    {ping} ms
                  </span>
                </div>
              )}
            </div>

          </div>

          {/* TV-Broadcast Ticker Scorecard */}
          <div className="absolute inset-x-0 bottom-0 z-20 pointer-events-auto flex flex-col w-full">
            {/* Top tiny line to show recent balls */}
            <div className="bg-slate-950/90 border-t border-slate-800/80 px-6 py-1 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span className="uppercase tracking-widest text-slate-500">Recent:</span>
              <div className="flex gap-1.5">
                {runsLog.length === 0 ? (
                  <span className="text-slate-600">No deliveries faced yet</span>
                ) : (
                  runsLog.slice(-10).map((run, idx) => (
                    <span
                      key={idx}
                      className={`px-1.5 py-0.5 rounded font-bold ${
                        run === 6 ? 'bg-purple-600 text-white' :
                        run === 4 ? 'bg-blue-600 text-white' :
                        run === 'W' ? 'bg-rose-600 text-white animate-pulse' :
                        run === 0 ? 'bg-slate-800 text-slate-500' : 'bg-slate-700 text-slate-200'
                      }`}
                    >
                      {run}
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Main Broadcast Ticker Bar */}
            <div className="flex items-stretch text-white font-sans overflow-hidden border-t border-red-900/30" style={{ height: '48px', background: 'linear-gradient(90deg, #1e293b 0%, #0f172a 100%)' }}>
              {/* Left Logo / Team Name / Score */}
              <div className="flex items-center px-4 bg-gradient-to-r from-red-600 to-amber-500 font-extrabold uppercase" style={{ minWidth: '200px', transform: 'skewX(-10deg)', marginLeft: '-10px', paddingLeft: '24px' }}>
                <div style={{ transform: 'skewX(10deg)' }} className="flex items-baseline gap-2.5 text-shadow-md">
                  <span className="text-[13px] tracking-wide text-white font-black">IND</span>
                  <span className="text-xl tracking-tight text-white font-black">{score} - {wickets}</span>
                  <span className="text-[10px] font-bold text-amber-100 font-mono bg-black/40 px-1.5 py-0.5 rounded ml-1">{oversStr}</span>
                </div>
              </div>

              {/* Match Details versus */}
              <div className="flex flex-col justify-center px-4 border-r border-slate-800" style={{ minWidth: '80px' }}>
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">v AUS</span>
                <span className="text-[8px] font-mono text-slate-500 uppercase tracking-widest leading-none mt-0.5">#INDvAUS</span>
              </div>

              {/* Batsman 1 (Striker) */}
              <div className="flex-1 flex items-center justify-between px-6 border-r border-slate-800" style={{ minWidth: '140px' }}>
                <div className="flex items-center gap-2">
                  <span className="text-amber-400 font-black text-[10px]">▶</span>
                  <span className="text-xs font-bold uppercase tracking-wide">YOU</span>
                </div>
                <div className="flex items-baseline gap-1.5 font-mono">
                  <span className="text-sm font-black text-white">{score}</span>
                  <span className="text-[10px] text-slate-400">({balls})</span>
                </div>
              </div>

              {/* Batsman 2 (Non-Striker / Partner) */}
              <div className="flex-1 flex items-center justify-between px-6 border-r border-slate-800 hidden md:flex" style={{ minWidth: '140px' }}>
                <span className="text-xs font-bold uppercase tracking-wide text-slate-400">PARTNER</span>
                <div className="flex items-baseline gap-1.5 font-mono">
                  <span className="text-sm font-black text-slate-400">24</span>
                  <span className="text-[10px] text-slate-500">(15)</span>
                </div>
              </div>

              {/* Bowling Last Speed */}
              <div className="flex items-center px-6 bg-gradient-to-r from-slate-900 to-slate-950 font-mono" style={{ minWidth: '130px' }}>
                <div className="flex flex-col items-end w-full">
                  <span className="text-[9px] uppercase font-bold text-slate-500 tracking-wider leading-none">SPEED</span>
                  <span className="text-[13px] font-black text-red-500 mt-0.5">
                    {hitSpeed ? hitSpeed : '142.3 km/h'}
                  </span>
                </div>
              </div>

              {/* Tournament info */}
              <div className="flex items-center px-4 bg-red-600 text-[9px] font-black uppercase tracking-widest text-white" style={{ marginRight: '-10px', paddingRight: '24px', transform: 'skewX(10deg)' }}>
                <span style={{ transform: 'skewX(-10deg)' }} className="tracking-wider">T20 WORLD CUP</span>
              </div>
            </div>
          </div>

          {/* Innings Completed Game Over Overlay */}
          {isGameOver && (
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center z-50 pointer-events-auto">
              <div className="glass-panel p-8 max-w-sm w-full text-center border-slate-800 shadow-2xl flex flex-col gap-5">
                <span className="text-xs font-mono text-red-500 uppercase tracking-widest font-black">Innings Completed</span>
                <h2 className="text-3xl font-extrabold text-white">IND Score: {score}/{wickets}</h2>
                <p className="text-xs text-slate-400 font-mono">Completed in {oversStr} overs</p>
                
                {/* Stats list */}
                <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-800 text-left text-xs font-mono flex flex-col gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Run Rate:</span>
                    <span className="text-white font-bold">{balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Sixes (6s):</span>
                    <span className="text-purple-400 font-bold">{runsLog.filter(x => x === 6).length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Boundaries (4s):</span>
                    <span className="text-blue-400 font-bold">{runsLog.filter(x => x === 4).length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Wickets Lost:</span>
                    <span className="text-rose-400 font-bold">{wickets}</span>
                  </div>
                </div>

                <button
                  onClick={resetGame}
                  className="btn-primary py-3 w-full uppercase tracking-wider font-extrabold text-sm"
                >
                  Start New Match
                </button>
              </div>
            </div>
          )}

        </div>
      )}

      {showTutorial && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
          <div className="glass-panel max-w-md w-full p-6 border-slate-800 flex flex-col gap-6 relative text-left">
            <button 
              onClick={() => setShowTutorial(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-100 font-bold text-lg border-none bg-transparent cursor-pointer"
            >
              ✕
            </button>
            <div>
              <h2 className="text-xl font-bold text-blue-400 border-b border-slate-800 pb-2 mb-4 flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-blue-400" />
                How to Set Up & Calibrate
              </h2>
              
              {/* Visual Step 1 */}
              <div className="flex items-start gap-4 mb-4">
                <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">
                  1
                </div>
                <div>
                  <h3 className="font-semibold text-sm text-slate-200">Hold like a Bat Handle</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Hold your phone vertically in portrait mode, exactly like you are holding the handle of a cricket bat.
                  </p>
                </div>
              </div>

              {/* Visual Step 2 */}
              <div className="flex items-start gap-4 mb-4">
                <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">
                  2
                </div>
                <div>
                  <h3 className="font-semibold text-sm text-slate-200">Point at the Monitor</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Stand facing your monitor, and point the top of your phone directly at the game screen. Keep it steady.
                  </p>
                </div>
              </div>

              {/* Visual Step 3 */}
              <div className="flex items-start gap-4">
                <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center font-mono font-bold text-blue-400 flex-shrink-0">
                  3
                </div>
                <div>
                  <h3 className="font-semibold text-sm text-slate-200">Tap "Calibrate Bat"</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tap the blue <strong>Calibrate</strong> button on your phone screen to sync the bat angle to your phone. Recalibrate anytime if it drifts!
                  </p>
                </div>
              </div>
            </div>

            {/* Graphic container showing CSS representation of bat holding */}
            <div className="relative h-28 w-full bg-slate-900/40 rounded-xl border border-slate-800/80 flex items-center justify-center overflow-hidden gap-8">
              {/* CSS Monitor Graphic */}
              <div className="flex flex-col items-center">
                <div className="w-16 h-10 border border-blue-500/40 rounded-md bg-slate-950/80 flex items-center justify-center relative">
                  <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-ping absolute top-1 right-1"></div>
                  <span className="text-[7px] text-slate-500 uppercase tracking-widest font-mono">Game</span>
                </div>
                <div className="w-4 h-2 bg-slate-800"></div>
                <div className="w-10 h-0.5 bg-slate-700"></div>
              </div>

              {/* Connecting Line Graphic */}
              <div className="flex-1 flex items-center justify-center relative h-1">
                <div className="w-full border-t border-dashed border-blue-500/20"></div>
                <div className="absolute px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/20 text-[9px] text-blue-400 font-mono tracking-wider">
                  P2P LINK
                </div>
              </div>

              {/* CSS Phone & Bat Grip Graphic */}
              <div className="flex items-center gap-1.5 pr-2">
                <div className="w-6 h-12 rounded-sm border border-indigo-500/40 bg-slate-950/80 p-0.5 flex flex-col justify-between items-center relative">
                  {/* Phone Screen elements */}
                  <div className="w-1 h-0.5 bg-slate-700 rounded-full"></div>
                  <div className="w-full h-full flex flex-col justify-center items-center gap-1">
                    <div className="w-3.5 h-0.5 bg-blue-500/30 rounded-sm"></div>
                    <div className="w-3.5 h-1 rounded bg-blue-500/80"></div>
                  </div>
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-800"></div>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Phone</span>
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
    </div>
  );
}

export default GameScreen;
