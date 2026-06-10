import React, { useState } from 'react';
import { Play, Shield, Trophy, Users } from 'lucide-react';

function MainMenu({ onStartGame, onBackToConnect, controllerConnected, playerName, setPlayerName }) {
  const [selectedMode, setSelectedMode] = useState('practice'); // 'practice', 'chase', 'survival'
  
  // Submode options
  const [practiceType, setPracticeType] = useState('unlimited'); // 'unlimited', 'controls', 'config'
  const [chaseOvers, setChaseOvers] = useState('1'); // '1', '3', '5'
  const [chaseTarget, setChaseTarget] = useState(20); // target score

  const handleLaunch = () => {
    if (selectedMode === 'challenge') return; // disabled
    
    let config = {
      mode: selectedMode,
      overs: selectedMode === 'chase' ? chaseOvers : 'unlimited',
      target: selectedMode === 'chase' ? chaseTarget : 0,
      submode: selectedMode === 'practice' ? practiceType : 'standard'
    };
    onStartGame(config);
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
        <span className="text-slate-300" style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.4 }}>|</span>
        <span className="text-xs font-black uppercase flex items-center gap-1" style={{ color: controllerConnected ? 'var(--green)' : 'var(--coral)' }}>
          {controllerConnected ? '● Pairing Connected' : '○ Pairing Offline'}
        </span>
        <span className="text-slate-300" style={{ margin: '0 8px', color: 'var(--ink)', opacity: 0.4 }}>|</span>
        <button onClick={onBackToConnect} className="nav-link nl-cricket" style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 'inherit', padding: '8px 14px' }}>
          Pairing Lobby
        </button>
      </nav>

      {/* MAIN CONTENT WRAPPER */}
      <main className="menu-content-wrapper" style={{ marginTop: '100px', alignItems: 'stretch' }}>
        
        {/* LEFT COLUMN: Profile Sidebar */}
        <div className="menu-sidebar">
          <div className="profile-card">
            <div className="profile-avatar">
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
                maxLength={15}
              />
            </div>

            <hr className="profile-divider" />

            <div className="profile-stats-container">
              <div className="profile-stat-row">
                <span>BEST CHASE</span>
                <span className="profile-stat-value">34 RUNS</span>
              </div>
              <div className="profile-stat-row">
                <span>BEST SURVIVAL</span>
                <span className="profile-stat-value">18 BALLS</span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Mode Selector */}
        <div className="menu-main-area">
          
          {/* Slanted Title Block */}
          <div className="menu-slanted-title-block">
            <h1>SELECT MATCH</h1>
          </div>

          {/* Row of the 4 side-by-side modes */}
          <div className="menu-modes-grid">
            
            {/* MODE 1: PRACTICE NETS */}
            <div 
              onClick={() => setSelectedMode('practice')}
              className={`menu-mode-card ${selectedMode === 'practice' ? 'menu-mode-practice-selected' : ''}`}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title">PRACTICE NETS</span>
                <Trophy className="w-5 h-5 text-[#0284c7]" />
              </div>
              <p className="menu-mode-desc">
                Infinite balls. No stakes. Just get a feel for the timing and practice your shots.
              </p>
              <span className="menu-mode-indicator" style={{ color: '#0284c7' }}>
                {selectedMode === 'practice' ? '● ACTIVE' : 'PRACTICE'}
              </span>
            </div>

            {/* MODE 2: RUN CHASE */}
            <div 
              onClick={() => setSelectedMode('chase')}
              className={`menu-mode-card ${selectedMode === 'chase' ? 'menu-mode-chase-selected' : ''}`}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title">RUN CHASE</span>
                <Play className="w-5 h-5 text-[#16a34a]" />
              </div>
              <p className="menu-mode-desc">
                Pick a target score and try to chase it down before you run out of overs.
              </p>
              <span className="menu-mode-indicator" style={{ color: '#16a34a' }}>
                {selectedMode === 'chase' ? '● ACTIVE' : 'CHASE MODE'}
              </span>
            </div>

            {/* MODE 3: SURVIVAL */}
            <div 
              onClick={() => setSelectedMode('survival')}
              className={`menu-mode-card ${selectedMode === 'survival' ? 'menu-mode-survival-selected' : ''}`}
            >
              <div className="menu-mode-title-row">
                <span className="menu-mode-title">SURVIVAL</span>
                <Shield className="w-5 h-5 text-[#ca8a04]" />
              </div>
              <p className="menu-mode-desc">
                You only get one wicket. See how many balls you can survive before getting bowled out.
              </p>
              <span className="menu-mode-indicator" style={{ color: '#ca8a04' }}>
                {selectedMode === 'survival' ? '● ACTIVE' : '1-WICKET TEST'}
              </span>
            </div>

            {/* MODE 4: CHALLENGE FRIEND */}
            <div className="menu-mode-card menu-mode-placeholder">
              <div className="menu-mode-title-row">
                <span className="menu-mode-title">CHALLENGE FRIEND</span>
                <Users className="w-5 h-5 text-slate-500" />
              </div>
              <p className="menu-mode-desc">
                Batting duel or bowler vs batter options. Challenge a friend local/remote to a shadow batting match.
              </p>
              <span className="menu-mode-indicator" style={{ color: '#64748b', fontSize: '9px' }}>
                COMING SOON
              </span>
            </div>

          </div>

          {/* Configuration details for active mode */}
          <div className="menu-config-panel">
            {selectedMode === 'practice' && (
              <div className="menu-config-row">
                <span className="menu-config-heading">PRACTICE CONFIGURATION</span>
                <div className="menu-config-buttons">
                  <button 
                    onClick={() => setPracticeType('unlimited')}
                    className={`menu-btn-choice ${practiceType === 'unlimited' ? 'menu-btn-choice-active' : ''}`}
                  >
                    Unlimited Balls
                  </button>
                  <button 
                    onClick={() => setPracticeType('controls')}
                    className={`menu-btn-choice ${practiceType === 'controls' ? 'menu-btn-choice-active' : ''}`}
                  >
                    Learn Controls
                  </button>
                  <button 
                    onClick={() => setPracticeType('config')}
                    className={`menu-btn-choice ${practiceType === 'config' ? 'menu-btn-choice-active' : ''}`}
                  >
                    Test Config
                  </button>
                </div>
              </div>
            )}

            {selectedMode === 'chase' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="menu-config-row">
                  <span className="menu-config-heading">OVERS LIMIT</span>
                  <div className="menu-config-buttons">
                    {['1', '3', '5'].map((o) => (
                      <button
                        key={o}
                        onClick={() => setChaseOvers(o)}
                        className={`menu-btn-choice ${chaseOvers === o ? 'menu-btn-choice-active' : ''}`}
                      >
                        {o} Over{o !== '1' ? 's' : ''}
                      </button>
                    ))}
                  </div>
                </div>
                
                <div className="menu-config-row">
                  <span className="menu-config-heading">TARGET RUNS TO CHASE</span>
                  <div className="flex items-center gap-2">
                    <input 
                      type="number"
                      min="5"
                      max="100"
                      value={chaseTarget}
                      onChange={(e) => setChaseTarget(Math.max(5, parseInt(e.target.value) || 5))}
                      className="w-20 p-1.5 text-center font-mono font-bold text-sm border-2 border-black rounded bg-white text-slate-900"
                    />
                    <span className="text-xs text-slate-500 font-bold font-mono">runs</span>
                  </div>
                </div>
              </div>
            )}

            {selectedMode === 'survival' && (
              <div className="menu-config-row">
                <span className="menu-config-heading">SURVIVAL CONFIGURATION</span>
                <span className="text-xs font-mono bg-amber-100 border border-amber-400 px-3 py-1 rounded text-amber-800 font-bold">
                  ★ TEST MATCH MODE: UNLIMITED BALLS, 1 WICKET LIMIT
                </span>
              </div>
            )}

            {/* Launch Button */}
            <button
              onClick={handleLaunch}
              className="menu-btn-start"
              style={{
                backgroundColor: selectedMode === 'practice' ? '#0ea5e9' : selectedMode === 'chase' ? '#22c55e' : selectedMode === 'survival' ? '#ca8a04' : '#94a3b8',
                color: '#ffffff',
              }}
            >
              START GAME
            </button>
          </div>

        </div>

      </main>

    </div>
  );
}

export default MainMenu;
