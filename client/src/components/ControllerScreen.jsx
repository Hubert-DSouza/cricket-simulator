import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Smartphone, RefreshCw, Compass, ShieldAlert, Wifi, WifiOff, Play } from 'lucide-react';

function ControllerScreen({ initialRoomCode }) {
  const [roomCode, setRoomCode] = useState(initialRoomCode || '');
  const [status, setStatus] = useState('disconnected'); // disconnected, connecting, connected, error
  const [sensorState, setSensorState] = useState('prompt'); // unsupported, prompt, active
  const [errorMsg, setErrorMsg] = useState('');
  const [orientationData, setOrientationData] = useState({ alpha: 0, beta: 0, gamma: 0 });

  const socketRef = useRef(null);
  const sensorDataRef = useRef({ alpha: 0, beta: 0, gamma: 0, acceleration: { x: 0, y: 0, z: 0 } });
  const animFrameRef = useRef(null);

  // Connect to the WebSocket server
  const connectToRoom = (code) => {
    if (!code) return;
    setStatus('connecting');
    setErrorMsg('');

    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    const socket = io(window.location.origin, {
      secure: true,
      rejectUnauthorized: false // Needed for self-signed certificates
    });
    
    socketRef.current = socket;
    
    // Track ping interval local cleanup reference
    let localPingInterval = null;

    socket.on('connect', () => {
      socket.emit('join-room', code);
    });

    socket.on('joined-successfully', () => {
      setStatus('connected');
      localStorage.setItem('lastRoomCode', code);

      // Ping server every 2 seconds to measure end-to-end round trip latency
      if (localPingInterval) clearInterval(localPingInterval);
      localPingInterval = setInterval(() => {
        if (socket.connected) {
          socket.emit('sensor-ping', Date.now());
        }
      }, 2000);
    });

    // Listen for pong from desktop
    socket.on('sensor-pong', (timestamp) => {
      const pingTime = Date.now() - timestamp;
      socket.emit('latency-report', pingTime);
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
    });

    socket.on('connect_error', () => {
      setStatus('error');
      setErrorMsg('Cannot connect to server. Ensure server is running and HTTPS is accepted.');
      if (localPingInterval) clearInterval(localPingInterval);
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
    };
  }, [initialRoomCode]);

  // Request mobile sensor permission and start listeners
  const requestSensors = async () => {
    if (typeof window === 'undefined') return;

    const hasOrientation = 'DeviceOrientationEvent' in window;
    const hasMotion = 'DeviceMotionEvent' in window;

    if (!hasOrientation) {
      setSensorState('unsupported');
      return;
    }

    try {
      // iOS 13+ requires permission request
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const permission = await DeviceOrientationEvent.requestPermission();
        if (permission === 'granted') {
          startSensorListeners();
        } else {
          setSensorState('unsupported');
          setErrorMsg('Permission to access sensors was denied.');
        }
      } else {
        // Android and older browsers
        startSensorListeners();
      }
    } catch (err) {
      console.error('Error requesting sensors:', err);
      setSensorState('unsupported');
      setErrorMsg('Failed to initialize sensors: ' + err.message);
    }
  };

  const startSensorListeners = () => {
    setSensorState('active');

    window.addEventListener('deviceorientation', (e) => {
      if (e.alpha !== null && e.beta !== null && e.gamma !== null) {
        sensorDataRef.current.alpha = e.alpha;
        sensorDataRef.current.beta = e.beta;
        sensorDataRef.current.gamma = e.gamma;
        
        // For UI feedback
        setOrientationData({
          alpha: Math.round(e.alpha),
          beta: Math.round(e.beta),
          gamma: Math.round(e.gamma)
        });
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

    // Start 60Hz streaming loop
    const streamLoop = () => {
      if (socketRef.current && socketRef.current.connected) {
        socketRef.current.emit('sensor-data', {
          ...sensorDataRef.current,
          timestamp: Date.now()
        });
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
    <div className="w-full min-h-screen flex flex-col justify-between p-4 bg-slate-950 text-slate-100 select-none overflow-y-auto" style={{ boxSizing: 'border-box' }}>
      {/* Header */}
      <div className="flex justify-between items-center pb-4 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Smartphone className="w-6 h-6 text-blue-500" />
          <h1 className="text-xl font-bold tracking-tight">BAT CONTROLLER</h1>
        </div>
        <div className="flex items-center gap-2">
          {status === 'connected' ? (
            <span className="flex items-center gap-1 text-sm text-green-500 font-semibold px-3 py-1 rounded-full bg-green-500/10 border border-green-500/20">
              <Wifi className="w-4 h-4" /> Connected
            </span>
          ) : status === 'connecting' ? (
            <span className="flex items-center gap-1 text-sm text-yellow-500 font-semibold px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/20">
              <RefreshCw className="w-4 h-4 animate-spin" /> Pairing
            </span>
          ) : (
            <span className="flex items-center gap-1 text-sm text-rose-500 font-semibold px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/20">
              <WifiOff className="w-4 h-4" /> Disconnected
            </span>
          )}
        </div>
      </div>

      {/* Main Area */}
      <div className="flex-1 flex flex-col justify-center gap-8 py-8">
        {status !== 'connected' ? (
          <div className="glass-panel p-6 flex flex-col gap-4">
            <h2 className="text-lg font-semibold text-slate-300 text-center">Pair with Game</h2>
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
                  backgroundColor: '#0f172a',
                  border: '1px solid #1e293b',
                  borderRadius: '12px',
                  padding: '12px',
                  textAlign: 'center',
                  fontSize: '1.75rem',
                  fontWeight: 'bold',
                  letterSpacing: '0.15em',
                  color: '#ffffff'
                }}
              />
              <button
                onClick={() => connectToRoom(roomCode)}
                disabled={roomCode.length !== 4 || status === 'connecting'}
                className="btn-primary"
                style={{
                  width: '100%',
                  padding: '14px 24px',
                  fontSize: '1.1rem',
                  fontWeight: 'bold'
                }}
              >
                Connect & Join Game
              </button>
            </div>
            {errorMsg && (
              <div className="flex gap-2 text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 text-sm items-start">
                <ShieldAlert className="w-5 h-5 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        ) : sensorState === 'prompt' ? (
          <div className="text-center p-8 glass-panel flex flex-col items-center gap-6">
            <Compass className="w-16 h-16 text-blue-500 animate-bounce-subtle" />
            <div>
              <h2 className="text-xl font-bold">Calibration & Sensors</h2>
              <p className="text-slate-400 text-sm mt-2">
                This game uses your phone's gyroscope and accelerometer to swing the cricket bat. Please allow sensor access.
              </p>
            </div>
            <button onClick={requestSensors} className="btn-success w-full py-4 text-lg">
              Allow Sensors & Play
            </button>
          </div>
        ) : sensorState === 'unsupported' ? (
          <div className="text-center p-8 glass-panel flex flex-col items-center gap-4 border-rose-500/30">
            <ShieldAlert className="w-16 h-16 text-rose-500" />
            <h2 className="text-xl font-bold text-rose-400">Sensors Blocked</h2>
            <p className="text-slate-400 text-sm">
              Your device or browser doesn't support orientation sensors, or permissions were denied. Ensure you are on HTTPS.
            </p>
            {errorMsg && <p className="text-xs text-rose-300 font-mono">{errorMsg}</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-8 items-center justify-center">
            {/* Active Control Area */}
            <div className="relative w-48 h-48 rounded-full border border-blue-500/20 bg-gradient-to-b from-blue-500/5 to-transparent flex flex-col items-center justify-center">
              <div className="absolute inset-0 rounded-full border border-dashed border-blue-500/10 animate-pulse-slow"></div>
              <Smartphone className="w-12 h-12 text-blue-400 animate-pulse" />
              <span className="text-xs text-slate-500 mt-2 font-mono uppercase tracking-wider">Streaming Orientation</span>
            </div>

            {/* Sensor Data HUD */}
            <div className="grid grid-cols-3 gap-4 w-full max-w-xs font-mono text-center text-xs text-slate-400">
              <div className="bg-slate-900/50 p-2 rounded-lg border border-slate-800">
                <div className="text-slate-500">Roll (γ)</div>
                <div className="text-sm font-bold text-blue-400">{orientationData.gamma}°</div>
              </div>
              <div className="bg-slate-900/50 p-2 rounded-lg border border-slate-800">
                <div className="text-slate-500">Pitch (β)</div>
                <div className="text-sm font-bold text-blue-400">{orientationData.beta}°</div>
              </div>
              <div className="bg-slate-900/50 p-2 rounded-lg border border-slate-800">
                <div className="text-slate-500">Yaw (α)</div>
                <div className="text-sm font-bold text-blue-400">{orientationData.alpha}°</div>
              </div>
            </div>

             {/* Big Pitch Ball Button */}
            <button
              onClick={() => {
                if (socketRef.current && socketRef.current.connected) {
                  socketRef.current.emit('trigger-bowl');
                }
              }}
              className="btn-success w-full py-6 text-2xl font-black tracking-widest uppercase flex items-center justify-center gap-3 bg-gradient-to-r from-emerald-500 to-teal-600 shadow-lg shadow-emerald-500/25 active:scale-95 transition-transform"
            >
              <Play className="w-6 h-6 fill-current" /> Pitch Ball
            </button>

            {/* Actions Panel */}
            <div className="flex gap-3 w-full">
              <button
                onClick={handleCalibrate}
                style={{ flex: 2 }}
                className="btn-primary py-5 text-xl font-bold tracking-wide uppercase flex items-center justify-center gap-3 bg-gradient-to-r from-blue-600 to-indigo-600 shadow-lg shadow-blue-500/25"
              >
                <RefreshCw className="w-5 h-5" /> Calibrate Bat
              </button>

              <button
                onClick={handleReconnect}
                style={{ flex: 1 }}
                className="btn-secondary py-5 text-xs font-bold tracking-wide uppercase flex flex-col items-center justify-center gap-1 border border-slate-800 rounded-xl bg-slate-900/50 hover:bg-slate-900 transition text-slate-300 hover:text-white"
              >
                <RefreshCw className="w-4 h-4" /> Reconnect
              </button>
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
