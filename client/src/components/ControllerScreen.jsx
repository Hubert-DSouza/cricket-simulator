import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Smartphone, RefreshCw, Compass, ShieldAlert, Wifi, WifiOff, Play, ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import { log, setSocketForLogging, updateDebugState, debugLog } from '../utils/logger';
import * as THREE from 'three';
import { BACKEND_URL } from '../config';

// Module-level reusable THREE objects to avoid allocating memory on every sensor event
const reusableEuler = new THREE.Euler();
const reusableQuaternion = new THREE.Quaternion();
const degToRad = Math.PI / 180;

function ControllerScreen({ initialRoomCode }) {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('controller_theme_dark') !== 'false';
  });

  const toggleTheme = () => {
    setIsDarkMode(prev => {
      const next = !prev;
      localStorage.setItem('controller_theme_dark', String(next));
      return next;
    });
  };

  const theme = {
    bg: isDarkMode ? '#0d1b2e' : '#f7f5f0',
    cardBg: isDarkMode ? '#0f172a' : '#ffffff',
    inputBg: isDarkMode ? '#1e293b' : '#eae6dc',
    textPrimary: isDarkMode ? '#ffffff' : '#0f172a',
    textSecondary: isDarkMode ? '#cbd5e1' : '#334155',
    textMuted: isDarkMode ? '#64748b' : '#64748b',
    accent: '#ff4d5a',
    green: '#4ecb71',
    yellow: '#ffc93c',
    cardShadow: isDarkMode 
      ? '0 10px 25px -5px rgba(0, 0, 0, 0.4), 0 8px 10px -6px rgba(0, 0, 0, 0.4)' 
      : '0 10px 25px -5px rgba(15, 23, 42, 0.08), 0 8px 10px -6px rgba(15, 23, 42, 0.08)',
    border: isDarkMode ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(15, 23, 42, 0.08)'
  };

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

  const [isCalibrated, setIsCalibrated] = useState(false);

  const socketRef = useRef(null);
  const sensorDataRef = useRef({
    alpha: 0,
    beta: 0,
    gamma: 0,
    acceleration: { x: 0, y: 0, z: 0 },
    _lastRaw: { x: 0, y: 0, z: 0 },
    _hasLastRaw: false,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    calibrate: false
  });
  const animFrameRef = useRef(null);
  const hasLoggedDataSentRef = useRef(false);
  const calibrateTimeoutRef = useRef(null);
  
  const sensorHistoryRef = useRef([]); // Stores { accelMag, alpha, beta, gamma, timestamp }
  const MAX_HISTORY_LEN = 60; // ~1.0 second of data at 60Hz

  const [isAutoMode, setIsAutoMode] = useState(false);
  const [gameOverData, setGameOverData] = useState(null); // { score, balls }
  const [autoCountdown, setAutoCountdown] = useState(null);
  const [shareSuccess, setShareSuccess] = useState(false);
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
    window.__debugTransportMode = transportMode;
  }, [transportMode]);

  const [directSensorStreaming, setDirectSensorStreaming] = useState(false);
  const directSensorStreamingRef = useRef(false);
  useEffect(() => {
    directSensorStreamingRef.current = directSensorStreaming;
  }, [directSensorStreaming]);

  // Throttled 10Hz React state update to refresh UI orientation numbers without dragging down the hot path
  useEffect(() => {
    if (sensorState !== 'active') return;
    const uiInterval = setInterval(() => {
      setOrientationData({
        alpha: Math.round(sensorDataRef.current.alpha),
        beta: Math.round(sensorDataRef.current.beta),
        gamma: Math.round(sensorDataRef.current.gamma)
      });
    }, 100);
    return () => clearInterval(uiInterval);
  }, [sensorState]);

  const sensorEventCountRef = useRef(0);
  const packetSendCountRef = useRef(0);
  const lastSendTimeRef = useRef(0);

  // Diagnostic Hz trackers
  const lastRateTimeRef = useRef(performance.now());
  const phoneSensorHzRef = useRef(0);
  const phoneSentHzRef = useRef(0);
  const tempSensorEventsRef = useRef(0);
  const tempSentPacketsRef = useRef(0);

  const roleRef = useRef(initialRole);
  useEffect(() => {
    roleRef.current = role;
    window.__debugRoomInfo = {
      role: role,
      localSlot: role === 'host' || role === 'playerA' ? 1 : 2,
      roomCode: roomCode,
      mode: 'duel'
    };
  }, [role, roomCode]);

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

    sensorHistoryRef.current = [];
    setIsCalibrated(false);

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

    const socket = io(BACKEND_URL, {
      transports: ['websocket'],
      secure: true,
      rejectUnauthorized: false, // Needed for self-signed certificates
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.5
    });
    
    socketRef.current = socket;
    setSocketForLogging(socket);
    
    // Track ping interval local cleanup reference
    let localPingInterval = null;

    socket.on('connect', () => {
      console.log(`[MOBILE_SOCKET] Connected! socketId=${socket.id}. Emitting join-room with roomCode=${code}, role=${roleRef.current}`);
      socket.emit('join-room', code, roleRef.current);
    });

    socket.on('joined-successfully', (data) => {
      console.log(`[MOBILE_SOCKET] Joined room successfully! roomCode=${code}. Server data:`, data);
      setStatus('connected');
      setIsAutoMode(false); // Make sure auto bowl starts OFF in lobby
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
      window.__debugLatestRTT = pingTime;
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
          window.__debugPeerConnection = pc;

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
            window.__debugDataChannel = dc;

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

    socket.on('sync-autobowl', (enabled) => {
      setIsAutoMode(enabled);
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
      setGameOverData(null); // Clear game-over overlay to return to active controller screen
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
      setGameOverData(null);
    });

    socket.on('game-over', (data) => {
      debugLog('Game over received from desktop:', data);
      // Keep auto bowl state ON if it was enabled in-game
      setGameOverData(data);
    });

    socket.on('duel-match-finished', ({ slot1, slot2, winner }) => {
      debugLog('[DUEL] Match finished received:', { slot1, slot2, winner });
      const isHost = roleRef.current === 'host' || roleRef.current === 'playerA';
      const myScore = isHost ? slot1.score : slot2.score;
      const myWickets = isHost ? slot1.wickets : slot2.wickets;
      
      setGameOverData({
        score: myScore,
        wickets: myWickets,
        balls: 'Completed',
        isDuel: true,
        winner,
        slot1,
        slot2
      });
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
      console.error("[MOBILE_SOCKET] error-msg received from server:", msg);
      setStatus('error');
      setErrorMsg(msg);
      if (localPingInterval) clearInterval(localPingInterval);
      socket.disconnect();
    });

    socket.on('desktop-disconnected', () => {
      console.warn(
        "[MOBILE_SOCKET_DESKTOP_DISCONNECTED]",
        {
          socketId: socket.id,
          roomCode,
          assignedSlot: roleRef.current,
          timestamp: Date.now()
        }
      );
      setStatus('disconnected');
      setErrorMsg('Game session ended by desktop.');
      if (localPingInterval) clearInterval(localPingInterval);
      socket.disconnect();
    });

    socket.on('disconnect', (reason) => {
      console.log(
        "[MOBILE_SOCKET_DISCONNECT]",
        {
          socketId: socket.id,
          roomCode,
          assignedSlot: roleRef.current,
          reason,
          timestamp: Date.now()
        }
      );
      setStatus('disconnected');
      if (localPingInterval) clearInterval(localPingInterval);
      updateDebugState('socket', 'Disconnected ❌');
    });

    socket.on('connect_error', (error) => {
      console.error(
        "[MOBILE_SOCKET_CONNECT_ERROR]",
        {
          socketId: socket.id,
          roomCode,
          assignedSlot: roleRef.current,
          error: error.message,
          timestamp: Date.now()
        }
      );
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
      if (calibrateTimeoutRef.current) {
        clearTimeout(calibrateTimeoutRef.current);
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
    tempSentPacketsRef.current++;
    const now = performance.now();
    const dt = now - lastRateTimeRef.current;
    if (dt >= 1000) {
      phoneSensorHzRef.current = Math.round((tempSensorEventsRef.current * 1000) / dt);
      phoneSentHzRef.current = Math.round((tempSentPacketsRef.current * 1000) / dt);
      tempSensorEventsRef.current = 0;
      tempSentPacketsRef.current = 0;
      lastRateTimeRef.current = now;
    }

    const payload = {
      ...sensorDataRef.current,
      timestamp: Date.now(),
      phoneSensorHz: phoneSensorHzRef.current,
      phoneSentHz: phoneSentHzRef.current
    };

    if (!hasLoggedDataSentRef.current) {
      log('controller_data_sent');
      hasLoggedDataSentRef.current = true;
    }

    // Populate window global debug variables
    window.__debugLatestPhoneSensorHz = phoneSensorHzRef.current;
    window.__debugLatestPhoneSentHz = phoneSentHzRef.current;
    window.__debugLatestPhoneQuat = {
      x: sensorDataRef.current.qx || 0,
      y: sensorDataRef.current.qy || 0,
      z: sensorDataRef.current.qz || 0,
      w: sensorDataRef.current.qw || 1
    };
    window.__debugLatestPhoneTimestamp = payload.timestamp;
    window.__debugLastReceivedPacketTime = Date.now();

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

  // Auto-calibration removed. Calibration is manual only via the CALIBRATE button.


  const startSensorListeners = () => {
    setSensorState('active');

    window.addEventListener('deviceorientation', (e) => {
      if (e.alpha !== null && e.beta !== null && e.gamma !== null) {
        sensorEventCountRef.current++;
        tempSensorEventsRef.current++;

        const sData = sensorDataRef.current;
        sData.alpha = e.alpha;
        sData.beta = e.beta;
        sData.gamma = e.gamma;

        // Calculate Quaternion using module-level pre-allocated objects
        reusableEuler.set(e.beta * degToRad, e.alpha * degToRad, -e.gamma * degToRad, 'YXZ');
        reusableQuaternion.setFromEuler(reusableEuler);
        
        sData.qx = reusableQuaternion.x;
        sData.qy = reusableQuaternion.y;
        sData.qz = reusableQuaternion.z;
        sData.qw = reusableQuaternion.w;
        
        if (sensorEventCountRef.current % 100 === 0) {
          // Muted verbose orientation logging
        }
        
        // Auto-calibration removed – sensor history no longer tracked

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
      const sData = sensorDataRef.current;
      if (e.acceleration && (e.acceleration.x !== null || e.acceleration.y !== null)) {
        sData.acceleration.x = e.acceleration.x || 0;
        sData.acceleration.y = e.acceleration.y || 0;
        sData.acceleration.z = e.acceleration.z || 0;
      } else if (e.accelerationIncludingGravity) {
        const currX = e.accelerationIncludingGravity.x || 0;
        const currY = e.accelerationIncludingGravity.y || 0;
        const currZ = e.accelerationIncludingGravity.z || 0;
        
        if (sData._hasLastRaw) {
          sData.acceleration.x = (currX - sData._lastRaw.x) * 5;
          sData.acceleration.y = (currY - sData._lastRaw.y) * 5;
          sData.acceleration.z = (currZ - sData._lastRaw.z) * 5;
        } else {
          sData.acceleration.x = 0;
          sData.acceleration.y = 0;
          sData.acceleration.z = 0;
        }
        sData._lastRaw.x = currX;
        sData._lastRaw.y = currY;
        sData._lastRaw.z = currZ;
        sData._hasLastRaw = true;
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
    console.log("handleCalibrate triggered on controller, socket connected:", socketRef.current?.connected);
    
    const payload = {
      ...sensorDataRef.current,
      calibrate: true,
      timestamp: Date.now()
    };
    
    // 1. Try sending directly over WebRTC DataChannel first
    if (transportModeRef.current === 'webrtc' && dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
      try {
        console.log("Sending calibrate packet over WebRTC DataChannel");
        dataChannelRef.current.send(JSON.stringify(payload));
      } catch (err) {
        console.error('Failed to send calibrate packet over WebRTC DataChannel:', err);
      }
    }
    
    // 2. Also send/fallback via Socket.io signaling
    if (socketRef.current && socketRef.current.connected) {
      console.log("Emitting sensor-data with calibrate:true to server");
      socketRef.current.emit('sensor-data', payload);
    } else {
      console.warn("Socket not connected for calibrate fallback");
    }

    setIsCalibrated(true);
    if (calibrateTimeoutRef.current) {
      clearTimeout(calibrateTimeoutRef.current);
    }
    calibrateTimeoutRef.current = setTimeout(() => {
      setIsCalibrated(false);
      calibrateTimeoutRef.current = null;
    }, 1500);
    
    if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
      window.navigator.vibrate(80);
    }
  };

  const handleReconnect = () => {
    if (socketRef.current) {
      socketRef.current.disconnect();
    }
    setStatus('disconnected');
  };

  return (
    <div id="controller-screen-root" className="w-full h-full flex flex-col justify-between p-4 select-none overflow-y-auto" style={{ boxSizing: 'border-box', backgroundColor: theme.bg, color: theme.textPrimary, transition: 'background-color 0.3s ease, color 0.3s ease', fontFamily: "'Space Grotesk', sans-serif" }}>

      {/* Header */}
      <header className="flex justify-between items-center pb-4 mb-6 gap-2" style={{ borderBottom: theme.border }}>
        <div className="flex items-center gap-1.5 min-w-0">
          <Smartphone className="w-5 h-5 flex-shrink-0" style={{ color: theme.accent }} />
          <h1 className="text-sm sm:text-lg md:text-xl font-black uppercase tracking-tight truncate" style={{ fontFamily: "'Bungee', sans-serif", color: theme.textPrimary }}>
            SWING CONTROLLER
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {/* Theme Toggle Button */}
          <button 
            onClick={toggleTheme}
            style={{
              background: 'transparent',
              border: 'none',
              color: theme.textPrimary,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '6px',
              transition: 'transform 0.2s, color 0.2s',
              outline: 'none',
              boxShadow: 'none'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = theme.accent; e.currentTarget.style.transform = 'scale(1.1)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = theme.textPrimary; e.currentTarget.style.transform = 'scale(1)'; }}
            title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {isDarkMode ? (
              /* Moon Icon */
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              /* Sun Icon */
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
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

          <button
            onClick={handleReconnect}
            className="uppercase flex items-center justify-center gap-1.5 text-xs text-white font-black"
            style={{
              backgroundColor: status === 'connected' ? theme.green : theme.accent,
              color: '#ffffff',
              padding: '8px 16px',
              fontSize: '0.75rem',
              fontWeight: '900',
              borderRadius: '0px',
              border: 'none',
              boxShadow: theme.cardShadow,
              cursor: 'pointer',
              width: 'auto',
              minHeight: 0,
              boxSizing: 'border-box',
              transition: 'all 0.2s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-1px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'none';
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" /> Reconnect
          </button>
        </div>
      </header>

      {/* Main Area */}
      <div className="flex-1 flex flex-col justify-center gap-8 py-4">
        {status !== 'connected' ? (
          <div className="p-6 flex flex-col gap-6" style={{ backgroundColor: theme.cardBg, border: theme.border, borderRadius: '0px', boxShadow: theme.cardShadow }}>
            <h2 className="text-xl font-bold text-center uppercase tracking-wider" style={{ fontFamily: "'Bungee', sans-serif", color: theme.textPrimary, margin: 0 }}>
              PAIR WITH GAME
            </h2>
            <div className="flex flex-col gap-4">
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
                  backgroundColor: theme.inputBg,
                  border: theme.border,
                  borderRadius: '0px',
                  padding: '16px 12px',
                  textAlign: 'center',
                  fontSize: '2.5rem',
                  fontWeight: '900',
                  letterSpacing: '0.2em',
                  color: theme.textPrimary,
                  boxShadow: 'none',
                  outline: 'none',
                  transition: 'all 0.2s'
                }}
              />
              <button
                onClick={() => connectToRoom(roomCode)}
                disabled={roomCode.length !== 4 || status === 'connecting'}
                style={{
                  width: '100%',
                  padding: '16px',
                  backgroundColor: (roomCode.length !== 4 || status === 'connecting') ? theme.inputBg : theme.accent,
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '0px',
                  fontWeight: '900',
                  fontSize: '1.1rem',
                  fontFamily: "'Space Grotesk', sans-serif",
                  cursor: (roomCode.length !== 4 || status === 'connecting') ? 'not-allowed' : 'pointer',
                  boxShadow: theme.cardShadow,
                  transition: 'all 0.2s',
                  textTransform: 'uppercase'
                }}
                onMouseEnter={(e) => {
                  if (roomCode.length === 4 && status !== 'connecting') {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'none';
                }}
              >
                CONNECT & JOIN GAME
              </button>
            </div>
            {errorMsg && (
              <div className="flex gap-2 text-red p-3 text-sm items-start" style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '0px', color: '#ef4444' }}>
                <ShieldAlert className="w-5 h-5 flex-shrink-0" />
                <span className="font-bold">{errorMsg}</span>
              </div>
            )}
          </div>
        ) : sensorState === 'prompt' ? (
          <div className="text-center p-8 flex flex-col items-center gap-6" style={{ backgroundColor: theme.cardBg, border: theme.border, borderRadius: '0px', boxShadow: theme.cardShadow }}>
            <Compass className="w-16 h-16" style={{ color: theme.accent }} />
            <div>
              <h2 className="text-xl font-bold uppercase tracking-wider" style={{ fontFamily: "'Bungee', sans-serif", color: theme.textPrimary, margin: 0 }}>
                CALIBRATION & SENSORS
              </h2>
              <p className="text-sm font-semibold mt-2" style={{ color: theme.textSecondary, lineHeight: '1.4' }}>
                This game uses your phone's gyroscope and accelerometer to swing the cricket bat. Please allow sensor access.
              </p>
            </div>
            <button
              onClick={requestSensors}
              style={{
                width: '100%',
                padding: '16px',
                backgroundColor: theme.green,
                color: '#ffffff',
                border: 'none',
                borderRadius: '0px',
                fontWeight: '900',
                fontSize: '1.1rem',
                fontFamily: "'Space Grotesk', sans-serif",
                cursor: 'pointer',
                boxShadow: theme.cardShadow,
                transition: 'all 0.2s',
                textTransform: 'uppercase'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
              }}
            >
              ALLOW SENSORS & PLAY
            </button>
          </div>
        ) : sensorState === 'unsupported' ? (
          <div className="text-center p-8 flex flex-col items-center gap-4" style={{ backgroundColor: theme.cardBg, border: `1px solid ${theme.accent}`, borderRadius: '0px', boxShadow: theme.cardShadow }}>
            <ShieldAlert className="w-16 h-16" style={{ color: theme.accent }} />
            <h2 className="text-xl font-bold uppercase tracking-wider" style={{ fontFamily: "'Bungee', sans-serif", color: theme.accent, margin: 0 }}>
              SENSORS BLOCKED
            </h2>
            <p className="text-sm font-semibold" style={{ color: theme.textSecondary }}>
              Your device or browser doesn't support orientation sensors, or permissions were denied. Ensure you are on HTTPS.
            </p>
            {errorMsg && <p className="text-xs text-rose-500 font-mono font-bold">{errorMsg}</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-6 items-center justify-center w-full max-w-md mx-auto" style={{ boxSizing: 'border-box' }}>
            {/* Auto Mode Toggle Button */}
            <button
              onClick={() => setIsAutoMode(prev => {
                const next = !prev;
                if (socketRef.current) socketRef.current.emit('sync-autobowl', next);
                return next;
              })}
              className="w-full py-4 text-base font-black uppercase transition-all duration-100 flex items-center justify-center gap-2"
              style={{
                backgroundColor: isAutoMode ? theme.green : theme.cardBg,
                color: isAutoMode ? '#ffffff' : theme.textPrimary,
                border: theme.border,
                borderRadius: '0px',
                boxShadow: theme.cardShadow,
                cursor: 'pointer',
                fontFamily: "'Space Grotesk', sans-serif",
                transition: 'all 0.2s'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
              }}
            >
              <span className="w-2.5 h-2.5 rounded-full animate-ping" style={{ backgroundColor: isAutoMode ? '#ffffff' : theme.green, display: 'inline-block' }}></span>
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
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '16px',
                width: '100%',
                height: '200px',
                backgroundColor: isAutoMode ? theme.inputBg : theme.accent,
                color: isAutoMode ? theme.textSecondary : '#ffffff',
                border: 'none',
                borderRadius: '0px',
                boxShadow: theme.cardShadow,
                cursor: isAutoMode ? 'not-allowed' : 'pointer',
                opacity: isAutoMode ? 0.7 : 1,
                fontFamily: "'Space Grotesk', sans-serif",
                transition: 'all 0.2s',
                pointerEvents: isAutoMode ? 'none' : 'auto'
              }}
              onMouseEnter={(e) => {
                if (!isAutoMode) {
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
              }}
            >
              <Play className="w-10 h-10 fill-current" />
              <span className="font-bold text-2xl uppercase tracking-widest" style={{ fontFamily: "'Bungee', sans-serif" }}>
                {isAutoMode 
                  ? (autoCountdown !== null ? `BOWLER ${autoCountdown}...` : 'AUTO BOWLING') 
                  : 'PITCH BALL'}
              </span>
            </button>

            {/* Adjust View Panel */}
            <div className="flex w-full items-center justify-between p-3" style={{ backgroundColor: theme.cardBg, border: theme.border, borderRadius: '0px', boxShadow: theme.cardShadow }}>
              <span className="text-[11px] font-bold uppercase tracking-wider pl-1 font-mono" style={{ color: theme.textSecondary }}>ADJUST VIEW</span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'left');
                    }
                  }}
                  className="cursor-pointer transition flex items-center justify-center"
                  style={{ 
                    width: '40px', 
                    height: '40px',
                    backgroundColor: theme.inputBg,
                    border: 'none',
                    borderRadius: '0px',
                    color: theme.textPrimary,
                    boxShadow: theme.cardShadow,
                    transition: 'all 0.2s'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}
                >
                  <ChevronLeft className="w-6 h-6" style={{ color: theme.textPrimary }} />
                </button>
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'reset');
                    }
                  }}
                  className="px-4 cursor-pointer transition text-[11px] font-bold font-mono flex items-center justify-center"
                  style={{ 
                    height: '40px',
                    backgroundColor: theme.inputBg,
                    border: 'none',
                    borderRadius: '0px',
                    color: theme.textPrimary,
                    boxShadow: theme.cardShadow,
                    transition: 'all 0.2s'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}
                >
                  RESET
                </button>
                <button
                  onClick={() => {
                    if (socketRef.current && socketRef.current.connected) {
                      socketRef.current.emit('adjust-view', 'right');
                    }
                  }}
                  className="cursor-pointer transition flex items-center justify-center"
                  style={{ 
                    width: '40px', 
                    height: '40px',
                    backgroundColor: theme.inputBg,
                    border: 'none',
                    borderRadius: '0px',
                    color: theme.textPrimary,
                    boxShadow: theme.cardShadow,
                    transition: 'all 0.2s'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}
                >
                  <ChevronRight className="w-6 h-6" style={{ color: theme.textPrimary }} />
                </button>
              </div>
            </div>

            {/* Actions Panel (Calibrate - Full Width) */}
            <div className="w-full">
              <button
                onClick={handleCalibrate}
                className="uppercase flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: isCalibrated ? theme.green : '#8b5cf6',
                  color: '#ffffff',
                  width: '100%',
                  padding: '14px 12px',
                  fontSize: '1rem',
                  fontWeight: '900',
                  fontFamily: "'Space Grotesk', sans-serif",
                  border: 'none',
                  borderRadius: '0px',
                  boxShadow: theme.cardShadow,
                  transition: 'all 0.2s',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  cursor: 'pointer'
                }}
                onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}
              >
                <RefreshCw className={`w-5 h-5 ${isCalibrated ? '' : 'animate-spin-slow'}`} /> {isCalibrated ? 'CALIBRATED' : 'CALIBRATE'}
              </button>
            </div>


          </div>
        )}
      </div>

      {/* Footer Instructions */}
      <div className="text-center text-xs mt-4" style={{ color: theme.textMuted }}>
        {status === 'connected' ? (
          <p>Hold your phone like a cricket bat handle and point it towards the screen, then click Calibrate.</p>
        ) : (
          <p>Ensure your desktop and phone are connected to the same Wi-Fi network.</p>
        )}
      </div>


      {/* Game Over Mini Scorecard Overlay */}
      {gameOverData && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: isDarkMode ? 'rgba(2,6,23,0.92)' : 'rgba(240,245,255,0.94)',
          backdropFilter: 'blur(12px)',
          zIndex: 20000,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          padding: '32px 24px', boxSizing: 'border-box',
          gap: '28px',
        }}>
          {/* Score */}
          <div style={{ textAlign: 'center' }}>
            {gameOverData.isDuel ? (
              <>
                <div style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '2.5rem',
                  color: gameOverData.winner === 'draw' ? '#eab308' : (
                    (gameOverData.winner === 'slot1' && (role === 'host' || role === 'playerA')) ||
                    (gameOverData.winner === 'slot2' && (role === 'guest' || role === 'playerB'))
                  ) ? '#22c55e' : '#ef4444',
                  marginBottom: '10px'
                }}>
                  {gameOverData.winner === 'draw' ? 'DRAW' : (
                    (gameOverData.winner === 'slot1' && (role === 'host' || role === 'playerA')) ||
                    (gameOverData.winner === 'slot2' && (role === 'guest' || role === 'playerB'))
                  ) ? 'YOU WIN!' : 'YOU LOST'}
                </div>
                <div style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '2rem',
                  color: isDarkMode ? '#f1f5f9' : 'var(--ink)'
                }}>
                  YOU: {gameOverData.score}/{gameOverData.wickets || 0}
                </div>
                <div style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '1.5rem',
                  color: '#64748b',
                  marginTop: '6px'
                }}>
                  THEM: {role === 'host' || role === 'playerA' ? `${gameOverData.slot2.score}/${gameOverData.slot2.wickets}` : `${gameOverData.slot1.score}/${gameOverData.slot1.wickets}`}
                </div>
              </>
            ) : (
              <>
                <div style={{
                  fontFamily: "'Bungee', sans-serif",
                  fontSize: '7rem', lineHeight: 1,
                  color: isDarkMode ? '#f1f5f9' : 'var(--ink)',
                }}>
                  {gameOverData.score}
                  <span style={{ fontSize: '2.2rem', color: '#94a3b8', marginLeft: '10px', fontFamily: "'Space Grotesk', sans-serif" }}>
                    ({gameOverData.balls})
                  </span>
                </div>
                <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1rem', color: '#64748b', letterSpacing: '0.08em', marginTop: '6px' }}>
                  CAN YOUR FRIENDS BEAT IT?
                </div>
              </>
            )}
          </div>

          {/* Challenge a Friend */}
          {!gameOverData.isDuel && (
            <button
              onClick={() => {
                const fours = gameOverData.fours || 0;
                const sixes = gameOverData.sixes || 0;
                
                const shareText = gameOverData.isCrazyGames
                  ? `I scored ${gameOverData.score} in Swing Cricket on CrazyGames\n${fours} fours | ${sixes} sixes \nCan you beat me?`
                  : `I scored ${gameOverData.score} in Swing Sports\n${fours} fours | ${sixes} sixes \nCan you beat me?\n🏏 https://swingsports.online`;
                
                if (navigator.share) {
                  navigator.share({
                    title: gameOverData.isCrazyGames ? 'Cricket on CrazyGames' : 'Cricket – Swing Sports',
                    text: shareText
                  }).catch(e => {
                    console.log('Share failed:', e);
                    if (e.name !== 'AbortError') {
                      navigator.clipboard?.writeText(shareText);
                      setShareSuccess(true);
                      setTimeout(() => setShareSuccess(false), 2500);
                      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}`, '_blank');
                    }
                  });
                } else {
                  navigator.clipboard?.writeText(shareText);
                  setShareSuccess(true);
                  setTimeout(() => setShareSuccess(false), 2500);
                  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}`, '_blank');
                }
              }}
              style={{
                width: '100%', maxWidth: '340px',
                backgroundColor: 'var(--sky)', color: 'var(--ink)',
                border: 'none', padding: '20px 24px',
                fontFamily: "'Bungee', sans-serif", fontSize: '1.3rem',
                letterSpacing: '0.04em', cursor: 'pointer',
                transition: 'transform 0.1s',
              }}
              onTouchStart={e => e.currentTarget.style.transform='scale(0.97)'}
              onTouchEnd={e => e.currentTarget.style.transform='scale(1)'}
            >
              {shareSuccess ? 'COPIED!' : 'CHALLENGE A FRIEND 🏏'}
            </button>
          )}

          {/* Play Again */}
          <button
            onClick={() => {
              if (socketRef.current && socketRef.current.connected) {
                if (gameOverData.isDuel) {
                  socketRef.current.emit('duel-play-again');
                } else {
                  socketRef.current.emit('mobile-play-again');
                }
              }
              setGameOverData(null);
            }}
            style={{
              width: '100%', maxWidth: '340px',
              backgroundColor: 'var(--green)', color: '#ffffff',
              border: 'none', padding: '20px 24px',
              fontFamily: "'Bungee', sans-serif", fontSize: '1.3rem',
              letterSpacing: '0.04em', cursor: 'pointer',
              transition: 'transform 0.1s',
            }}
            onTouchStart={e => e.currentTarget.style.transform='scale(0.97)'}
            onTouchEnd={e => e.currentTarget.style.transform='scale(1)'}
          >
            PLAY AGAIN
          </button>

          {/* Duel Exit Button */}
          {gameOverData.isDuel && (
            <button
              onClick={() => {
                if (socketRef.current && socketRef.current.connected) {
                  socketRef.current.emit('duel-exit');
                }
                setGameOverData(null);
              }}
              style={{
                width: '100%', maxWidth: '340px',
                backgroundColor: 'var(--coral)', color: '#ffffff',
                border: 'none', padding: '20px 24px',
                fontFamily: "'Bungee', sans-serif", fontSize: '1.3rem',
                letterSpacing: '0.04em', cursor: 'pointer',
                transition: 'transform 0.1s',
              }}
              onTouchStart={e => e.currentTarget.style.transform='scale(0.97)'}
              onTouchEnd={e => e.currentTarget.style.transform='scale(1)'}
            >
              EXIT
            </button>
          )}
        </div>
      )}

    </div>
  );
}

export default ControllerScreen;


