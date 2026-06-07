import React, { useState, useEffect } from 'react';
import GameScreen from './components/GameScreen';
import ControllerScreen from './components/ControllerScreen';

function App() {
  const [isMobile, setIsMobile] = useState(false);
  const [roomCode, setRoomCode] = useState('');

  useEffect(() => {
    // Detect mobile device
    const checkDevice = () => {
      const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
      const uaMobile = mobileRegex.test(navigator.userAgent);
      const widthMobile = window.innerWidth < 768;
      setIsMobile(uaMobile || widthMobile);
    };

    checkDevice();
    window.addEventListener('resize', checkDevice);

    // Parse room code from URL query string if present (for mobile auto-join)
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      setRoomCode(roomParam);
    }

    return () => window.removeEventListener('resize', checkDevice);
  }, []);

  return (
    <div className="w-full h-full flex flex-col justify-center items-center">
      {isMobile ? (
        <ControllerScreen initialRoomCode={roomCode} />
      ) : (
        <GameScreen />
      )}
    </div>
  );
}

export default App;
