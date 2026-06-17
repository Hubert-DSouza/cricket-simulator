import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import GameScreen from './components/GameScreen';
import ControllerScreen from './components/ControllerScreen';
import LandingPage from './components/LandingPage';
import MainMenu from './components/MainMenu';
import { trackScreen, identifyUser, trackEvent } from './utils/analytics';
import { log, setSocketForLogging, updateDebugState, debugLog } from './utils/logger';
import DebugOverlay from './components/DebugOverlay';
import { supabase } from './lib/supabaseClient';

function App() {
  const [isMobile, setIsMobile] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [localIp, setLocalIp] = useState('');
  const [view, setView] = useState('landing'); // 'landing', 'menu', or 'game'
  const [socket, setSocket] = useState(null);
  const [controllerConnected, setControllerConnected] = useState(false);
  const [gameModeConfig, setGameModeConfig] = useState(null);
  const [playerName, setPlayerName] = useState('GUEST');
  const [playerRole, setPlayerRole] = useState('host'); // 'host' or 'guest'
  
  // Feedback System States
  const [showFeedbackModal, setShowFeedbackModal] = useState(null); // null, 'feature', or 'bug'
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState('idle'); // 'idle', 'submitting', 'submitted', 'error'
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackScreen, setFeedbackScreen] = useState('');

  const openFeedbackModal = (type, sourceScreen) => {
    setShowFeedbackModal(type);
    setFeedbackScreen(sourceScreen);
    setFeedbackMessage('');
    setFeedbackStatus('idle');
    setFeedbackError('');
  };

  const handleFeedbackSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!feedbackMessage.trim()) return;

    if (!supabase) {
      setFeedbackError('Feedback database is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
      setFeedbackStatus('error');
      return;
    }

    setFeedbackStatus('submitting');
    setFeedbackError('');

    let sessionId = localStorage.getItem('cricket_simulator_session_id');
    if (!sessionId) {
      sessionId = 'sess_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      localStorage.setItem('cricket_simulator_session_id', sessionId);
    }

    try {
      const { error } = await supabase
        .from('feedback')
        .insert([
          {
            type: showFeedbackModal,
            message: feedbackMessage.trim(),
            session_id: sessionId,
            score: null,
            screen: feedbackScreen || 'unknown',
            device: navigator.userAgent || null
          }
        ]);

      if (error) throw error;
      setFeedbackStatus('submitted');
    } catch (err) {
      console.error('Error submitting feedback:', err);
      setFeedbackError('Failed to submit feedback. Please try again.');
      setFeedbackStatus('error');
    }
  };

  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    debugLog('roomCode state:', roomCode);
  }, [roomCode]);

  useEffect(() => {
    trackScreen(isMobile ? 'controller' : view);
  }, [view, isMobile]);

  useEffect(() => {
    if (playerName && playerName !== 'GUEST') {
      identifyUser(playerName, { name: playerName });
    }
  }, [playerName]);

  useEffect(() => {
    // Detect mobile device
    const checkDevice = () => {
      const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
      const uaMobile = mobileRegex.test(navigator.userAgent);
      const widthMobile = window.innerWidth < 768;
      const isMob = uaMobile || widthMobile;
      setIsMobile(isMob);
      log('page_loaded', { isMobile: isMob });
    };

    // Run once on mount to determine device type and fire analytics
    const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
    const uaMobile = mobileRegex.test(navigator.userAgent);
    const widthMobile = window.innerWidth < 768;
    const isMob = uaMobile || widthMobile;

    if (!isMob) {
      // Fire once-only PostHog event for desktop sessions
      trackEvent('desktop_session_start', {
        screen_width: window.screen.width,
        screen_height: window.screen.height,
        viewport_width: window.innerWidth,
        viewport_height: window.innerHeight,
        user_agent: navigator.userAgent,
        url: window.location.href,
      });
    }

    checkDevice();
    window.addEventListener('resize', checkDevice);

    // Parse room code from URL query string if present (for mobile auto-join)
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      setRoomCode(roomParam);
    }
    const roleParam = params.get('role');
    if (roleParam === 'guest' || roleParam === 'host') {
      setPlayerRole(roleParam);
    }

    return () => window.removeEventListener('resize', checkDevice);
  }, []);

  // Initialize socket at the root level if not mobile
  useEffect(() => {
    if (isMobile) return;

    const backendUrl = import.meta.env.VITE_BACKEND_URL || window.location.origin;
    const newSocket = io(backendUrl, {
      secure: true,
      rejectUnauthorized: false
    });
    setSocket(newSocket);
    setSocketForLogging(newSocket);

    newSocket.on('connect', () => {
      // By default, create a room (host). If we join as guest, we will call join-room-desktop later.
      newSocket.emit('create-room');
      log('socket_connected', { role: 'desktop' });
    });

    newSocket.on('room-created', ({ roomCode, localIp }) => {
      debugLog('ROOM CREATED', roomCode, localIp);
      setRoomCode(roomCode);
      setLocalIp(localIp);
      trackEvent('room_created', { roomCode });
      log('room_joined', { roomCode, role: 'host' });
    });

    newSocket.on('joined-desktop-successfully', ({ matchLength }) => {
      setPlayerRole('guest');
      setGameModeConfig({ mode: 'duel', role: 'guest', overs: matchLength.toString() });
      setView('game');
      log('room_joined', { roomCode, role: 'guest' });
    });

    newSocket.on('controller-connected', ({ role }) => {
      setControllerConnected(true);
      trackEvent('controller_connected', { role });
      if (viewRef.current === 'landing') {
        setView('menu'); // Auto-transition to main menu view ONLY on initial pairing!
      }
    });

    newSocket.on('controller-disconnected', () => {
      setControllerConnected(false);
    });

    return () => {
      newSocket.disconnect();
      setSocketForLogging(null);
    };
  }, [isMobile]);

  // Compute pairing URL dynamically based on roomCode and localIp
  const pairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}&role=${playerRole}`
      : `${window.location.origin}/cricket.html?room=${roomCode}&role=${playerRole}`
  ) : '';


  const urlParams = new URLSearchParams(window.location.search);
  const hasRoomParam = urlParams.has('room') || urlParams.has('roomID');

  return (
    <div className="w-full h-full flex flex-col justify-center items-center">
      {isMobile && hasRoomParam ? (
        <ControllerScreen initialRoomCode={roomCode} />
      ) : view === 'landing' || isMobile ? (
        <LandingPage 
          onPlayNow={() => setView('menu')} 
          roomCode={roomCode}
          localIp={localIp}
          pairingUrl={pairingUrl}
          controllerConnected={controllerConnected}
          isMobileDirect={isMobile && !hasRoomParam}
          onOpenFeedback={openFeedbackModal}
        />
      ) : view === 'menu' ? (
        <MainMenu 
          socket={socket}
          playerRole={playerRole}
          setPlayerRole={setPlayerRole}
          setRoomCode={setRoomCode}
          onStartGame={(config) => {
            setGameModeConfig(config);
            setView('game');
          }}
          onBackToConnect={() => setView('landing')}
          controllerConnected={controllerConnected}
          playerName={playerName}
          setPlayerName={setPlayerName}
          pairingUrl={pairingUrl}
          roomCode={roomCode}
          onOpenFeedback={openFeedbackModal}
        />
      ) : (
        <GameScreen 
          socket={socket} 
          initialRoomCode={roomCode}
          initialLocalIp={localIp}
          initialPairingUrl={pairingUrl}
          initialControllerConnected={controllerConnected}
          gameModeConfig={gameModeConfig}
          onBackToMenu={() => {
            if (socket) {
              socket.emit('exit-to-menu');
            }
            setView('menu');
          }}
          playerName={playerName}
          onOpenFeedback={openFeedbackModal}
        />
      )}

      {/* FEEDBACK MODAL */}
      {showFeedbackModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div 
            style={{ 
              borderRadius: '24px', 
              backgroundColor: 'var(--cream)', 
              color: 'var(--ink)', 
              fontFamily: "'Space Grotesk', sans-serif",
              border: '4px solid #000000',
              padding: '24px',
              maxWidth: '450px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              boxShadow: '8px 8px 0px var(--ink)',
              boxSizing: 'border-box'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '3px solid #000000', paddingBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '900', textTransform: 'uppercase', fontFamily: "'Space Grotesk', sans-serif" }}>
                {showFeedbackModal === 'feature' ? 'Suggest a Feature' : 'Report a Bug'}
              </h3>
              <button 
                onClick={() => setShowFeedbackModal(null)}
                style={{ 
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  border: '3px solid #000000',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 0 var(--ink)', 
                  backgroundColor: '#ffffff',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontWeight: '900'
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            {feedbackStatus === 'submitted' ? (
              <div style={{ textAlign: 'center', padding: '24px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '50%',
                  backgroundColor: '#d1fae5',
                  border: '3px solid #000000',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.8rem',
                  fontWeight: '900',
                  boxShadow: '4px 4px 0px var(--ink)'
                }}>
                  ✓
                </div>
                <h4 style={{ margin: '8px 0 0 0', fontSize: '1.15rem', fontWeight: '900', textTransform: 'uppercase' }}>Feedback Received!</h4>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 'bold', color: '#475569' }}>Thanks for helping improve Swing Sports!</p>
                <button 
                  onClick={() => setShowFeedbackModal(null)}
                  className="neo-btn neo-btn-green"
                  style={{
                    marginTop: '16px',
                    padding: '8px 24px',
                    fontSize: '0.875rem',
                    cursor: 'pointer'
                  }}
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleFeedbackSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px', margin: 0 }}>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 'bold', color: '#475569' }}>
                  {showFeedbackModal === 'feature' 
                    ? 'What would make you play again?' 
                    : 'What went wrong?'}
                </p>

                <textarea
                  value={feedbackMessage}
                  onChange={(e) => setFeedbackMessage(e.target.value)}
                  placeholder={showFeedbackModal === 'feature'
                    ? 'Tell us your ideas, feature requests, or suggestions...'
                    : 'Describe the bug, what happened, and how to reproduce it...'}
                  style={{ 
                    width: '100%',
                    height: '128px',
                    padding: '12px',
                    border: '3px solid #000000',
                    borderRadius: '12px',
                    boxShadow: 'inset 2px 2px 0px rgba(0,0,0,0.1)',
                    backgroundColor: '#ffffff',
                    color: 'var(--ink)',
                    fontFamily: 'inherit',
                    fontSize: '0.875rem',
                    fontWeight: 'bold',
                    resize: 'none',
                    boxSizing: 'border-box'
                  }}
                  required
                  disabled={feedbackStatus === 'submitting'}
                />

                {feedbackStatus === 'error' && (
                  <div style={{
                    fontSize: '0.75rem',
                    fontWeight: 'bold',
                    color: '#ef4444',
                    border: '2px solid #ef4444',
                    padding: '8px',
                    backgroundColor: '#fef2f2',
                    borderRadius: '8px'
                  }}>
                    {feedbackError}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowFeedbackModal(null)}
                    className="neo-btn neo-btn-white"
                    disabled={feedbackStatus === 'submitting'}
                    style={{
                      padding: '8px 16px',
                      fontSize: '0.875rem',
                      cursor: 'pointer'
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="neo-btn neo-btn-purple"
                    disabled={feedbackStatus === 'submitting' || !feedbackMessage.trim()}
                    style={{
                      padding: '8px 24px',
                      fontSize: '0.875rem',
                      cursor: 'pointer'
                    }}
                  >
                    {feedbackStatus === 'submitting' ? 'Submitting...' : 'Submit'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <DebugOverlay />
    </div>
  );
}

export default App;
