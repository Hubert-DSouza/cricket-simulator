import React, { useState } from 'react';
import { Play, Shield, Trophy, Users, QrCode } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';



function MainMenu({ onStartGame, onBackToConnect, controllerConnected, playerName, setPlayerName, pairingUrl, roomCode, socket, playerRole, setPlayerRole, setRoomCode }) {
  const [selectedMode, setSelectedMode] = useState('practice'); // 'practice', 'chase', 'survival', 'duel'
  const [showQr, setShowQr] = useState(false);
  const [hoveredHome, setHoveredHome] = useState(false);
  
  // Submode options
  const [practiceType, setPracticeType] = useState('unlimited'); // 'unlimited', 'controls', 'config'
  const [chaseOvers, setChaseOvers] = useState('1'); // '1', '3', '5'
  const [duelBalls, setDuelBalls] = useState('18'); // '6', '18', '30'
  const [joinRoomCode, setJoinRoomCode] = useState('');
  const [joinError, setJoinError] = useState('');

  const handleLaunch = () => {
    if (selectedMode === 'challenge') return; // disabled
    
    let target = 0;
    if (selectedMode === 'chase') {
      const oversNum = parseInt(chaseOvers) || 1;
      if (oversNum === 1) {
        target = Math.floor(Math.random() * 15) + 8;
      } else if (oversNum === 3) {
        target = Math.floor(Math.random() * 33) + 18;
      } else {
        target = Math.floor(Math.random() * 51) + 30;
      }
    }

    if (selectedMode === 'duel') {
      // Setup as Host
      setPlayerRole('host');
      if (socket) {
        socket.emit('duel-init', { matchLength: parseInt(duelBalls) });
      }
      onStartGame({
        mode: 'duel',
        role: 'host',
        overs: (parseInt(duelBalls) / 6).toString(),
        target: 0
      });
      return;
    }

    let config = {
      mode: selectedMode,
      overs: selectedMode === 'chase' ? chaseOvers : 'unlimited',
      target: target,
      submode: selectedMode === 'practice' ? practiceType : 'standard'
    };
    onStartGame(config);
  };

  const handleJoinDuel = () => {
    if (!joinRoomCode || joinRoomCode.length !== 4) {
      setJoinError('Please enter a valid 4-digit code');
      return;
    }
    setJoinError('');
    setPlayerRole('guest');
    setRoomCode(joinRoomCode);
    if (socket) {
      socket.emit('join-room-desktop', joinRoomCode);
    }
  };

  const getCardStyle = (mode) => {
    const isSelected = selectedMode === mode;
    if (isSelected) {
      if (mode === 'practice') {
        return {
          backgroundColor: '#f0f9ff',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--sky)',
          borderWidth: '3px',
          borderRadius: '16px'
        };
      } else if (mode === 'chase') {
        return {
          backgroundColor: '#fff1f2',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--coral)',
          borderWidth: '3px',
          borderRadius: '16px'
        };
      } else if (mode === 'survival') {
        return {
          backgroundColor: '#fffbeb',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--sun)',
          borderWidth: '3px',
          borderRadius: '16px'
        };
      } else if (mode === 'duel') {
        return {
          backgroundColor: '#f5f3ff',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--purple)',
          borderWidth: '3px',
          borderRadius: '16px'
        };
      }
    }
    return {
      borderColor: 'var(--ink)',
      boxShadow: '0 8px 0 var(--ink)',
      borderWidth: '3px',
      borderRadius: '16px',
      backgroundColor: '#ffffff'
    };
  };

  const getThemeColor = (mode) => {
    if (selectedMode === mode) {
      if (mode === 'practice') return 'var(--sky)';
      if (mode === 'chase') return 'var(--coral)';
      if (mode === 'survival') return 'var(--sun)';
      if (mode === 'duel') return 'var(--purple)';
    }
    return 'var(--ink)';
  };

  const getActiveModeColor = () => {
    if (selectedMode === 'practice') return 'var(--sky)';
    if (selectedMode === 'chase') return 'var(--coral)';
    if (selectedMode === 'survival') return 'var(--sun)';
    if (selectedMode === 'duel') return 'var(--purple)';
    return 'var(--ink)';
  };

  return (
    <div className="menu-container">
      
      {/* HEADER / NAVIGATION BAR */}
      <nav className="nav" id="top" aria-label="Main" style={{ position: 'fixed', top: '16px' }}>
        <a className="logo" href="/" aria-label="Swing Sports home">
          <span className="l1">S</span>
          <span className="l2">w</span>
          <span className="l3">i</span>
          <span className="l4">n</span>
          <span className="l5">g</span>
          <span className="l6">&nbsp;</span>
          <span className="l7">S</span>
          <span className="l1">p</span>
          <span className="l2">o</span>
          <span className="l3">r</span>
          <span className="l4">t</span>
          <span className="l5">s</span>
        </a>
        <span style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.2 }}>|</span>
        <button 
          onClick={onBackToConnect} 
          className="nav-link nl-cricket" 
          style={{ 
            background: hoveredHome ? 'var(--coral)' : 'transparent', 
            border: 'none', 
            cursor: 'pointer', 
            fontFamily: 'inherit',
            transition: 'background-color 0.15s, color 0.15s'
          }}
          onMouseEnter={() => setHoveredHome(true)}
          onMouseLeave={() => setHoveredHome(false)}
        >
          Home
        </button>
        <a href="/#faq" className="nav-link nl-cricket">FAQ</a>
        <a href="https://discord.gg" target="_blank" rel="noreferrer" className="nav-link nl-cricket">Discord</a>
        <span style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.2 }}>|</span>
        <span className="text-xs font-black uppercase flex items-center gap-1" style={{ color: controllerConnected ? 'var(--green)' : 'var(--coral)', marginLeft: '4px', marginRight: '8px' }}>
          {controllerConnected ? '● Pairing Connected' : '○ Pairing Offline'}
        </span>
      </nav>

      {/* MAIN CONTENT WRAPPER */}
      <main className="menu-content-wrapper" style={{ marginTop: '100px', alignItems: 'flex-start' }}>
        
        {/* LEFT COLUMN: Profile Sidebar */}
        <div className="menu-sidebar" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div className="profile-card" style={{ border: '3px solid var(--ink)', boxShadow: '0 8px 0 var(--ink)', borderRadius: '16px', backgroundColor: '#ffffff', boxSizing: 'border-box', padding: '2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.5rem' }}>
            <div className="profile-avatar" style={{ border: '3px solid var(--ink)', boxShadow: '0 4px 0 var(--ink)', backgroundColor: 'var(--sky)', margin: 0 }}>
              {playerName ? playerName.charAt(0).toUpperCase() : 'G'}
            </div>
            <div style={{ width: '100%' }}>
              <label className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">EDIT NAME</label>
              <input
                type="text"
                value={playerName}
                placeholder="GUEST"
                onChange={(e) => setPlayerName(e.target.value.toUpperCase())}
                className="profile-name-input"
                style={{ border: '3px solid var(--ink)', borderRadius: '12px', boxShadow: '0 4px 0 var(--ink)', margin: 0 }}
                maxLength={15}
              />
            </div>

            <hr className="profile-divider" style={{ borderColor: 'var(--ink)', opacity: 0.2, width: '100%', margin: 0 }} />

            <div className="profile-stats-container" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="profile-stat-row" style={{ color: 'var(--ink)', margin: 0, fontFamily: "'Space Grotesk', sans-serif", fontWeight: '750' }}>
                <span>BEST CHASE</span>
                <span className="profile-stat-value" style={{ color: 'var(--coral)', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>34 RUNS</span>
              </div>
              <div className="profile-stat-row" style={{ color: 'var(--ink)', margin: 0, fontFamily: "'Space Grotesk', sans-serif", fontWeight: '750' }}>
                <span>BEST SURVIVAL</span>
                <span className="profile-stat-value" style={{ color: 'var(--sun)', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>18 BALLS</span>
              </div>
            </div>
          </div>

          {/* PAIRING CONTROLLER WIDGET */}
          <button
            onClick={() => setShowQr(true)}
            className="menu-btn-choice"
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              borderRadius: '999px',
              border: '2.5px solid var(--ink)',
              fontFamily: "'Baloo 2', sans-serif",
              fontWeight: '800',
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              backgroundColor: 'var(--sun)',
              color: 'var(--ink)',
              padding: '10px 20px',
              boxShadow: '0 4px 0 var(--ink)',
              transition: 'transform 0.1s, box-shadow 0.1s',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-1px)';
              e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
            }}
          >
            <QrCode className="w-4 h-4" />
            Pair Phone Controller
          </button>

        </div>

        {/* RIGHT COLUMN: Mode Selector */}
        <div className="menu-main-area">
          
          {/* Slanted Title Block */}
          <div className="menu-slanted-title-block" style={{ border: '3px solid var(--ink)', boxShadow: '0 6px 0 var(--ink)', backgroundColor: 'var(--ink)', borderRadius: '12px' }}>
            <h1 style={{ color: '#ffffff' }}>SELECT MODE</h1>
          </div>

          {/* Row of the 4 side-by-side modes */}
          <div className="menu-modes-grid">
            
            {/* MODE 1: PRACTICE NETS */}
            <div 
              onClick={() => setSelectedMode('practice')}
              className="menu-mode-card"
              style={getCardStyle('practice')}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title" style={{ color: getThemeColor('practice') }}>PRACTICE NETS</span>
                <Trophy className="w-5 h-5" style={{ color: getThemeColor('practice') }} />
              </div>
              <p className="menu-mode-desc">
                Infinite balls. No stakes. Just get a feel for the timing and practice your shots.
              </p>
              <span className="menu-mode-indicator" style={{ color: getThemeColor('practice') }}>
                {selectedMode === 'practice' ? '● ACTIVE' : 'PRACTICE'}
              </span>
            </div>

            {/* MODE 2: RUN CHASE */}
            <div 
              onClick={() => setSelectedMode('chase')}
              className="menu-mode-card"
              style={getCardStyle('chase')}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title" style={{ color: getThemeColor('chase') }}>RUN CHASE</span>
                <Play className="w-5 h-5" style={{ color: getThemeColor('chase') }} />
              </div>
              <p className="menu-mode-desc">
                Chase down the target runs before you run out of overs.
              </p>
              <span className="menu-mode-indicator" style={{ color: getThemeColor('chase') }}>
                {selectedMode === 'chase' ? '● ACTIVE' : 'CHASE MODE'}
              </span>
            </div>

            {/* MODE 3: SURVIVAL */}
            <div 
              onClick={() => setSelectedMode('survival')}
              className="menu-mode-card"
              style={getCardStyle('survival')}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title" style={{ color: getThemeColor('survival') }}>SURVIVAL</span>
                <Shield className="w-5 h-5" style={{ color: getThemeColor('survival') }} />
              </div>
              <p className="menu-mode-desc">
                You only get one wicket. See how many balls you can survive before getting bowled out.
              </p>
              <span className="menu-mode-indicator" style={{ color: getThemeColor('survival') }}>
                {selectedMode === 'survival' ? '● ACTIVE' : '1-WICKET TEST'}
              </span>
            </div>
            
            {/* MODE 4: BATTING DUEL */}
            <div 
              onClick={() => setSelectedMode('duel')}
              className="menu-mode-card"
              style={getCardStyle('duel')}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title" style={{ color: getThemeColor('duel') }}>BATTING DUEL</span>
                <Users className="w-5 h-5" style={{ color: getThemeColor('duel') }} />
              </div>
              <p className="menu-mode-desc">
                Real-time split screen multiplayer. Both players face the exact same balls. Highest score wins!
              </p>
              <span className="menu-mode-indicator" style={{ color: getThemeColor('duel') }}>
                {selectedMode === 'duel' ? '● ACTIVE' : 'MULTIPLAYER'}
              </span>
            </div>

          </div>

          {/* Configuration details for active mode */}
          <div className="menu-config-panel" style={{ border: '3px solid var(--ink)', boxShadow: '0 8px 0 var(--ink)', borderRadius: '16px', backgroundColor: '#ffffff', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {selectedMode === 'chase' && (
              <div className="menu-config-row">
                <span className="menu-config-heading" style={{ color: 'var(--ink)' }}>OVERS LIMIT</span>
                <div className="menu-config-buttons">
                  {['1', '3', '5'].map((o) => (
                    <button
                      key={o}
                      onClick={() => setChaseOvers(o)}
                      className={`menu-btn-choice ${chaseOvers === o ? 'menu-btn-choice-active' : ''}`}
                      style={{
                        borderRadius: '999px',
                        border: '2px solid var(--ink)',
                        fontFamily: "'Baloo 2', sans-serif",
                        fontWeight: '800',
                        backgroundColor: chaseOvers === o ? 'var(--ink)' : '#ffffff',
                        color: chaseOvers === o ? '#ffffff' : 'var(--ink)',
                        padding: '6px 16px'
                      }}
                    >
                      {o} Over{o !== '1' ? 's' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedMode === 'duel' && (
              <div className="flex flex-col gap-6 w-full">
                {/* Create Duel Row */}
                <div className="flex flex-col gap-2 w-full text-left">
                  <h3 className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">1. CREATE BATTING DUEL</h3>
                  <div className="menu-config-row flex justify-between items-center w-full">
                    <span className="menu-config-heading text-sm font-black uppercase" style={{ color: 'var(--ink)' }}>MATCH LENGTH</span>
                    <div className="menu-config-buttons flex gap-2">
                      {['6', '18', '30'].map((b) => (
                        <button
                          key={b}
                          onClick={() => setDuelBalls(b)}
                          className={`menu-btn-choice ${duelBalls === b ? 'menu-btn-choice-active' : ''}`}
                          style={{
                            borderRadius: '999px',
                            border: '2px solid var(--ink)',
                            fontFamily: "'Baloo 2', sans-serif",
                            fontWeight: '800',
                            backgroundColor: duelBalls === b ? 'var(--ink)' : '#ffffff',
                            color: duelBalls === b ? '#ffffff' : 'var(--ink)',
                            padding: '6px 16px'
                          }}
                        >
                          {b} Balls
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    onClick={handleLaunch}
                    className="menu-btn-start w-full mt-2"
                    style={{
                      backgroundColor: 'var(--purple)',
                      color: '#ffffff',
                      boxShadow: '0 5px 0 var(--ink)',
                      border: '3px solid var(--ink)',
                      borderRadius: '999px',
                      fontFamily: "'Baloo 2', sans-serif",
                      fontWeight: '800',
                      padding: '12px 24px',
                      cursor: 'pointer'
                    }}
                  >
                    CREATE LOBBY & PLAY
                  </button>
                </div>

                <hr style={{ border: 'none', borderTop: '2px dashed rgba(45,36,64,0.15)', margin: '0.5rem 0' }} />

                {/* Join Duel Row */}
                <div className="flex flex-col gap-2 w-full text-left">
                  <h3 className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">2. JOIN FRIEND'S DUEL</h3>
                  <div className="flex gap-3 w-full">
                    <input
                      type="number"
                      pattern="[0-9]*"
                      inputMode="numeric"
                      placeholder="Enter 4-Digit Room Code"
                      value={joinRoomCode}
                      onChange={(e) => setJoinRoomCode(e.target.value.slice(0, 4))}
                      style={{
                        flex: 1,
                        boxSizing: 'border-box',
                        border: '3px solid var(--ink)',
                        borderRadius: '12px',
                        padding: '10px 16px',
                        fontWeight: '900',
                        fontSize: '1rem',
                        textAlign: 'center',
                        color: 'var(--ink)',
                        boxShadow: '0 4px 0 var(--ink)',
                        letterSpacing: '0.1em'
                      }}
                    />
                    <button
                      onClick={handleJoinDuel}
                      className="menu-btn-choice"
                      style={{
                        borderRadius: '999px',
                        border: '3px solid var(--ink)',
                        fontFamily: "'Baloo 2', sans-serif",
                        fontWeight: '800',
                        backgroundColor: 'var(--sun)',
                        color: 'var(--ink)',
                        padding: '10px 24px',
                        boxShadow: '0 4px 0 var(--ink)',
                        cursor: 'pointer'
                      }}
                    >
                      JOIN DUEL
                    </button>
                  </div>
                  {joinError && (
                    <span className="text-xs font-bold text-rose-500 mt-1 block">✕ {joinError}</span>
                  )}
                </div>
              </div>
            )}

            {selectedMode !== 'duel' && (
              /* Launch Button for other modes */
              <button
                onClick={handleLaunch}
                className="menu-btn-start"
                style={{
                  backgroundColor: getActiveModeColor(),
                  color: 'var(--ink)',
                  boxShadow: '0 5px 0 var(--ink)',
                  border: '3px solid var(--ink)',
                  borderRadius: '999px',
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '800',
                  padding: '12px 24px',
                  cursor: 'pointer',
                  transition: 'transform 0.1s ease, box-shadow 0.1s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 7px 0 var(--ink)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
                }}
                onMouseDown={(e) => {
                  e.currentTarget.style.transform = 'translateY(2px)';
                  e.currentTarget.style.boxShadow = '0 1px 0 var(--ink)';
                }}
                onMouseUp={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 7px 0 var(--ink)';
                }}
              >
                START GAME
              </button>
            )}
          </div>    </div>

        </main>

      {/* PAIRING CONTROLLER POPUP MODAL */}
      {showQr && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(45, 36, 64, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}
          onClick={() => setShowQr(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '4px solid var(--ink)',
              borderRadius: '24px',
              padding: '2.5rem 2rem 2rem 2rem',
              boxShadow: '0 12px 0 var(--ink)',
              position: 'relative',
              maxWidth: '360px',
              width: '90%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.5rem',
              boxSizing: 'border-box'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button X */}
            <button
              onClick={() => setShowQr(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                border: 'none',
                background: 'none',
                fontSize: '1.5rem',
                fontWeight: '900',
                cursor: 'pointer',
                color: 'var(--ink)',
                fontFamily: "'Space Grotesk', sans-serif"
              }}
            >
              ✕
            </button>

            <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Pair Controller
            </h2>

            <div className="swing-qr-glow-frame flex items-center justify-center p-3" style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', backgroundColor: '#000000' }}>
              <QRCodeCanvas
                value={pairingUrl || 'https://swing.gg'}
                size={160}
                bgColor="#000000"
                fgColor="#ffffff"
              />
            </div>

            {roomCode && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem', width: '100%' }}>
                <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wider">Pairing Code</span>
                <div 
                  style={{ 
                    fontFamily: "'Space Grotesk', sans-serif", 
                    fontSize: '1.75rem', 
                    fontWeight: '900', 
                    letterSpacing: '0.15em', 
                    color: 'var(--coral)',
                    backgroundColor: 'var(--cream)',
                    border: '2.5px solid var(--ink)',
                    borderRadius: '12px',
                    padding: '6px 16px',
                    boxShadow: '0 4px 0 var(--ink)',
                    textAlign: 'center',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  {roomCode}
                </div>
              </div>
            )}

            <span className="text-xs font-bold leading-relaxed text-center" style={{ color: '#475569' }}>
              Scan this QR code with your phone browser to pair it as a motion controller bat handle.
            </span>

            <button
              onClick={() => setShowQr(false)}
              style={{
                backgroundColor: 'var(--sun)',
                color: 'var(--ink)',
                border: '2.5px solid var(--ink)',
                borderRadius: '999px',
                padding: '8px 20px',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '800',
                fontSize: '0.85rem',
                textTransform: 'uppercase',
                boxShadow: '0 4px 0 var(--ink)',
                cursor: 'pointer',
                width: '120px',
                transition: 'transform 0.1s, box-shadow 0.1s'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default MainMenu;
