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
  const [playerName, setPlayerName] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST';
    }
    return 'GUEST';
  });
  const [playerRole, setPlayerRole] = useState('host'); // 'host' or 'guest'
  const [isDarkMode, setIsDarkMode] = useState(true);
  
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
          onPlayNow={(config) => {
            if (config) {
              const savedName = localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST';
              setPlayerName(savedName);
              setGameModeConfig(config);
              setView('game');
            } else {
              setView('landing');
            }
          }} 
          roomCode={roomCode}
          localIp={localIp}
          pairingUrl={pairingUrl}
          controllerConnected={controllerConnected}
          isMobileDirect={isMobile && !hasRoomParam}
          onOpenFeedback={openFeedbackModal}
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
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
            setView('landing');
          }}
          playerName={playerName}
          onOpenFeedback={openFeedbackModal}
          isDarkMode={isDarkMode}
        />
      )}

      {/* FEEDBACK MODAL */}
      {showFeedbackModal && (() => {
        const modalTheme = {
          overlayBg: isDarkMode ? 'rgba(2, 6, 23, 0.8)' : 'rgba(247, 245, 240, 0.8)',
          modalBg: isDarkMode ? '#0f172a' : '#F7F5F0',
          color: isDarkMode ? '#ffffff' : '#0f172a',
          subBg: isDarkMode ? '#1e293b' : '#EAE6DC',
          textMuted: isDarkMode ? '#94a3b8' : '#64748b',
          shadow: isDarkMode 
            ? '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)' 
            : '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 8px 10px -6px rgba(15, 23, 42, 0.12)',
        };
        return (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            backgroundColor: modalTheme.overlayBg,
            backdropFilter: 'blur(12px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '16px',
            boxSizing: 'border-box'
          }}>
            <div 
              style={{ 
                borderRadius: '0px', 
                backgroundColor: modalTheme.modalBg, 
                color: modalTheme.color, 
                fontFamily: "'Space Grotesk', sans-serif",
                border: 'none',
                padding: '32px',
                maxWidth: '480px',
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
                boxShadow: modalTheme.shadow,
                boxSizing: 'border-box',
                position: 'relative'
              }}
            >
              {/* Header section */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.8rem', fontWeight: '955', textTransform: 'uppercase' }}>
                  {showFeedbackModal === 'feature' ? 'Suggest a Feature' : 'Report a Bug'}
                </h3>
                <button 
                  onClick={() => setShowFeedbackModal(null)}
                  style={{ 
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: modalTheme.color,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px',
                    transition: 'transform 0.15s',
                    outline: 'none',
                    boxShadow: 'none'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = '#ff4d5a'; e.currentTarget.style.transform = 'scale(1.15)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = modalTheme.color; e.currentTarget.style.transform = 'scale(1)'; }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>

              {/* Separator Line */}
              <div style={{ width: '100%', height: '1px', backgroundColor: modalTheme.textMuted, opacity: 0.15 }} />

              {feedbackStatus === 'submitted' ? (
                <div style={{ textAlign: 'center', padding: '20px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
                  <div style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '0px',
                    backgroundColor: '#4ecb71',
                    color: isDarkMode ? '#ffffff' : '#000000',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2rem',
                    fontWeight: '955',
                    boxShadow: 'none'
                  }}>
                    ✓
                  </div>
                  <h4 style={{ margin: '8px 0 0 0', fontSize: '1.4rem', fontWeight: '955', textTransform: 'uppercase' }}>Feedback Received!</h4>
                  <p style={{ margin: 0, fontSize: '1rem', fontWeight: '900', color: modalTheme.textMuted }}>Thanks for helping improve Swing Sports!</p>
                  <button 
                    onClick={() => setShowFeedbackModal(null)}
                    style={{
                      backgroundColor: '#4ecb71',
                      color: isDarkMode ? '#ffffff' : '#000000',
                      border: 'none',
                      borderRadius: '0px',
                      padding: '10px 24px',
                      fontSize: '1rem',
                      fontFamily: "'Space Grotesk', sans-serif",
                      fontWeight: '955',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                      boxShadow: 'none',
                      transition: 'transform 0.1s'
                    }}
                  >
                    Close
                  </button>
                </div>
              ) : (
                <form onSubmit={handleFeedbackSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px', margin: 0 }}>
                  <p style={{ margin: 0, fontSize: '1.05rem', fontWeight: '955', color: modalTheme.textMuted, textTransform: 'uppercase', letterSpacing: '0.02em' }}>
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
                      height: '140px',
                      padding: '14px',
                      border: 'none',
                      borderRadius: '0px',
                      backgroundColor: modalTheme.subBg,
                      color: modalTheme.color,
                      fontFamily: 'inherit',
                      fontSize: '1.05rem',
                      fontWeight: '900',
                      resize: 'none',
                      boxSizing: 'border-box',
                      outline: 'none',
                      boxShadow: 'none'
                    }}
                    required
                    disabled={feedbackStatus === 'submitting'}
                  />

                  {feedbackStatus === 'error' && (
                    <div style={{
                      fontSize: '0.9rem',
                      fontWeight: '955',
                      color: '#ff4d5a',
                      border: 'none',
                      padding: '10px 14px',
                      backgroundColor: isDarkMode ? 'rgba(255, 77, 90, 0.15)' : 'rgba(255, 77, 90, 0.08)',
                      borderRadius: '0px'
                    }}>
                      {feedbackError}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={() => setShowFeedbackModal(null)}
                      disabled={feedbackStatus === 'submitting'}
                      style={{
                        backgroundColor: '#ff4d5a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '0px',
                        padding: '10px 24px',
                        fontSize: '1rem',
                        fontFamily: "'Space Grotesk', sans-serif",
                        fontWeight: '955',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        boxShadow: 'none',
                        transition: 'transform 0.1s'
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={feedbackStatus === 'submitting' || !feedbackMessage.trim()}
                      style={{
                        backgroundColor: '#4ecb71',
                        color: isDarkMode ? '#ffffff' : '#000000',
                        border: 'none',
                        borderRadius: '0px',
                        padding: '10px 24px',
                        fontSize: '1rem',
                        fontFamily: "'Space Grotesk', sans-serif",
                        fontWeight: '955',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        boxShadow: 'none',
                        transition: 'transform 0.1s',
                        opacity: (!feedbackMessage.trim() || feedbackStatus === 'submitting') ? 0.6 : 1
                      }}
                    >
                      {feedbackStatus === 'submitting' ? 'Submitting...' : 'Submit'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      <DebugOverlay />
    </div>
  );
}

export default App;
