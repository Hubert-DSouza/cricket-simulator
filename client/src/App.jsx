import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import GameScreen from './components/GameScreen';
import ControllerScreen from './components/ControllerScreen';
import LandingPage from './components/LandingPage';
import MainMenu from './components/MainMenu';
import { trackScreen, identifyUser, trackEvent } from './utils/analytics';
import { log, setSocketForLogging, updateDebugState } from './utils/logger';
import DebugOverlay from './components/DebugOverlay';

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

  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    console.log('roomCode state:', roomCode);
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
      console.log('ROOM CREATED', roomCode, localIp);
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


  return (
    <div className="w-full h-full flex flex-col justify-center items-center">
      {isMobile ? (
        <ControllerScreen initialRoomCode={roomCode} />
      ) : view === 'landing' ? (
        <LandingPage 
          onPlayNow={() => setView('menu')} 
          roomCode={roomCode}
          localIp={localIp}
          pairingUrl={pairingUrl}
          controllerConnected={controllerConnected}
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
        />
      ) : (
        <GameScreen 
          socket={socket} 
          initialRoomCode={roomCode}
          initialLocalIp={localIp}
          initialPairingUrl={pairingUrl}
          initialControllerConnected={controllerConnected}
          gameModeConfig={gameModeConfig}
          onBackToMenu={() => setView('menu')}
          playerName={playerName}
        />
      )}
      <DebugOverlay />
    </div>
  );
}

export default App;
