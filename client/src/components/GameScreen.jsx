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

  const [sliderSpeed, setSliderSpeed] = useState(5.5);
  const [sliderHeight, setSliderHeight] = useState(0.65);
  const [sliderLine, setSliderLine] = useState(0.0);

  const slidersRef = useRef({ speed: 5.5, height: 0.65, line: 0.0 });
  useEffect(() => {
    slidersRef.current = { speed: sliderSpeed, height: sliderHeight, line: sliderLine };
  }, [sliderSpeed, sliderHeight, sliderLine]);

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

    socket.on('controller-connected', () => {
      setStatus('playing');
      setControlMode('phone');
      setStatusMsg('Controller connected! Calibrate and swing!');
    });

    socket.on('controller-disconnected', () => {
      // Only show warning if phone was actually our active control mode
      if (controlMode === 'phone') {
        setStatus('controller-disconnected');
        setStatusMsg('Controller disconnected. Waiting to reconnect...');
      }
    });

    // Receive motion updates
    socket.on('bat-motion', (data) => {
      if (gameRef.current) {
        gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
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
      if (gameRef.current) {
        setHitSpeed('');
        gameRef.current.bowl(slidersRef.current.speed, slidersRef.current.height, slidersRef.current.line);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [controlMode]);

  // Initialize Three.js Game Engine once connected
  useEffect(() => {
    if (status === 'playing' && gameContainerRef.current && !gameRef.current) {
      const game = new CricketGame(gameContainerRef.current, (event, value) => {
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') setStatusMsg(value);
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'runs-log') setRunsLog([...value]);
      });
      game.setControlMode(controlMode);
      gameRef.current = game;
    }

    return () => {
      if (gameRef.current) {
        gameRef.current.destroy();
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
  }, [status]);

  const triggerBowl = () => {
    if (gameRef.current) {
      setHitSpeed('');
      gameRef.current.bowl(slidersRef.current.speed, slidersRef.current.height, slidersRef.current.line);
    }
  };

  const resetGame = () => {
    if (gameRef.current) {
      gameRef.current.score = 0;
      gameRef.current.balls = 0;
      gameRef.current.runsLog = [];
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      setStatusMsg('Game reset. Pitch a ball!');
    }
  };

  const pairingUrl = localIp ? `https://${localIp}:3000/?room=${roomCode}` : '';
  const strikeRate = balls > 0 ? ((score / balls) * 100).toFixed(1) : '0.0';

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col bg-slate-950 text-slate-100">
      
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

                {/* Direct Play Options */}
                <div className="flex flex-col gap-2 mt-4 pt-4 border-t border-slate-800 w-full">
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
          <div className="absolute inset-x-0 top-0 p-6 z-10 pointer-events-none flex justify-between items-start">
            
            {/* Scorecard */}
            <div className="glass-panel p-5 min-w-[200px] flex flex-col gap-2 pointer-events-auto border-blue-500/20">
              <div className="text-xs text-slate-400 font-semibold tracking-wider uppercase">Scorecard</div>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-4xl font-extrabold text-white">{score}</span>
                <span className="text-slate-400 text-sm">runs</span>
              </div>
              <div className="grid grid-cols-2 gap-4 mt-2 pt-2 border-t border-slate-800 text-xs text-slate-400 font-mono">
                <div>
                  <div>Balls: <span className="font-bold text-white">{balls}</span></div>
                  <div>S/R: <span className="font-bold text-white">{strikeRate}</span></div>
                </div>
                {hitSpeed && (
                  <div className="text-right">
                    <div className="text-slate-500">Exit Speed</div>
                    <div className="font-bold text-green-400">{hitSpeed}</div>
                  </div>
                )}
              </div>
            </div>

            {/* Central Event Announcement Banner */}
            <div className="absolute left-1/2 -translate-x-1/2 top-8 text-center max-w-md w-full">
              <div className="inline-block glass-panel px-6 py-3 border-slate-800 shadow-2xl">
                <div className="text-xs uppercase tracking-widest text-slate-500 font-mono">Match Status</div>
                <div className="text-xl font-bold text-blue-400 mt-1 glow-text-blue">{statusMsg}</div>
              </div>
            </div>

            {/* Desktop Control Panel */}
            <div className="glass-panel p-5 flex flex-col gap-3 pointer-events-auto border-slate-800">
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

              {/* Ball Control Sliders */}
              <div className="flex flex-col gap-3 pt-3 border-t border-slate-800 text-xs text-slate-400">
                <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">Ball Pitch Settings</span>
                
                {/* Speed Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Speed:</span>
                    <span className="text-white font-bold">{sliderSpeed.toFixed(1)} m/s</span>
                  </div>
                  <input
                    type="range"
                    min="3.0"
                    max="18.0"
                    step="0.5"
                    value={sliderSpeed}
                    onChange={(e) => setSliderSpeed(parseFloat(e.target.value))}
                    className="w-full accent-blue-500 bg-slate-900 rounded-lg appearance-none cursor-pointer h-1.5"
                  />
                </div>

                {/* Height Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Height (at crease):</span>
                    <span className="text-white font-bold">{sliderHeight.toFixed(2)} m</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.2"
                    step="0.05"
                    value={sliderHeight}
                    onChange={(e) => setSliderHeight(parseFloat(e.target.value))}
                    className="w-full accent-blue-500 bg-slate-900 rounded-lg appearance-none cursor-pointer h-1.5"
                  />
                </div>

                {/* Line Slider */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>Line (Left / Right):</span>
                    <span className="text-white font-bold">
                      {sliderLine === 0 ? 'Center' : `${Math.abs(sliderLine).toFixed(2)}m ${sliderLine < 0 ? 'Left' : 'Right'}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-1.2"
                    max="1.2"
                    step="0.05"
                    value={sliderLine}
                    onChange={(e) => setSliderLine(parseFloat(e.target.value))}
                    className="w-full accent-blue-500 bg-slate-900 rounded-lg appearance-none cursor-pointer h-1.5"
                  />
                </div>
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
            </div>

          </div>

          {/* Bottom Runs History Log */}
          <div className="absolute inset-x-0 bottom-6 p-4 z-10 pointer-events-none flex flex-col items-center gap-3">
            <div className="glass-panel px-6 py-3 flex items-center gap-4 pointer-events-auto border-slate-800 max-w-lg w-full justify-between">
              <span className="text-xs text-slate-500 font-mono uppercase">Recent Balls:</span>
              <div className="flex gap-2 overflow-x-auto">
                {runsLog.length === 0 ? (
                  <span className="text-xs text-slate-600 font-mono">No deliveries faced yet</span>
                ) : (
                  runsLog.slice(-8).map((run, idx) => (
                    <span
                      key={idx}
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                        run === 6
                          ? 'bg-purple-600 text-white shadow shadow-purple-500/50'
                          : run === 4
                          ? 'bg-blue-600 text-white shadow shadow-blue-500/50'
                          : run === 'W'
                          ? 'bg-rose-600 text-white shadow shadow-rose-500/50'
                          : run === 0
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-slate-700 text-white'
                      }`}
                    >
                      {run}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

        </div>
      )}
    </div>
  );
}

export default GameScreen;
