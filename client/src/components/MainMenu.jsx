import React, { useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { supabase } from '../lib/supabaseClient';

function MainMenu({ onStartGame, onBackToConnect, controllerConnected, playerName, setPlayerName, pairingUrl, roomCode, socket, playerRole, setPlayerRole, setRoomCode }) {
  const [selectedMode, setSelectedMode] = useState('practice'); // 'practice', 'survival'
  const [showQr, setShowQr] = useState(false);
  const [hoveredHome, setHoveredHome] = useState(false);
  
  // Leaderboard States
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState([]);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);
  const [leaderboardLoadError, setLeaderboardLoadError] = useState('');

  const fetchLeaderboard = async () => {
    if (!supabase) {
      setLeaderboardLoadError('Leaderboard database is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
      return;
    }
    setIsLoadingLeaderboard(true);
    setLeaderboardLoadError('');
    try {
      const { data, error } = await supabase
        .from('leaderboard')
        .select('*')
        .order('balls_faced', { ascending: false }) // Since it is survival mode, we order by balls survived!
        .order('runs', { ascending: false })
        .limit(10);
        
      if (error) throw error;
      setLeaderboardData(data || []);
    } catch (err) {
      console.error('Error fetching leaderboard:', err);
      setLeaderboardLoadError('Failed to load leaderboard scores.');
    } finally {
      setIsLoadingLeaderboard(false);
    }
  };

  // Submode options
  const [practiceType, setPracticeType] = useState('unlimited'); // 'unlimited', 'controls', 'config'

  const handleLaunch = () => {
    if (selectedMode === 'chase' || selectedMode === 'duel') return; // disabled
    
    let config = {
      mode: selectedMode,
      overs: 'unlimited',
      target: 0,
      submode: selectedMode === 'practice' ? practiceType : 'standard'
    };
    onStartGame(config);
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
      } else if (mode === 'survival') {
        return {
          backgroundColor: '#fffbeb',
          borderColor: 'var(--ink)',
          boxShadow: '0 8px 0 var(--sun)',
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
      if (mode === 'survival') return 'var(--sun)';
    }
    return 'var(--ink)';
  };

  const getActiveModeColor = () => {
    if (selectedMode === 'practice') return 'var(--sky)';
    if (selectedMode === 'survival') return 'var(--sun)';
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
          {controllerConnected ? 'Pairing Connected' : 'Pairing Offline'}
        </span>
      </nav>

      {/* MAIN CONTENT WRAPPER */}
      <main className="menu-content-wrapper" style={{ marginTop: '100px', alignItems: 'stretch', flex: 'none' }}>
        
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
                <span>BEST SURVIVAL</span>
                <span className="profile-stat-value" style={{ color: 'var(--sun)', fontFamily: "'Space Grotesk', sans-serif", fontWeight: '900' }}>{localStorage.getItem('cricket_best_survival_balls') || '0'} BALLS</span>
              </div>
            </div>
          </div>

          {/* PAIRING CONTROLLER WIDGET */}
          <button
            onClick={() => setShowQr(true)}
            style={{
              width: '100%',
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '16px',
              border: '3px solid var(--ink)',
              fontFamily: "'Baloo 2', sans-serif",
              fontWeight: '800',
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              backgroundColor: 'var(--sun)',
              color: 'var(--ink)',
              padding: '10px 20px',
              boxShadow: '0 5px 0 var(--ink)',
              transition: 'transform 0.1s, box-shadow 0.1s',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 7px 0 var(--ink)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = '0 5px 0 var(--ink)';
            }}
          >
            Pair Phone Controller
          </button>

        </div>

        {/* RIGHT COLUMN: Mode Selector */}
        <div className="menu-main-area">
          <div style={{ border: '3px solid var(--ink)', boxShadow: '0 8px 0 var(--ink)', borderRadius: '16px', backgroundColor: '#ffffff', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>

            {/* Header row: SELECT MODE left, buttons right */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div className="menu-slanted-title-block" style={{ border: '3px solid var(--ink)', boxShadow: '0 6px 0 var(--ink)', backgroundColor: 'var(--ink)', borderRadius: '12px', margin: 0 }}>
                <h1 style={{ color: '#ffffff' }}>SELECT MODE</h1>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                <button
                  onClick={() => {
                    setShowLeaderboard(true);
                    fetchLeaderboard();
                  }}
                  style={{
                    borderRadius: '999px',
                    border: '2.5px solid var(--ink)',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    backgroundColor: 'var(--purple)',
                    color: '#ffffff',
                    padding: '8px 20px',
                    boxShadow: '0 4px 0 var(--ink)',
                    transition: 'transform 0.1s, box-shadow 0.1s',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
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
                  Global Leaderboard
                </button>
                <button
                  onClick={() => {}}
                  style={{
                    borderRadius: '999px',
                    border: '2.5px solid var(--ink)',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    backgroundColor: '#ffffff',
                    color: 'var(--ink)',
                    padding: '8px 20px',
                    boxShadow: '0 4px 0 var(--ink)',
                    transition: 'transform 0.1s, box-shadow 0.1s',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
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
                  Tutorial
                </button>
              </div>
            </div>

            {/* Row of the 4 side-by-side modes */}
            <div className="menu-modes-grid">
              
              {/* MODE 1: PRACTICE NETS */}
              <div 
                onClick={() => setSelectedMode('practice')}
                className="menu-mode-card"
                style={getCardStyle('practice')}
                role="button"
                tabIndex={0}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: getThemeColor('practice') }}>PRACTICE NETS</span>
                </div>
                <p className="menu-mode-desc">
                  Infinite balls. No stakes. Just get a feel for the timing and practice your shots.
                </p>
                <span className="menu-mode-indicator" style={{ color: getThemeColor('practice') }}>
                  {selectedMode === 'practice' ? 'ACTIVE' : 'PRACTICE'}
                </span>
              </div>

              {/* MODE 2: SURVIVAL */}
              <div 
                onClick={() => setSelectedMode('survival')}
                className="menu-mode-card"
                style={getCardStyle('survival')}
                role="button"
                tabIndex={0}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: getThemeColor('survival') }}>SURVIVAL</span>
                </div>
                <p className="menu-mode-desc">
                  You only get one wicket. See how many balls you can survive before getting bowled out.
                </p>
                <span className="menu-mode-indicator" style={{ color: getThemeColor('survival') }}>
                  {selectedMode === 'survival' ? 'ACTIVE' : '1-WICKET TEST'}
                </span>
              </div>

              {/* MODE 3: CHALLENGES */}
              <div 
                className="menu-mode-card"
                style={{
                  borderColor: '#cbd5e1',
                  boxShadow: '0 8px 0 #cbd5e1',
                  borderWidth: '3px',
                  borderRadius: '16px',
                  backgroundColor: '#f8fafc',
                  opacity: 0.65,
                  cursor: 'not-allowed'
                }}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: '#64748b' }}>CHALLENGES</span>
                </div>
                <p className="menu-mode-desc" style={{ color: '#64748b' }}>
                  Complete unique levels with predetermined wickets, runs, or survival targets.
                </p>
                <span className="menu-mode-indicator" style={{ color: '#94a3b8', fontWeight: '900' }}>
                  COMING SOON
                </span>
              </div>

              {/* MODE 4: BATTING DUEL */}
              <div 
                className="menu-mode-card"
                style={{
                  borderColor: '#cbd5e1',
                  boxShadow: '0 8px 0 #cbd5e1',
                  borderWidth: '3px',
                  borderRadius: '16px',
                  backgroundColor: '#f8fafc',
                  opacity: 0.65,
                  cursor: 'not-allowed'
                }}
              >
                <div className="menu-mode-title-row">
                  <span className="menu-mode-title" style={{ color: '#64748b' }}>BATTING DUEL</span>
                </div>
                <p className="menu-mode-desc" style={{ color: '#64748b' }}>
                  Real-time split screen multiplayer. Both players face the exact same balls. Highest score wins!
                </p>
                <span className="menu-mode-indicator" style={{ color: '#94a3b8', fontWeight: '900' }}>
                  COMING SOON
                </span>
              </div>

            </div>

            {/* START GAME — full width */}
            <button
              onClick={handleLaunch}
              className="menu-btn-start"
              style={{
                width: '100%',
                marginTop: '0.75rem',
                backgroundColor: getActiveModeColor(),
                color: 'var(--ink)',
                boxShadow: '0 5px 0 var(--ink)',
                border: '3px solid var(--ink)',
                borderRadius: '999px',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '800',
                fontSize: '1.1rem',
                padding: '14px 24px',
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
            >
              START GAME
            </button>

          </div>
        </div>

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
              boxSizing: 'border-box',
              color: 'var(--ink)'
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
              X
            </button>

            <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: "'Baloo 2', sans-serif" }}>
              Pair Controller
            </h2>

            <div className="swing-qr-glow-frame flex items-center justify-center p-3" style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', backgroundColor: '#ffffff' }}>
              <QRCodeCanvas
                value={pairingUrl || 'https://swing.gg'}
                size={160}
                bgColor="#ffffff"
                fgColor="#000000"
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
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* GLOBAL LEADERBOARD POPUP MODAL */}
      {showLeaderboard && (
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
          onClick={() => setShowLeaderboard(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '4px solid var(--ink)',
              borderRadius: '24px',
              padding: '2.5rem 2rem 2rem 2rem',
              boxShadow: '0 12px 0 var(--ink)',
              position: 'relative',
              maxWidth: '420px',
              width: '90%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.25rem',
              boxSizing: 'border-box',
              color: 'var(--ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button X */}
            <button
              onClick={() => setShowLeaderboard(false)}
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
              X
            </button>

            <h2 style={{ fontSize: '1.6rem', color: 'var(--ink)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: "'Baloo 2', sans-serif" }}>
              Global Rankings
            </h2>

            <div style={{ width: '100%', minHeight: '200px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {isLoadingLeaderboard ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', color: 'var(--ink)' }}>
                  Loading rankings...
                </div>
              ) : leaderboardLoadError ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', color: 'var(--coral)', fontSize: '0.85rem', fontWeight: 'bold', textAlign: 'center' }}>
                  <span>{leaderboardLoadError}</span>
                  <button onClick={fetchLeaderboard} style={{ padding: '6px 12px', border: '2.5px solid var(--ink)', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer', backgroundColor: 'var(--cream)', color: 'var(--ink)' }}>
                    Retry
                  </button>
                </div>
              ) : leaderboardData.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.85rem', color: '#64748b', fontWeight: 'bold' }}>
                  No scores submitted yet. Be the first!
                </div>
              ) : (
                <div style={{ border: '2.5px solid var(--ink)', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 4px 0 var(--ink)' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', fontFamily: "'Space Grotesk', sans-serif" }}>
                    <thead>
                      <tr style={{ backgroundColor: 'var(--ink)', color: '#ffffff', textAlign: 'left', fontWeight: '900', borderBottom: '2.5px solid var(--ink)' }}>
                        <th style={{ padding: '8px 12px', width: '40px' }}>#</th>
                        <th style={{ padding: '8px 12px' }}>PLAYER</th>
                        <th style={{ padding: '8px 12px', textAlign: 'right' }}>RUNS</th>
                        <th style={{ padding: '8px 12px', textAlign: 'right' }}>BALLS</th>
                        <th style={{ padding: '8px 12px', textAlign: 'right' }}>R/R</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaderboardData.map((row, index) => (
                        <tr key={row.id} style={{ borderBottom: index < leaderboardData.length - 1 ? '1.5px solid rgba(45,36,64,0.1)' : 'none', backgroundColor: index === 0 ? '#fffbeb' : '#ffffff', fontWeight: 'bold', color: 'var(--ink)' }}>
                          <td style={{ padding: '8px 12px', color: 'var(--ink)' }}>
                            {index + 1}
                          </td>
                          <td style={{ padding: '8px 12px', textTransform: 'uppercase', color: 'var(--ink)' }}>
                            {row.player_name}
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--coral)' }}>
                            {row.runs}
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'right', color: '#64748b' }}>
                            {row.balls_faced}
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '900', color: 'var(--purple)' }}>
                            {row.balls_faced > 0 ? ((row.runs / row.balls_faced) * 6).toFixed(2) : '0.00'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <button
              onClick={() => setShowLeaderboard(false)}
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
                transition: 'transform 0.1s, box-shadow 0.1s',
                marginTop: '0.5rem'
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
