import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Smartphone, RefreshCw, Compass, ShieldAlert, Wifi, WifiOff, Play, ChevronLeft, ChevronRight } from 'lucide-react';
import { log, setSocketForLogging, updateDebugState, debugLog } from '../utils/logger';



function ControllerScreen({ initialRoomCode }) {
  const params = new URLSearchParams(window.location.search);
  const initialRole = params.get('role') || 'host';
  const initialRoom = params.get('room') || initialRoomCode || '';

  const [roomCode, setRoomCode] = useState(initialRoom);
  const [role, setRole] = useState(initialRole);
  const [isReady, setIsReady] = useState(false);
  const [status, setStatus] = useState('disconnected'); // disconnected, connecting, connected, error
  const [sensorState, setSensorState] = useState('prompt'); // unsupported, prompt, active
  const [errorMsg, setErrorMsg] = useState('');
  const [orientationData, setOrientationData] = useState({ alpha: 0, beta: 0, gamma: 0 });

  const socketRef = useRef(null);
  const sensorDataRef = useRef({ alpha: 0, beta: 0, gamma: 0, acceleration: { x: 0, y: 0, z: 0 } });
  const animFrameRef = useRef(null);
  const hasLoggedDataSentRef = useRef(false);

  const [isAutoMode, setIsAutoMode] = useState(false);
  const [autoCountdown, setAutoCountdown] = useState(null);
  const isAutoModeRef = useRef(false);
  const autoTimerRef = useRef(null);
  // Guards against triggering a bowl while one is already in flight
  const isBowlingActiveRef = useRef(false);
  // Guards against starting a new countdown while one is already running
  const autoCountdownRunningRef = useRef(false);
  const safetyTimeoutRef = useRef(null);

  useEffect(() => {
    isAutoModeRef.current = isAutoMode;
    if (!isAutoMode) {
      if (autoTimerRef.current) {
        clearTimeout(autoTimerRef.current);
        autoTimerRef.current = null;
      }
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current);
        safetyTimeoutRef.current = null;
      }
      autoCountdownRunningRef.current = false;
      isBowlingActiveRef.current = false;
      setAutoCountdown(null);
    } else {
      if (status === 'connected') {
        startAutoCountdown();
      }
    }
  }, [isAutoMode, status]);

  const [transportMode, setTransportMode] = useState('webrtc');
  const transportModeRef = useRef('webrtc');
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  const [directSensorStreaming, setDirectSensorStreaming] = useState(false);
  const directSensorStreamingRef = useRef(false);
  useEffect(() => {
    directSensorStreamingRef.current = directSensorStreaming;
  }, [directSensorStreaming]);

  const sensorEventCountRef = useRef(0);
  const packetSendCountRef = useRef(0);
  const lastSendTimeRef = useRef(0);

  const roleRef = useRef(initialRole);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  const startAutoCountdown = () => {
    // Don't start a new countdown if one is already running
    if (autoCountdownRunningRef.current) return;
    // Don't start if a bowl was just triggered and hasn't been ack'd yet
    if (isBowlingActiveRef.current) return;

    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    autoCountdownRunningRef.current = true;
    setAutoCountdown('RUNNING IN');

    // Immediately trigger the bowl on the desktop. The desktop will start the run-up animation
    // and release the ball at the end of the run-up normally, without any pause at the crease.
    if (isAutoModeRef.current && socketRef.current && socketRef.current.connected) {
      isBowlingActiveRef.current = true;
      socketRef.current.emit('trigger-bowl');
      
      if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current);
      // Safety timeout: if no bowl-accepted arrives within 6s, clear the active flag
      safetyTimeoutRef.current = setTimeout(() => {
        isBowlingActiveRef.current = false;
        safetyTimeoutRef.current = null;
      }, 6000);
    }

    // Keep the "RUNNING IN" status on the phone button for the duration of the run-up (1.0s)
    autoTimerRef.current = setTimeout(() => {
      autoTimerRef.current = null;
      autoCountdownRunningRef.current = false;
      setAutoCountdown(null);
    }, 1000);
  };

  const pairedDesktopIpRef = useRef(null);

  const peerConnectionRef = useRef(null);
  const dataChannelRef = useRef(null);
  const iceCandidatesQueueRef = useRef([]);

  // Connect to the WebSocket server
  const connectToRoom = (code) => {
    if (!code) return;
    setStatus('connecting');
    updateDebugState('socket', 'Connecting 🟡');
    setErrorMsg('');

    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    // Clear any stale auto-bowl state from previous connection
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    autoCountdownRunningRef.current = false;
    isBowlingActiveRef.current = false;
    setAutoCountdown(null);

    const backendUrl = import.meta.env.VITE_BACKEND_URL || window.location.origin;
    const socket = io(backendUrl, {
      secure: true,
      rejectUnauthorized: false // Needed for self-signed certificates
    });
    
    socketRef.current = socket;
    setSocketForLogging(socket);
    
    // Track ping interval local cleanup reference
    let localPingInterval = null;

    socket.on('connect', () => {
      socket.emit('join-room', code, roleRef.current);
    });

    socket.on('joined-successfully', (data) => {
      setStatus('connected');
      updateDebugState('socket', 'Connected ✅');
      log('room_joined', { roomCode: code, role: roleRef.current });
      localStorage.setItem('lastRoomCode', code);
      if (data && data.desktopIp) {
        pairedDesktopIpRef.current = data.desktopIp;
        debugLog('Paired desktop IP resolved from server:', data.desktopIp);
      }

      // Ping server every 2 seconds to measure end-to-end round trip latency
      if (localPingInterval) clearInterval(localPingInterval);
      localPingInterval = setInterval(() => {
        if (socket.connected) {
          socket.emit('sensor-ping', Date.now());
          socket.emit('rates-report', {
            sensorRate: Math.round(sensorEventCountRef.current / 2),
            packetRate: Math.round(packetSendCountRef.current / 2)
          });
          sensorEventCountRef.current = 0;
          packetSendCountRef.current = 0;
        }
      }, 2000);
    });

    // Listen for pong from desktop
    socket.on('sensor-pong', (timestamp) => {
      const pingTime = Date.now() - timestamp;
      socket.emit('latency-report', pingTime);
    });

    const sendDiag = (msg) => {
      if (socket && socket.connected) {
        socket.emit('webrtc-diag', msg);
      }
    };

    // Listen for WebRTC signaling messages from desktop
    socket.on('webrtc-signal', async (data) => {
      try {
        if (data.sdp && data.sdp.type === 'offer') {
          debugLog('Mobile received WebRTC offer');
          sendDiag('Offer Recv');
          
          if (peerConnectionRef.current) {
            peerConnectionRef.current.close();
          }
          iceCandidatesQueueRef.current = [];

          const pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
          });
          peerConnectionRef.current = pc;

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') {
              updateDebugState('webrtc', 'Connected ✅');
            } else if (pc.connectionState === 'connecting') {
              updateDebugState('webrtc', 'Connecting 🟡');
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              updateDebugState('webrtc', 'Failed ❌');
            }
          };

          pc.onicecandidate = (event) => {
            if (event.candidate) {
              socket.emit('webrtc-signal', { candidate: event.candidate });
            }
          };

          pc.ondatachannel = (event) => {
            debugLog('Mobile received DataChannel');
            sendDiag('DC Recv');
            const dc = event.channel;
            dataChannelRef.current = dc;

            dc.onopen = () => {
              debugLog('Mobile DataChannel is open');
              sendDiag('DC Open');
              log('webrtc_connected', { role: 'mobile' });
              updateDebugState('webrtc', 'Connected ✅');
            };
            dc.onclose = () => {
              debugLog('Mobile DataChannel is closed');
              sendDiag('DC Close');
              updateDebugState('webrtc', 'Disconnected ❌');
            };
            dc.onmessage = (e) => {
              try {
                const packet = JSON.parse(e.data);
                if (packet.type === 'webrtc-ping') {
                  if (dc.readyState === 'open') {
                    dc.send(JSON.stringify({ type: 'webrtc-pong', timestamp: packet.timestamp }));
                  }
                }
              } catch (err) {
                console.error('Mobile failed to handle data channel msg:', err);
              }
            };
          };

          let sdpObj = data.sdp;
          const targetHost = pairedDesktopIpRef.current || window.location.hostname;
          const isLocal = targetHost === 'localhost' || targetHost === '127.0.0.1' || targetHost.startsWith('192.168.') || targetHost.startsWith('10.') || targetHost.startsWith('172.');

          if (isLocal && sdpObj.sdp && sdpObj.sdp.includes('.local')) {
            const mdnsRegex = /[a-zA-Z0-9-]+\.local/g;
            sdpObj = {
              ...sdpObj,
              sdp: sdpObj.sdp.replace(mdnsRegex, targetHost)
            };
            debugLog('Rewrote mDNS hostnames in SDP offer to:', targetHost);
          }

          await pc.setRemoteDescription(new RTCSessionDescription(sdpObj));
          sendDiag('Offer Set');
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendDiag('Ans Created');
          socket.emit('webrtc-signal', { sdp: pc.localDescription });
          sendDiag('Ans Sent');

          // Process queued ICE candidates
          while (iceCandidatesQueueRef.current.length > 0) {
            const cand = iceCandidatesQueueRef.current.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch (candErr) {
              console.error('Failed to add queued candidate:', candErr);
            }
          }

        } else if (data.candidate) {
          const pc = peerConnectionRef.current;
          let finalCandidate = data.candidate;
          const targetHost = pairedDesktopIpRef.current || window.location.hostname;
          const isLocal = targetHost === 'localhost' || targetHost === '127.0.0.1' || targetHost.startsWith('192.168.') || targetHost.startsWith('10.') || targetHost.startsWith('172.');

          if (isLocal && finalCandidate.candidate && finalCandidate.candidate.includes('.local')) {
            const parts = finalCandidate.candidate.split(' ');
            if (parts[4] && parts[4].endsWith('.local')) {
              parts[4] = targetHost;
              finalCandidate = {
                ...finalCandidate,
                candidate: parts.join(' ')
              };
              debugLog('Rewrote desktop candidate host to:', targetHost);
            }
          }

          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(finalCandidate));
          } else {
            iceCandidatesQueueRef.current.push(finalCandidate);
          }
        }
      } catch (err) {
        console.error('Error in WebRTC signaling on mobile:', err);
        sendDiag('Err: ' + err.message.slice(0, 15));
      }
    });

    // Listen for transport mode changes from desktop
    socket.on('change-transport', (mode) => {
      debugLog('Mobile switching transport to:', mode);
      setTransportMode(mode);
    });

    // Listen for direct streaming changes from desktop
    socket.on('change-direct-streaming', (enabled) => {
      debugLog('Mobile switching direct streaming to:', enabled);
      setDirectSensorStreaming(enabled);
    });

    // Listen for haptic feedback triggers
    socket.on('haptic-trigger', (data) => {
      if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
        if (data.type === 'hit') {
          window.navigator.vibrate([100, 50, 100]); // double pulse
        } else if (data.type === 'wicket') {
          window.navigator.vibrate(300); // long pulse
        }
      }
    });

    socket.on('duel-ready-status', (readyStatus) => {
      const isMeReady = (roleRef.current === 'host' || roleRef.current === 'playerA') ? (readyStatus.playerA || readyStatus.host) : (readyStatus.playerB || readyStatus.guest);
      setIsReady(!!isMeReady);
    });

    socket.on('duel-start', () => {
      setIsReady(true);
    });

    socket.on('duel-reset', () => {
      setIsReady(false);
    });

    socket.on('role-changed', ({ role, roomCode, desktopIp }) => {
      setRole(role);
      setRoomCode(roomCode);
      if (desktopIp) {
        pairedDesktopIpRef.current = desktopIp;
        debugLog(`Controller role updated dynamically: ${role} in room ${roomCode}, desktopIp: ${desktopIp}`);
      } else {
        debugLog(`Controller role updated dynamically: ${role} in room ${roomCode}`);
      }
    });

    socket.on('next-ball-ready', (data) => {
      debugLog('Mobile controller received next-ball-ready event:', data);
      // Clear bowling active flag — the previous ball has fully settled
      isBowlingActiveRef.current = false;
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current);
        safetyTimeoutRef.current = null;
      }
      if (isAutoModeRef.current) {
        startAutoCountdown();
      }
    });

    socket.on('exit-to-menu', () => {
      debugLog('Received exit-to-menu from desktop, disabling auto-bowling');
      setIsAutoMode(false);
    });

    // Desktop acknowledged the bowl — ball is now in flight
    socket.on('bowl-accepted', () => {
      debugLog('Bowl accepted by desktop — ball in flight');
      // Clear the short trigger safety timeout
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current);
      }
      // Set a longer flight safety timeout (10 seconds) for next-ball-ready.
      // This prevents the controller from getting permanently stuck in the active state
      // if next-ball-ready is lost due to transient network drops or socket reconnections.
      safetyTimeoutRef.current = setTimeout(() => {
        isBowlingActiveRef.current = false;
        safetyTimeoutRef.current = null;
        debugLog('Safety timeout: next-ball-ready not received within 10s, resetting active flag.');
        if (isAutoModeRef.current) {
          startAutoCountdown();
        }
      }, 10000);
    });

    socket.on('error-msg', (msg) => {
      setStatus('error');
      setErrorMsg(msg);
      if (localPingInterval) clearInterval(localPingInterval);
      socket.disconnect();
    });

    socket.on('desktop-disconnected', () => {
      setStatus('disconnected');
      setErrorMsg('Game session ended by desktop.');
      if (localPingInterval) clearInterval(localPingInterval);
      socket.disconnect();
    });

    socket.on('disconnect', () => {
      setStatus('disconnected');
      if (localPingInterval) clearInterval(localPingInterval);
      updateDebugState('socket', 'Disconnected ❌');
    });

    socket.on('connect_error', () => {
      setStatus('error');
      setErrorMsg('Cannot connect to server. Ensure server is running and HTTPS is accepted.');
      if (localPingInterval) clearInterval(localPingInterval);
      updateDebugState('socket', 'Error ❌');
    });
  };

  // Auto connect if prefilled
  useEffect(() => {
    if (initialRoomCode) {
      connectToRoom(initialRoomCode);
    } else {
      const cached = localStorage.getItem('lastRoomCode');
      if (cached) setRoomCode(cached);
    }

    return () => {
      if (socketRef.current) socketRef.current.disconnect();
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      if (safetyTimeoutRef.current) {
        clearTimeout(safetyTimeoutRef.current);
        safetyTimeoutRef.current = null;
      }
      setSocketForLogging(null);
    };
  }, [initialRoomCode]);

  // Request mobile sensor permission and start listeners
  const requestSensors = async () => {
    if (typeof window === 'undefined') return;

    const hasOrientation = 'DeviceOrientationEvent' in window;
    const hasMotion = 'DeviceMotionEvent' in window;

    if (!hasOrientation) {
      setSensorState('unsupported');
      updateDebugState('gyroscope', 'Unsupported ⚠️');
      log('gyro_permission_denied', { reason: 'DeviceOrientationEvent unsupported' });
      return;
    }

    try {
      log('gyro_permission_requested');
      // iOS 13+ requires permission request
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const permission = await DeviceOrientationEvent.requestPermission();
        if (permission === 'granted') {
          log('gyro_permission_granted');
          updateDebugState('gyroscope', 'Granted ✅');
          startSensorListeners();
        } else {
          log('gyro_permission_denied', { reason: 'Permission denied by user' });
          updateDebugState('gyroscope', 'Denied ❌');
          setSensorState('unsupported');
          setErrorMsg('Permission to access sensors was denied.');
        }
      } else {
        // Android and older browsers
        log('gyro_permission_granted');
        updateDebugState('gyroscope', 'Granted ✅');
        startSensorListeners();
      }
    } catch (err) {
      console.error('Error requesting sensors:', err);
      log('gyro_permission_denied', { reason: 'Exception: ' + err.message });
      updateDebugState('gyroscope', 'Denied ❌');
      setSensorState('unsupported');
      setErrorMsg('Failed to initialize sensors: ' + err.message);
    }
  };

  const sendSensorPacket = () => {
    const payload = {
      ...sensorDataRef.current,
      timestamp: Date.now()
    };

    if (!hasLoggedDataSentRef.current) {
      log('controller_data_sent');
      hasLoggedDataSentRef.current = true;
    }

    packetSendCountRef.current++;

    if (transportModeRef.current === 'webrtc' && dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
      try {
        dataChannelRef.current.send(JSON.stringify(payload));
      } catch (err) {
        console.error('Failed to send sensor packet over WebRTC DataChannel:', err);
        if (socketRef.current && socketRef.current.connected) {
          socketRef.current.emit('sensor-data', payload);
        }
      }
    } else {
      if (socketRef.current && socketRef.current.connected) {
        socketRef.current.emit('sensor-data', payload);
      }
    }
  };

  const startSensorListeners = () => {
    setSensorState('active');

    window.addEventListener('deviceorientation', (e) => {
      if (e.alpha !== null && e.beta !== null && e.gamma !== null) {
        sensorEventCountRef.current++;

        sensorDataRef.current.alpha = e.alpha;
        sensorDataRef.current.beta = e.beta;
        sensorDataRef.current.gamma = e.gamma;
        
        // For UI feedback
        setOrientationData({
          alpha: Math.round(e.alpha),
          beta: Math.round(e.beta),
          gamma: Math.round(e.gamma)
        });

        // Direct sensor streaming path with 8ms rate limiter (~120Hz limit)
        if (directSensorStreamingRef.current) {
          const now = Date.now();
          if (now - lastSendTimeRef.current >= 8) {
            sendSensorPacket();
            lastSendTimeRef.current = now;
          }
        }
      }
    });

    window.addEventListener('devicemotion', (e) => {
      if (e.acceleration) {
        sensorDataRef.current.acceleration = {
          x: e.acceleration.x || 0,
          y: e.acceleration.y || 0,
          z: e.acceleration.z || 0
        };
      }
    });

    // Start 60Hz streaming loop (rAF) - only transmits if direct streaming is disabled
    const streamLoop = () => {
      if (!directSensorStreamingRef.current) {
        sendSensorPacket();
      }
      animFrameRef.current = requestAnimationFrame(streamLoop);
    };
    animFrameRef.current = requestAnimationFrame(streamLoop);
  };

  const handleCalibrate = () => {
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('calibrate');
    }
  };

  const handleReconnect = () => {
    if (socketRef.current) {
      socketRef.current.disconnect();
    }
    setStatus('disconnected');
  };

  return (
    <div id="controller-screen-root" className="w-full min-h-screen flex flex-col justify-between p-4 bg-cream text-ink select-none overflow-y-auto" style={{ boxSizing: 'border-box', backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
      {/* Header */}
      <header className="flex justify-between items-center pb-4 mb-6" style={{ borderBottom: '3px solid var(--ink)' }}>
        <div className="flex items-center gap-2">
          <Smartphone className="w-6 h-6" style={{ color: 'var(--purple)' }} />
          <h1 className="text-xl font-black uppercase tracking-tight" style={{ fontFamily: "'Baloo 2', sans-serif", color: 'var(--ink)' }}>
            BAT CONTROLLER
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleReconnect}
            className="pairing-btn-action uppercase flex items-center justify-center gap-1.5 text-xs text-white font-black px-3 py-1"
            style={{
              backgroundColor: status === 'connected' ? 'var(--green)' : 'var(--coral)',
              color: '#ffffff',
              textShadow: '1px 1px 0 var(--ink)',
              padding: '6px 12px',
              fontSize: '0.75rem',
              fontWeight: '900',
              borderRadius: '8px',
              border: '2px solid var(--ink)',
              boxShadow: '2px 2px 0px var(--ink)',
              cursor: 'pointer',
              width: 'auto',
              minHeight: 0,
              boxSizing: 'border-box'
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" /> Reconnect
          </button>
        </div>
      </header>

      {/* Main Area */}
      <div className="flex-1 flex flex-col justify-center gap-8 py-4">
        {status !== 'connected' ? (
          <div className="p-6 flex flex-col gap-4 bg-white border-3 border-black shadow-[6px_6px_0px_rgba(45,36,64,1)]">
            <h2 className="text-lg font-black text-center" style={{ fontFamily: "'Baloo 2', sans-serif", color: 'var(--ink)', margin: 0 }}>
              PAIR WITH GAME
            </h2>
            <div className="flex flex-col gap-3">
              <input
                type="number"
                pattern="[0-9]*"
                inputMode="numeric"
                placeholder="Enter 4-Digit Code"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.slice(0, 4))}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  backgroundColor: '#fff',
                  border: '3px solid var(--ink)',
                  padding: '16px 12px',
                  textAlign: 'center',
                  fontSize: '2.75rem',
                  fontWeight: '900',
                  letterSpacing: '0.25em',
                  color: 'var(--ink)',
                  boxShadow: '0 4px 0 var(--ink)'
                }}
              />
              <button
                onClick={() => connectToRoom(roomCode)}
                disabled={roomCode.length !== 4 || status === 'connecting'}
                className="pairing-btn-action w-full py-4 text-lg"
              >
                CONNECT & JOIN GAME
              </button>
            </div>
            {errorMsg && (
              <div className="flex gap-2 text-white border-3 border-black p-3 text-sm items-start" style={{ backgroundColor: 'var(--coral)', boxShadow: '0 4px 0 var(--ink)' }}>
                <ShieldAlert className="w-5 h-5 flex-shrink-0" />
                <span className="font-bold">{errorMsg}</span>
              </div>
            )}
          </div>
        ) : sensorState === 'prompt' ? (
          <div className="text-center p-8 bg-white border-3 border-black flex flex-col items-center gap-6 shadow-[6px_6px_0px_rgba(45,36,64,1)]">
            <Compass className="w-16 h-16" style={{ color: 'var(--purple)' }} />
            <div>
              <h2 className="text-xl font-black" style={{ fontFamily: "'Baloo 2', sans-serif", color: 'var(--ink)' }}>
                CALIBRATION & SENSORS
              </h2>
              <p className="text-sm font-semibold mt-2" style={{ color: '#475569' }}>
                This game uses your phone's gyroscope and accelerometer to swing the cricket bat. Please allow sensor access.
              </p>
            </div>
            <button onClick={requestSensors} className="pairing-btn-action w-full py-4 text-lg" style={{ backgroundColor: 'var(--green)', color: '#fff', textShadow: '1px 1px 0 var(--ink)' }}>
              ALLOW SENSORS & PLAY
            </button>
          </div>
        ) : sensorState === 'unsupported' ? (
          <div className="text-center p-8 bg-white border-3 border-black flex flex-col items-center gap-4 border-rose-500 shadow-[6px_6px_0px_rgba(45,36,64,1)]">
            <ShieldAlert className="w-16 h-16" style={{ color: 'var(--coral)' }} />
            <h2 className="text-xl font-black" style={{ fontFamily: "'Baloo 2', sans-serif", color: 'var(--coral)' }}>
              SENSORS BLOCKED
            </h2>
            <p className="text-sm font-semibold" style={{ color: '#475569' }}>
              Your device or browser doesn't support orientation sensors, or permissions were denied. Ensure you are on HTTPS.
            </p>
            {errorMsg && <p className="text-xs text-rose-500 font-mono font-bold">{errorMsg}</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-6 items-center justify-center w-full max-w-md mx-auto" style={{ boxSizing: 'border-box' }}>



            {/* Auto Mode Toggle Button */}
            <button
              onClick={() => setIsAutoMode(prev => !prev)}
              className="w-full py-4 text-base font-black uppercase transition-all duration-100 flex items-center justify-center gap-2"
              style={{
                backgroundColor: isAutoMode ? 'var(--green)' : '#ffffff',
                color: isAutoMode ? '#ffffff' : 'var(--ink)',
                border: '3px solid var(--ink)',
                borderRadius: '16px',
                boxShadow: '0 6px 0 var(--ink)',
                cursor: 'pointer',
                fontFamily: "'Space Grotesk', sans-serif"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 8px 0 var(--ink)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 6px 0 var(--ink)';
              }}
            >
              <span className="w-2.5 h-2.5 rounded-full animate-ping" style={{ backgroundColor: isAutoMode ? '#ffffff' : 'var(--green)', display: 'inline-block' }}></span>
              {isAutoMode ? 'Auto Bowl: ON' : 'Auto Bowl: OFF'}
            </button>

            {/* Big Pitch Ball Button (Squarish, occupying top half of space) */}
            <button
              onClick={() => {
                if (isAutoMode) return;
                if (socketRef.current && socketRef.current.connected) {
                  socketRef.current.emit('trigger-bowl');
                }
              }}
              disabled={isAutoMode}
              className="pitch-ball-giant-btn"
              style={{
                backgroundColor: isAutoMode ? '#cbd5e1' : 'var(--coral)',
                color: isAutoMode ? '#64748b' : '#fff',
                cursor: isAutoMode ? 'not-allowed' : 'pointer',
                opacity: isAutoMode ? 0.85 : 1,
                boxShadow: isAutoMode ? '0 4px 0 var(--ink)' : '0 8px 0 var(--ink)',
                transform: isAutoMode ? 'none' : undefined,
                textShadow: isAutoMode ? 'none' : '1.5px 1.5px 0px var(--ink)',
                pointerEvents: isAutoMode ? 'none' : 'auto'
              }}
            >
              <Play className="w-10 h-10 fill-current" />
              <span className="font-black text-2xl uppercase tracking-widest" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                {isAutoMode 
                  ? (autoCountdown !== null ? `BOWLER ${autoCountdown}...` : 'AUTO BOWLING') 
                  : 'PITCH BALL'}
              </span>
            </button>

            {/* Adjust View Panel */}
            <div className="flex w-full items-center justify-between bg-white p-3 border-3 border-black shadow-[4px_4px_0px_rgba(45,36,64,1)]">
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest pl-1 font-mono">ADJUST VIEW</span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'left');
                    }
                  }}
                  className="bg-white hover:bg-slate-100 border-3 border-black cursor-pointer shadow-[2px_2px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition flex items-center justify-center"
                  style={{ width: '40px', height: '40px' }}
                >
                  <ChevronLeft className="w-6 h-6 text-black" />
                </button>
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'reset');
                    }
                  }}
                  className="px-3 bg-white hover:bg-slate-100 border-3 border-black cursor-pointer shadow-[2px_2px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition text-[10px] font-black font-mono flex items-center justify-center"
                  style={{ height: '40px' }}
                >
                  RESET
                </button>
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'right');
                    }
                  }}
                  className="bg-white hover:bg-slate-100 border-3 border-black cursor-pointer shadow-[2px_2px_0px_var(--ink)] active:translate-y-0.5 active:shadow-[1px_1px_0px_var(--ink)] transition flex items-center justify-center"
                  style={{ width: '40px', height: '40px' }}
                >
                  <ChevronRight className="w-6 h-6 text-black" />
                </button>
              </div>
            </div>

            {/* Actions Panel (Calibrate - Full Width) */}
            <div className="w-full">
              <button
                onClick={handleCalibrate}
                className="pairing-btn-action uppercase flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: 'var(--purple)',
                  color: '#ffffff',
                  textShadow: '1px 1px 0 var(--ink)',
                  width: '100%',
                  padding: '14px 12px',
                  fontSize: '0.95rem'
                }}
              >
                <RefreshCw className="w-5 h-5 animate-spin-slow" /> CALIBRATE BAT
              </button>
            </div>

            {/* Sensor Data HUD (Moved under Calibrate / Reconnect) */}
            <div className="grid grid-cols-3 gap-3 w-full font-mono text-center text-xs text-slate-700">
              <div className="bg-white p-2 border-3 border-black shadow-[3px_3px_0px_rgba(45,36,64,1)]">
                <div className="text-slate-500 font-bold">Roll (γ)</div>
                <div className="text-sm font-black" style={{ color: 'var(--purple)' }}>{orientationData.gamma}°</div>
              </div>
              <div className="bg-white p-2 border-3 border-black shadow-[3px_3px_0px_rgba(45,36,64,1)]">
                <div className="text-slate-500 font-bold">Pitch (β)</div>
                <div className="text-sm font-black" style={{ color: 'var(--purple)' }}>{orientationData.beta}°</div>
              </div>
              <div className="bg-white p-2 border-3 border-black shadow-[3px_3px_0px_rgba(45,36,64,1)]">
                <div className="text-slate-500 font-bold">Yaw (α)</div>
                <div className="text-sm font-black" style={{ color: 'var(--purple)' }}>{orientationData.alpha}°</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Instructions */}
      <div className="text-center text-slate-500 text-xs mt-4">
        {status === 'connected' ? (
          <p>Hold your phone like a cricket bat handle and point it towards the screen, then click Calibrate.</p>
        ) : (
          <p>Ensure your desktop and phone are connected to the same Wi-Fi network.</p>
        )}
      </div>
    </div>
  );
}

export default ControllerScreen;
