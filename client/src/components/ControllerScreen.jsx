import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Smartphone, RefreshCw, Compass, ShieldAlert, Wifi, WifiOff, Play, ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import { log, setSocketForLogging, updateDebugState, debugLog } from '../utils/logger';
import * as THREE from 'three';
import { Html5Qrcode } from 'html5-qrcode';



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

  const [isCalibrated, setIsCalibrated] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const html5QrcodeRef = useRef(null);

  const stopScanning = () => {
    if (html5QrcodeRef.current && html5QrcodeRef.current.isScanning) {
      html5QrcodeRef.current.stop().then(() => {
        setIsScanning(false);
      }).catch(err => {
        console.error("Failed to stop scanner:", err);
        setIsScanning(false);
      });
    } else {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    let activeScanner = null;
    if (isScanning) {
      const scanner = new Html5Qrcode("qr-reader");
      html5QrcodeRef.current = scanner;
      activeScanner = scanner;

      const qrCodeSuccessCallback = (decodedText, decodedResult) => {
        debugLog(`QR Scan Success: ${decodedText}`);
        
        if (decodedText.trim() === 'calibrate') {
          const payload = {
            ...sensorDataRef.current,
            calibrate: true,
            timestamp: Date.now()
          };
          
          if (transportModeRef.current === 'webrtc' && dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
            try {
              dataChannelRef.current.send(JSON.stringify(payload));
            } catch (err) {
              console.error('Failed to send calibrate packet over WebRTC DataChannel:', err);
            }
          }
          
          if (socketRef.current && socketRef.current.connected) {
            socketRef.current.emit('sensor-data', payload);
          }
          
          autoCalibratedRef.current = true;
          setIsCalibrated(true);
          
          if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
            window.navigator.vibrate(80);
          }
          stopScanning();
          return;
        }

        try {
          const url = new URL(decodedText);
          const params = new URLSearchParams(url.search);
          const scannedRoom = params.get('room');
          const scannedRole = params.get('role');
          
          if (scannedRoom && scannedRoom.length === 4) {
            setRoomCode(scannedRoom);
            if (scannedRole === 'host' || scannedRole === 'guest') {
              setRole(scannedRole);
            }
            
            // Stop scanning and connect
            if (scanner.isScanning) {
              scanner.stop().then(() => {
                setIsScanning(false);
                connectToRoom(scannedRoom, true);
              }).catch(err => {
                console.error("Error stopping scanner after success:", err);
                setIsScanning(false);
                connectToRoom(scannedRoom, true);
              });
            } else {
              setIsScanning(false);
              connectToRoom(scannedRoom, true);
            }
          } else {
            alert("Invalid QR Code for Swing Sports. Room code should be 4 digits.");
          }
        } catch (err) {
          // Fallback: Check if the text itself is just a 4 digit code
          const codeVal = decodedText.trim();
          if (codeVal.length === 4 && !isNaN(codeVal)) {
            setRoomCode(codeVal);
            if (scanner.isScanning) {
              scanner.stop().then(() => {
                setIsScanning(false);
                connectToRoom(codeVal, true);
              }).catch(e => {
                setIsScanning(false);
                connectToRoom(codeVal, true);
              });
            } else {
              setIsScanning(false);
              connectToRoom(codeVal, true);
            }
          } else {
            alert("Scanned QR code does not contain a valid game pairing URL.");
          }
        }
      };

      const config = { fps: 10, qrbox: { width: 250, height: 250 } };

      scanner.start(
        { facingMode: "environment" },
        config,
        qrCodeSuccessCallback,
        (errorMessage) => {
          // Keep it quiet for regular scanning logs
        }
      ).catch(err => {
        console.error("Failed to start QR scanner:", err);
        alert("Could not open camera. Please grant camera permissions or enter the code manually.");
        setIsScanning(false);
      });
    }

    return () => {
      if (activeScanner && activeScanner.isScanning) {
        activeScanner.stop().catch(err => console.error("Error stopping QR scanner in cleanup:", err));
      }
    };
  }, [isScanning]);

  const socketRef = useRef(null);
  const sensorDataRef = useRef({ alpha: 0, beta: 0, gamma: 0, acceleration: { x: 0, y: 0, z: 0 } });
  const animFrameRef = useRef(null);
  const hasLoggedDataSentRef = useRef(false);
  
  const autoCalibratedRef = useRef(false);
  const sensorHistoryRef = useRef([]); // Stores { accelMag, alpha, beta, gamma, timestamp }
  const MAX_HISTORY_LEN = 60; // ~1.0 second of data at 60Hz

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
  const connectToRoom = (code, autoCalibrate = false) => {
    if (!code) return;
    setStatus('connecting');
    updateDebugState('socket', 'Connecting 🟡');
    setErrorMsg('');

    autoCalibratedRef.current = false;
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

      if (autoCalibrate) {
        setTimeout(() => {
          if (socket.connected) {
            socket.emit('calibrate');
            debugLog('Auto-calibration triggered on connect from QR scan.');
          }
        }, 500);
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

  const performPreSwingCalibration = () => {
    const history = sensorHistoryRef.current;
    if (history.length < 20) return false;

    // Walk backwards starting from 10 frames ago (to get out of the active swing acceleration phase)
    // and search for a stable window of 10 frames.
    let stableIndex = -1;
    for (let i = history.length - 10; i >= 10; i--) {
      // Check if the 10 frames before this point were stable
      let segmentIsStable = true;
      for (let j = i - 10; j <= i; j++) {
        if (history[j].accelMag > 0.40) {
          segmentIsStable = false;
          break;
        }
      }
      if (segmentIsStable) {
        stableIndex = i;
        break;
      }
    }

    if (stableIndex !== -1) {
      const stableSample = history[stableIndex];
      
      // Filter out flat-on-table positions (beta and gamma both close to 0)
      const isFlatOnTable = Math.abs(stableSample.beta) < 15 && Math.abs(stableSample.gamma) < 15;
      
      if (!isFlatOnTable) {
        // Calculate Quaternion for the stable sample
        const rad = Math.PI / 180;
        const euler = new THREE.Euler(stableSample.beta * rad, stableSample.alpha * rad, -stableSample.gamma * rad, 'YXZ');
        const quat = new THREE.Quaternion().setFromEuler(euler);

        const payload = {
          alpha: stableSample.alpha,
          beta: stableSample.beta,
          gamma: stableSample.gamma,
          qx: quat.x,
          qy: quat.y,
          qz: quat.z,
          qw: quat.w,
          calibrate: true,
          timestamp: Date.now()
        };

        if (socketRef.current && socketRef.current.connected) {
          socketRef.current.emit('sensor-data', payload);
        }

        autoCalibratedRef.current = true;
        setIsCalibrated(true);
        debugLog('Pre-swing back-trace calibration triggered successfully.');
        
        if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
          window.navigator.vibrate([100, 50, 100]); // double pulse
        }
        return true;
      }
    }
    return false;
  };

  const checkAutoCalibration = () => {
    const history = sensorHistoryRef.current;
    if (history.length < 15) return;

    const maxAccel = Math.max(...history.map(h => h.accelMag));
    const alphas = history.map(h => h.alpha);
    const betas = history.map(h => h.beta);
    const gammas = history.map(h => h.gamma);

    const angleDelta = (arr) => {
      let minVal = arr[0];
      let maxVal = arr[0];
      for (let i = 1; i < arr.length; i++) {
        let val = arr[i];
        if (Math.abs(val - arr[0]) > 180) {
          if (val > arr[0]) val -= 360;
          else val += 360;
        }
        if (val < minVal) minVal = val;
        if (val > maxVal) maxVal = val;
      }
      return maxVal - minVal;
    };

    const alphaSpread = angleDelta(alphas);
    const betaSpread = angleDelta(betas);
    const gammaSpread = angleDelta(gammas);

    const latestSample = history[history.length - 1];
    // Filter out flat-on-table positions
    const isFlatOnTable = Math.abs(latestSample.beta) < 15 && Math.abs(latestSample.gamma) < 15;

    const IS_STABLE = maxAccel < 0.18 && alphaSpread < 1.8 && betaSpread < 1.8 && gammaSpread < 1.8;

    if (IS_STABLE && !isFlatOnTable) {
      autoCalibratedRef.current = true;
      setIsCalibrated(true);
      if (socketRef.current && socketRef.current.connected) {
        socketRef.current.emit('calibrate');
      }
      debugLog('Auto-calibration triggered successfully based on stable resting orientation.');
      if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(80);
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

        // Calculate Quaternion
        const rad = Math.PI / 180;
        const euler = new THREE.Euler(e.beta * rad, e.alpha * rad, -e.gamma * rad, 'YXZ');
        const quat = new THREE.Quaternion().setFromEuler(euler);
        sensorDataRef.current.qx = quat.x;
        sensorDataRef.current.qy = quat.y;
        sensorDataRef.current.qz = quat.z;
        sensorDataRef.current.qw = quat.w;
        
        if (sensorEventCountRef.current % 100 === 0) {
          console.log("Phone orientation quaternion:", quat.x.toFixed(3), quat.y.toFixed(3), quat.z.toFixed(3), quat.w.toFixed(3));
        }
        
        // For UI feedback
        setOrientationData({
          alpha: Math.round(e.alpha),
          beta: Math.round(e.beta),
          gamma: Math.round(e.gamma)
        });

        // Track stability history for auto-calibration
        if (!autoCalibratedRef.current) {
          const accel = sensorDataRef.current.acceleration || { x: 0, y: 0, z: 0 };
          const accelMag = Math.sqrt(accel.x * accel.x + accel.y * accel.y + accel.z * accel.z);
          sensorHistoryRef.current.push({
            accelMag,
            alpha: e.alpha,
            beta: e.beta,
            gamma: e.gamma,
            timestamp: Date.now()
          });
          if (sensorHistoryRef.current.length > MAX_HISTORY_LEN) {
            sensorHistoryRef.current.shift();
          }

          // If a swing is detected (high acceleration spike) before calibration, try pre-swing back-tracing
          if (accelMag > 5.5) {
            performPreSwingCalibration();
          } else {
            checkAutoCalibration();
          }
        }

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
      let ax = 0, ay = 0, az = 0;
      if (e.acceleration && (e.acceleration.x !== null || e.acceleration.y !== null)) {
        ax = e.acceleration.x || 0;
        ay = e.acceleration.y || 0;
        az = e.acceleration.z || 0;
      } else if (e.accelerationIncludingGravity) {
        const currX = e.accelerationIncludingGravity.x || 0;
        const currY = e.accelerationIncludingGravity.y || 0;
        const currZ = e.accelerationIncludingGravity.z || 0;
        
        if (sensorDataRef.current._lastRaw) {
          // Scale raw difference to approximate linear acceleration spikes
          ax = (currX - sensorDataRef.current._lastRaw.x) * 5;
          ay = (currY - sensorDataRef.current._lastRaw.y) * 5;
          az = (currZ - sensorDataRef.current._lastRaw.z) * 5;
        }
        sensorDataRef.current._lastRaw = { x: currX, y: currY, z: currZ };
      }
      sensorDataRef.current.acceleration = { x: ax, y: ay, z: az };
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
    const payload = { type: 'request-calibration' };
    
    // 1. Try sending directly over WebRTC DataChannel first
    if (transportModeRef.current === 'webrtc' && dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
      try {
        console.log("Emitting request-calibration over WebRTC DataChannel");
        dataChannelRef.current.send(JSON.stringify(payload));
      } catch (err) {
        console.error('Failed to send request-calibration over WebRTC DataChannel:', err);
      }
    }
    
    // 2. Also send/fallback via Socket.io signaling
    if (socketRef.current && socketRef.current.connected) {
      console.log("Emitting request-calibration to server");
      socketRef.current.emit('request-calibration');
    } else {
      console.warn("Socket not connected for request-calibration fallback");
    }

    // 3. Briefly delay camera activation so the messages are fully sent before browser camera overlay mounts
    setTimeout(() => {
      setIsScanning(true);
    }, 150);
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

              <div style={{ display: 'flex', alignItems: 'center', margin: '0.25rem 0', gap: '0.5rem' }}>
                <div style={{ flex: 1, height: '2px', backgroundColor: 'var(--ink)', opacity: 0.15 }}></div>
                <span style={{ fontSize: '0.75rem', fontWeight: '900', color: '#64748b', fontFamily: 'monospace' }}>OR</span>
                <div style={{ flex: 1, height: '2px', backgroundColor: 'var(--ink)', opacity: 0.15 }}></div>
              </div>

              <button
                onClick={() => setIsScanning(true)}
                className="pairing-btn-action w-full py-4 text-lg flex items-center justify-center gap-2"
                style={{
                  backgroundColor: 'var(--purple)',
                  color: '#ffffff',
                  textShadow: '1px 1px 0 var(--ink)'
                }}
              >
                <Camera className="w-5 h-5" /> SCAN SCREEN QR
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
                  backgroundColor: isCalibrated ? 'var(--green)' : 'var(--purple)',
                  color: '#ffffff',
                  textShadow: '1px 1px 0 var(--ink)',
                  width: '100%',
                  padding: '14px 12px',
                  fontSize: '0.95rem',
                  transition: 'background-color 0.3s ease'
                }}
              >
                <RefreshCw className={`w-5 h-5 ${isCalibrated ? '' : 'animate-spin-slow'}`} /> {isCalibrated ? '✓ BAT CALIBRATED' : 'CALIBRATE BAT'}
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

      {isScanning && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(0,0,0,0.85)',
          zIndex: 10000,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            width: '100%',
            maxWidth: '450px',
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            border: '3px solid var(--ink)',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxShadow: '6px 6px 0 var(--ink)',
            color: 'var(--ink)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontFamily: "'Baloo 2', sans-serif", fontWeight: '900' }}>SCAN GAME QR CODE</h3>
              <button 
                onClick={stopScanning}
                style={{
                  backgroundColor: 'var(--coral)',
                  color: '#ffffff',
                  border: '2px solid var(--ink)',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
            <div id="qr-reader" style={{ width: '100%', overflow: 'hidden', borderRadius: '8px', border: '2px solid var(--ink)' }}></div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ControllerScreen;
