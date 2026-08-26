import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { io } from 'socket.io-client';
import GameScreen from './components/GameScreen';
import ControllerScreen from './components/ControllerScreen';
import LandingPage from './components/LandingPage';
import MainMenu from './components/MainMenu';
import { trackScreen, identifyUser, trackEvent } from './utils/analytics';
import { log, setSocketForLogging, updateDebugState, debugLog } from './utils/logger';
import { supabase } from './lib/supabaseClient';
import { BACKEND_URL, isCrazyGames, isSimulatedCrazyGames, getCrazyGamesFallbackUrl } from './config';
import { Analytics } from '@vercel/analytics/react';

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
      return (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
    }
    return 'GUEST';
  });
  const [playerRole, setPlayerRole] = useState('host'); // 'host' or 'guest'
  const [localSlot, setLocalSlot] = useState(1); // 1 or 2
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [menuInitialMode, setMenuInitialMode] = useState('practice');
  const [gameSessionId, setGameSessionId] = useState(0);
  const [hasInviteParam, setHasInviteParam] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.has('room') || params.has('roomID');
    }
    return false;
  });
  const [isSdkInitialized, setIsSdkInitialized] = useState(false);
  const [sdkInviteUrl, setSdkInviteUrl] = useState('');
  
  // Feedback System States
  const [showFeedbackModal, setShowFeedbackModal] = useState(null); // null, 'feature', or 'bug'
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');

  // First-time visit auto-direct to tutorial on CrazyGames
  useEffect(() => {
    if (typeof window !== 'undefined' && isCrazyGames()) {
      const hasPlayedBefore = localStorage.getItem('cricket_has_played_before');
      const hasCompletedTutorial = localStorage.getItem('cricket_tutorial_completed');
      if (!hasPlayedBefore && !hasCompletedTutorial) {
        localStorage.setItem('cricket_has_played_before', 'true');
        setGameModeConfig({ mode: 'tutorial' });
        setView('game');
      }
    }
  }, []);
  useEffect(() => {
    if (view === 'landing' && typeof window !== 'undefined' && window.history && window.history.replaceState) {
      try {
        const url = new URL(window.location.href);
        let updated = false;
        const keysToRemove = ['room', 'roomID', 'czy_invite', 'czy_invited_by', 'utm_source'];
        keysToRemove.forEach(key => {
          if (url.searchParams.has(key)) {
            url.searchParams.delete(key);
            updated = true;
          }
        });
        if (updated) {
          window.history.replaceState({}, document.title, url.pathname + url.search);
          console.log("[URL CLEANUP] Removed invite parameters from URL bar");
        }
      } catch (e) {
        console.warn("[URL CLEANUP] Failed to clear query params:", e);
      }
    }
  }, [view]);
  const [feedbackStatus, setFeedbackStatus] = useState('idle'); // 'idle', 'submitting', 'submitted', 'error'
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackScreen, setFeedbackScreen] = useState('');

  const openFeedbackModal = (type, sourceScreen) => {
    setShowFeedbackModal(type);
    setFeedbackScreen(sourceScreen);
    setFeedbackMessage('');
    setFeedbackEmail('');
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
            email: feedbackEmail.trim() || null,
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

  // First-time player redirect: bring new players directly to interactive tutorial mode, bypass main menu
  useEffect(() => {
    const isReturning = localStorage.getItem('cricket_returning_player');
    if (!isReturning && !hasInviteParam) {
      localStorage.setItem('cricket_returning_player', 'true');
      setGameModeConfig({ mode: 'tutorial', controlMode: 'mouse', isFirstTimePlayer: false });
      setGameSessionId(id => id + 1);
      setView('game');
    }
  }, [hasInviteParam]);

  useEffect(() => {
    // Detect mobile device
    const checkDevice = () => {
      const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
      const uaMobile = mobileRegex.test(navigator.userAgent);
      const widthMobile = window.innerWidth < 768;
      const isMob = (uaMobile || widthMobile) && window.innerWidth < 980;
      setIsMobile(isMob);
      log('page_loaded', { isMobile: isMob });
    };

    // Run once on mount to determine device type and fire analytics
    const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
    const uaMobile = mobileRegex.test(navigator.userAgent);
    const widthMobile = window.innerWidth < 768;
    const isMob = (uaMobile || widthMobile) && window.innerWidth < 980;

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

    // Logger helper that only prints in developer preview, QA tool, local host, or simulated environments
    const cgLog = (...args) => {
      const isCgPreview = typeof window !== 'undefined' && (
        window.location.search.includes('sdk_debug') || 
        window.location.search.includes('qaTool') ||
        isSimulatedCrazyGames() ||
        window.location.hostname === 'localhost' ||
        window.location.hostname.includes('192.168.')
      );
      if (isCgPreview) {
        console.log("[CG]", ...args);
      }
    };

    // Setup Mock for local simulation if ?sim_crazygames=true or ?crazy_games_sim=true is present
    if (isSimulatedCrazyGames() && typeof window !== 'undefined') {
      cgLog("Simulating CrazyGames environment (Mock SDK)");
      const mockSdk = {
        init: () => {
          cgLog("init success");
          return Promise.resolve();
        },
        user: {
          getUser: () => {
            cgLog("getUser called in mock SDK");
            return Promise.resolve({ username: "CrazyGamer99", profilePictureUrl: "" });
          }
        },
        game: {
          isInstantMultiplayer: typeof window !== 'undefined' && window.location.search.includes('isInstantMultiplayer'),
          inviteLink: (params, callback) => {
            const link = `${window.location.origin}/cricket.html?room=${params.room}`;
            cgLog("inviteLink generated:", link);
            if (callback) callback(null, link);
            return Promise.resolve(link);
          },
          getInviteParam: (paramName) => {
            const p = new URLSearchParams(window.location.search);
            return p.get(paramName);
          },
          updateRoom: (options) => {
            cgLog(`updateRoom roomId=${options.roomId} joinable=${options.isJoinable}`, options.inviteParams);
          },
          leftRoom: () => {
            cgLog("leftRoom");
          },
          gameplayStart: () => {
            cgLog("gameplayStart");
          },
          gameplayStop: () => {
            cgLog("gameplayStop");
          },
          loadingStart: () => {
            cgLog("loadingStart");
          },
          loadingStop: () => {
            cgLog("loadingStop");
          },
          addJoinRoomListener: (callback) => {
            cgLog("addJoinRoomListener registered");
            window.simulateJoinRoom = (roomId) => {
              cgLog("joinRoomListener fired");
              callback({ room: roomId });
            };
          }
        }
      };

      try {
        if (!window.CrazyGames) window.CrazyGames = {};
        try {
          Object.defineProperty(window.CrazyGames, 'SDK', {
            get: () => mockSdk,
            set: () => {},
            configurable: true
          });
        } catch (e) {
          window.CrazyGames.SDK = mockSdk;
        }
      } catch (err) {
        console.warn("[CG] Could not define mock SDK:", err);
      }
    }

    const triggerInstantMultiplayer = () => {
      cgLog("isInstantMultiplayer detected. Auto-creating Duel room...");
      setLocalSlot(1);
      setPlayerRole('host');
      setGameModeConfig({ mode: 'duel', role: 'host', overs: '3' });
      setGameSessionId(id => id + 1);
      setView('game');
    };

    // Diagnostic logging for CrazyGames SDK detection
    console.log("[CrazyGames Diagnostics]", {
      href: typeof window !== 'undefined' ? window.location.href : 'undefined',
      referrer: typeof document !== 'undefined' ? document.referrer : 'undefined',
      hasCrazyGamesGlobal: typeof window !== 'undefined' ? (!!window.CrazyGames) : false,
      hasCgSdk: typeof window !== 'undefined' ? (window.CrazyGames && !!window.CrazyGames.SDK) : false,
      isCrazyGamesResult: isCrazyGames(),
      environment: (typeof window !== 'undefined' && window.CrazyGames && window.CrazyGames.SDK) ? window.CrazyGames.SDK.environment : 'unknown'
    });

    // Initialize CrazyGames SDK v3 (using safe polling to wait until the async SDK script finishes loading)
    let checkInterval = null;
    const initCgSdk = () => {
      if (window.CrazyGames && window.CrazyGames.SDK) {
        try {
          window.CrazyGames.SDK.init()
            .then(() => {
              if (window.CrazyGames.SDK.environment === 'disabled') {
                cgLog("SDK environment is disabled on this domain. Aborting init.");
                cgLog("Total load time to fallback state: " + (performance.now() / 1000).toFixed(2) + "s");
                return;
              }
              cgLog("init success");
              cgLog("Total load time to SDK Ready: " + (performance.now() / 1000).toFixed(2) + "s");
              window.isCrazyGamesSdkInitialized = true;
              setIsSdkInitialized(true);
              
              if (window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.loadingStart === 'function') {
                window.CrazyGames.SDK.game.loadingStart();
              }
              
              setTimeout(() => {
                if (window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.loadingStop === 'function') {
                  window.CrazyGames.SDK.game.loadingStop();
                  cgLog("loadingStop sent to CrazyGames");
                }
              }, 1500);
    
              // Fetch user details via CrazyGames SDK user.getUser() & register auth listener
              if (window.CrazyGames.SDK.user && typeof window.CrazyGames.SDK.user.getUser === 'function') {
                const handleCgUser = (user) => {
                  if (user && user.username) {
                    cgLog("CrazyGames user loaded:", user.username);
                    const cleanName = user.username.toUpperCase();
                    setPlayerName(cleanName);
                    localStorage.setItem('cricket_leaderboard_player_name', cleanName);
                  }
                };

                window.CrazyGames.SDK.user.getUser()
                  .then(handleCgUser)
                  .catch(err => {
                    cgLog("getUser error / not logged in:", err);
                  });

                if (typeof window.CrazyGames.SDK.user.addAuthListener === 'function') {
                  try {
                    window.CrazyGames.SDK.user.addAuthListener(handleCgUser);
                  } catch (e) {
                    cgLog("addAuthListener warning:", e);
                  }
                }
              }
    
              if (window.CrazyGames.SDK.game) {
                try {
                  const sdkRoom = window.CrazyGames.SDK.game.getInviteParam('room');
                  const isInstant = window.CrazyGames.SDK.game.isInstantMultiplayer;
                  
                  if (sdkRoom) {
                    cgLog("Invite room detected in SDK params:", sdkRoom);
                    setRoomCode(sdkRoom);
                    setHasInviteParam(true);
                    // Force guest role and route straight to duel game view
                    setPlayerRole('guest');
                    setLocalSlot(2);
                    setGameModeConfig({ mode: 'duel', role: 'guest', overs: '3' });
                    setGameSessionId(id => id + 1);
                    setView('game');
                  } else if (isInstant) {
                    cgLog("isInstantMultiplayer is true. Initiating auto-host...");
                    triggerInstantMultiplayer();
                  } else {
                    // First load auto-start check for new players on CrazyGames (skip auto-start when in dev simulation mode)
                    const hasPlayed = localStorage.getItem('cricket_has_played_before');
                    if (!hasPlayed && !isSimulatedCrazyGames()) {
                      cgLog("New CrazyGames player detected on first load. Bypassing menu directly to gameplay...");
                      localStorage.setItem('cricket_has_played_before', 'true');
                      setGameModeConfig({ mode: 'survival', controlMode: 'mouse' });
                      setGameSessionId(id => id + 1);
                      setView('game');
                    }
                  }
    
                  // Register live join room listener
                  if (window.CrazyGames.SDK.game.addJoinRoomListener) {
                    window.CrazyGames.SDK.game.addJoinRoomListener((params) => {
                      cgLog("joinRoomListener fired with params:", params);
                      if (params && params.room) {
                        setLocalSlot(2);
                        setPlayerRole('guest');
                        setRoomCode(params.room);
                        
                        // Trigger Socket.io join if socket is connected
                        if (socket && socket.connected) {
                          const name = (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
                          cgLog("Emitting join-room-desktop from joinRoomListener for room:", params.room);
                          socket.emit('join-room-desktop', { roomCode: params.room, playerName: name });
                        }
                      }
                    });
                    cgLog("addJoinRoomListener registered");
                  }
                } catch (e) {
                  console.error("[CrazyGames SDK] Error during SDK param check / listener registration:", e);
                }
              }
            })
            .catch(err => {
              console.warn("[CrazyGames SDK] Initialization failed or was blocked by client:", err);
              cgLog("Total load time to SDK Error: " + (performance.now() / 1000).toFixed(2) + "s");
              if (window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.loadingStop === 'function') {
                window.CrazyGames.SDK.game.loadingStop();
              }
            });
        } catch (sdkError) {
          console.warn("[CrazyGames SDK] Synchronous init exception caught:", sdkError);
        }
        return true;
      }
      return false;
    };

    if (typeof window !== 'undefined') {
      if (!initCgSdk()) {
        cgLog("Waiting for CrazyGames SDK script to resolve...");
        let attempts = 0;
        checkInterval = setInterval(() => {
          attempts++;
          if (initCgSdk() || attempts > 50) {
            clearInterval(checkInterval);
          }
        }, 100);
      }
    }

    return () => window.removeEventListener('resize', checkDevice);
  }, []);

  const roomCodeRef = useRef(roomCode);
  useEffect(() => {
    roomCodeRef.current = roomCode;
  }, [roomCode]);

  const playerRoleRef = useRef(playerRole);
  useEffect(() => {
    playerRoleRef.current = playerRole;
  }, [playerRole]);

  // Initialize socket at the root level if not mobile
  useEffect(() => {
    if (isMobile) return;

    const newSocket = io(BACKEND_URL, {
      transports: ['websocket'],
      secure: true,
      rejectUnauthorized: false,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.5
    });
    setSocket(newSocket);
    setSocketForLogging(newSocket);

    newSocket.on('connect', () => {
      if (roomCodeRef.current) {
        console.log(`[DESKTOP_SOCKET] Reconnecting: Rejoining room ${roomCodeRef.current} as ${playerRoleRef.current}`);
        console.log(
          "[ROOM TRACE]",
          {
            action: "rejoin-room-desktop",
            roomCode: roomCodeRef.current,
            localSlot: playerRoleRef.current === 'host' ? 1 : 2,
            isHost: playerRoleRef.current === 'host'
          }
        );
        newSocket.emit('rejoin-room-desktop', { roomCode: roomCodeRef.current, role: playerRoleRef.current });
      } else {
        console.log('[DESKTOP_SOCKET] Connected: Creating new room');
        console.log(
          "[ROOM TRACE]",
          {
            action: "emit-create-room",
            roomCode: null,
            localSlot: null,
            isHost: null
          }
        );
        newSocket.emit('create-room', { playerName });
      }
      log('socket_connected', { role: 'desktop' });
    });

    newSocket.on('room-created', ({ roomCode, localIp }) => {
      debugLog('ROOM CREATED', roomCode, localIp);
      setRoomCode(roomCode);
      setLocalIp(localIp);
      setLocalSlot(1);
      console.log(
        "[ROOM TRACE]",
        {
          action: "room-created",
          roomCode,
          localSlot: 1,
          isHost: true
        }
      );
      trackEvent('duel_room_created', { room_code: roomCode, player_name: playerName });
      log('room_joined', { roomCode, role: 'host' });
    });

    newSocket.on('joined-desktop-successfully', ({ roomCode: resolvedRoomCode, matchLength, slot, role }) => {
      const assignedRole = role || 'guest';
      const assignedSlot = slot || 2;
      setPlayerRole(assignedRole);
      setLocalSlot(assignedSlot);
      if (resolvedRoomCode) {
        setRoomCode(resolvedRoomCode);
        roomCodeRef.current = resolvedRoomCode;
      }
      console.log(
        "[ROOM TRACE]",
        {
          action: "joined-desktop-successfully",
          roomCode: roomCodeRef.current,
          localSlot: assignedSlot,
          isHost: assignedRole === 'host'
        }
      );
      const matchOvers = matchLength ? Math.floor(matchLength / 6) : 1;
      if (viewRef.current === 'landing' && assignedRole === 'guest') {
        setGameModeConfig({ mode: 'duel', role: assignedRole, overs: matchOvers.toString() });
        setView('game');
      }
      trackEvent('duel_opponent_joined', {
        room_code: resolvedRoomCode || roomCodeRef.current,
        role: assignedRole,
        slot: assignedSlot,
        overs: matchOvers,
      });
      log('room_joined', { roomCode, role: assignedRole });
    });

    newSocket.on('controller-connected', ({ role }) => {
      setControllerConnected(true);
      trackEvent('controller_connected', { role });
    });

    newSocket.on('controller-disconnected', () => {
      setControllerConnected(false);
    });

    newSocket.on('error-msg', (msg) => {
      alert(`Server Error: ${msg}`);
    });

    return () => {
      newSocket.disconnect();
      setSocketForLogging(null);
    };
  }, [isMobile]);

  // Fetch pairing URL asynchronously from CrazyGames SDK if initialized
  useEffect(() => {
    const activeMode = gameModeConfig?.mode;
    if (activeMode === 'survival' || activeMode === 'practice') {
      setSdkInviteUrl('');
      return;
    }
    if (!roomCode || !isSdkInitialized) {
      setSdkInviteUrl('');
      return;
    }
    if (typeof window !== 'undefined' && isCrazyGames() && window.CrazyGames && window.CrazyGames.SDK) {
      try {
        if (window.CrazyGames.SDK.game) {
          window.CrazyGames.SDK.game.inviteLink({ room: roomCode }, (error, link) => {
            if (!error && link) {
              console.log("[CrazyGames SDK] Generated invite link:", link);
              setSdkInviteUrl(link);
            } else {
              console.warn("[CrazyGames SDK] inviteLink failed via callback:", error);
            }
          });
        }
      } catch (e) {
        console.warn("[CrazyGames SDK] Failed to access SDK game module:", e);
      }
    }
  }, [roomCode, isSdkInitialized]);

  // Compute pairing URL dynamically based on roomCode and localIp
  const pairingUrl = useMemo(() => {
    if (!roomCode) return '';
    if (sdkInviteUrl) {
      return sdkInviteUrl;
    }
    if (isCrazyGames()) {
      return getCrazyGamesFallbackUrl(roomCode);
    }
    if (localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      return `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}`;
    }
    return `${window.location.origin}/cricket.html?room=${roomCode}`;
  }, [roomCode, localIp, sdkInviteUrl]);



  const handleRegenerateRoom = useCallback(() => {
    if (socket && socket.connected) {
      const name = (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
      setControllerConnected(false);
      socket.emit('create-room', { playerName: name });
    }
  }, [socket]);

  const handleBackToMenu = useCallback(() => {
    if (socket) {
      socket.emit('exit-to-menu');
    }
    if (typeof window !== 'undefined' && window.isCrazyGamesSdkInitialized && window.CrazyGames && window.CrazyGames.SDK) {
      try {
        if (window.CrazyGames.SDK.game && window.CrazyGames.SDK.game.leftRoom) {
          window.CrazyGames.SDK.game.leftRoom();
          const isCgPreview = (
            window.location.search.includes('sdk_debug') || 
            window.location.search.includes('qaTool') ||
            window.location.search.includes('sim_crazygames') ||
            window.location.hostname === 'localhost' ||
            window.location.hostname.includes('192.168.')
          );
          if (isCgPreview) console.log("[CG] leftRoom");
        }
      } catch (e) {}
    }
    setHasInviteParam(false);
    setGameModeConfig(null);
    setView('landing');
  }, [socket]);

  const isMobileDirect = isMobile && !hasInviteParam;

  return (
    <div className={`w-full h-full flex flex-col ${isMobile ? '' : 'justify-center items-center'}`}>
      {isMobile && hasInviteParam ? (
        <ControllerScreen initialRoomCode={roomCode} />
      ) : view === 'landing' || isMobile ? (
        <LandingPage 
          onRegenerateRoom={handleRegenerateRoom}
          onPlayNow={(config) => {
            if (config) {
              const savedName = (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
              setPlayerName(savedName);
              if (config.mode === 'duel') {
                if (config.action === 'create') {
                  setLocalSlot(1);
                  setPlayerRole('host');
                  setGameModeConfig({ mode: 'duel', role: 'host', overs: '3' });
                  setGameSessionId(id => id + 1);
                  setView('game');
                } else if (config.action === 'join') {
                  setLocalSlot(2);
                  setPlayerRole('guest');
                  setRoomCode(config.roomCode);
                  if (socket && socket.connected) {
                    console.log("[ROOM TRACE] emit-join-room-desktop from landing page", config.roomCode);
                    socket.emit('join-room-desktop', { roomCode: config.roomCode, playerName });
                  }
                }
              } else {
                setGameModeConfig(config);
                setGameSessionId(id => id + 1);
                setView('game');
              }
            } else {
              setView('landing');
            }
          }} 
          roomCode={roomCode}
          localIp={localIp}
          pairingUrl={pairingUrl}
          controllerConnected={controllerConnected}
          isMobileDirect={isMobile && !hasInviteParam}
          onOpenFeedback={openFeedbackModal}
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          playerName={playerName}
          setPlayerName={setPlayerName}
        />
      ) : view === 'menu' ? (
        <MainMenu 
          socket={socket}
          playerRole={playerRole}
          setPlayerRole={setPlayerRole}
          setRoomCode={setRoomCode}
          initialMode={menuInitialMode}
          onStartGame={(config) => {
            setGameModeConfig(config);
            setGameSessionId(id => id + 1);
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
        <div style={{
          position: 'fixed', inset: 0,
          visibility: (view === 'game' && gameModeConfig) ? 'visible' : 'hidden',
          pointerEvents: (view === 'game' && gameModeConfig) ? 'auto' : 'none',
          zIndex: (view === 'game' && gameModeConfig) ? 1 : -1
        }}>
          {gameModeConfig && (
            <GameScreen 
              socket={socket} 
              initialRoomCode={roomCode}
              initialLocalIp={localIp}
              initialPairingUrl={pairingUrl}
              initialControllerConnected={controllerConnected}
              gameModeConfig={gameModeConfig}
              gameSessionId={gameSessionId}
              onBackToMenu={handleBackToMenu}
              playerName={playerName}
              onOpenFeedback={openFeedbackModal}
              isDarkMode={isDarkMode}
              setIsDarkMode={setIsDarkMode}
              localSlot={localSlot}
            />
          )}
        </div>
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

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                    <label style={{ fontSize: '1.05rem', fontWeight: '955', color: modalTheme.textMuted, textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                      EMAIL
                    </label>
                    <input
                      type="email"
                      value={feedbackEmail}
                      onChange={(e) => setFeedbackEmail(e.target.value)}
                      placeholder="(Optional) - Incase we need to reach out"
                      style={{ 
                        width: '100%',
                        padding: '14px',
                        border: 'none',
                        borderRadius: '0px',
                        backgroundColor: modalTheme.subBg,
                        color: modalTheme.color,
                        fontFamily: 'inherit',
                        fontSize: '0.95rem',
                        fontWeight: '900',
                        boxSizing: 'border-box',
                        outline: 'none',
                        boxShadow: 'none'
                      }}
                      disabled={feedbackStatus === 'submitting'}
                    />
                  </div>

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

      <Analytics />
    </div>
  );
}

export default App;
