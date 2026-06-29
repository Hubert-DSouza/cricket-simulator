import re

filepath = r'c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\src\components\GameScreen.jsx'

with open(filepath, 'r', encoding='utf-8') as f:
    content = f.read()

new_block = """          {/* DUEL RESULTS SCREEN OVERLAY */}
          {mode === 'duel' && duelState === 'finished' && (() => {
            const isHost = role === 'host';
            const myScore = isHost ? duelScores.host : duelScores.guest;
            const myWickets = isHost ? duelWickets.host : duelWickets.guest;
            const myBalls = isHost ? duelBallsProgress.host : duelBallsProgress.guest;
            
            const oppScore = isHost ? duelScores.guest : duelScores.host;
            const oppWickets = isHost ? duelWickets.guest : duelWickets.host;
            const oppBalls = isHost ? duelBallsProgress.guest : duelBallsProgress.host;

            const myRunsLog = gameLeftRef.current ? gameLeftRef.current.runsLog : [];
            const oppRunsLog = gameRightRef.current ? gameRightRef.current.runsLog : [];

            let winnerBanner = 'DRAW';
            if (forfeitWinner) {
              if (forfeitWinner === role) {
                winnerBanner = 'YOU WIN';
              } else {
                winnerBanner = 'YOU LOST';
              }
            } else if (duelWinner) {
              if (duelWinner === 'draw') {
                winnerBanner = 'DRAW';
              } else {
                const winnerRole = (duelWinner === 'slot1') ? 'host' : 'guest';
                winnerBanner = (winnerRole === role) ? 'YOU WIN' : 'YOU LOST';
              }
            } else {
              if (myScore > oppScore) {
                winnerBanner = 'YOU WIN';
              } else if (oppScore > myScore) {
                winnerBanner = 'YOU LOST';
              } else {
                if (myWickets < oppWickets) {
                  winnerBanner = 'YOU WIN';
                } else if (oppWickets < myWickets) {
                  winnerBanner = 'YOU LOST';
                } else {
                  winnerBanner = 'DRAW';
                }
              }
            }

            // Merged run progression coordinates
            let myCumulative = 0;
            const myPoints = [0];
            myRunsLog.forEach(r => {
              if (typeof r === 'number') myCumulative += r;
              myPoints.push(myCumulative);
            });

            let oppCumulative = 0;
            const oppPoints = [0];
            oppRunsLog.forEach(r => {
              if (typeof r === 'number') oppCumulative += r;
              oppPoints.push(oppCumulative);
            });

            const width = 340;
            const height = 180;
            const paddingLeft = 40;
            const paddingRight = 15;
            const paddingTop = 10;
            const paddingBottom = 35;

            const chartWidth = width - paddingLeft - paddingRight;
            const chartHeight = height - paddingTop - paddingBottom;

            const xMax = Math.max(1, myPoints.length - 1, oppPoints.length - 1);
            const maxYVal = Math.max(myPoints[myPoints.length - 1] || 0, oppPoints[oppPoints.length - 1] || 0);
            const yMax = Math.max(30, Math.ceil(maxYVal / 10) * 10);
            
            const yTicks = [];
            for (let val = 0; val <= yMax; val += 10) {
              yTicks.push(val);
            }

            const xTicks = [];
            const tickStep = Math.max(1, Math.round(xMax / 5));
            for (let val = 0; val <= xMax; val += tickStep) {
              xTicks.push(val);
            }
            if (!xTicks.includes(xMax)) {
              xTicks.push(xMax);
            }

            const myCoords = myPoints.map((val, idx) => {
              const x = paddingLeft + (idx / xMax) * chartWidth;
              const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
              return { x, y };
            });
            let myPathD = '';
            if (myCoords.length > 0) {
              myPathD = `M ${myCoords[0].x} ${myCoords[0].y} ` + myCoords.slice(1).map(c => `L ${c.x} ${c.y}`).join(' ');
            }

            const oppCoords = oppPoints.map((val, idx) => {
              const x = paddingLeft + (idx / xMax) * chartWidth;
              const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
              return { x, y };
            });
            let oppPathD = '';
            if (oppCoords.length > 0) {
              oppPathD = `M ${oppCoords[0].x} ${oppCoords[0].y} ` + oppCoords.slice(1).map(c => `L ${c.x} ${c.y}`).join(' ');
            }

            return (
              <div className="absolute inset-0 flex items-center justify-center z-[10050] pointer-events-auto p-4" style={{
                backgroundColor: 'rgba(15, 23, 42, 0.45)', // transparent overlay on match
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
              }}>
                <div style={{
                  display: 'flex',
                  flexDirection: 'row',
                  backgroundColor: '#f7f5f0',
                  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cpath d='M0 0 L60 30 L0 60 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L120 0 L120 60 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M0 60 L60 90 L0 120 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M60 90 L120 60 L120 120 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L60 90 L120 60 Z' fill='%23dad5c9' opacity='0.2'/%3E%3Cpath d='M0 60 L60 30 L60 90 Z' fill='%23fbf9f4' opacity='0.3'/%3E%3C/svg%3E")`,
                  border: '14px solid #f7f5f0',
                  borderBottom: '20px solid #f7f5f0',
                  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.45)',
                  maxHeight: '92vh',
                  boxSizing: 'border-box',
                  position: 'relative',
                  flexShrink: 0,
                  borderRadius: '8px',
                  overflow: 'hidden',
                  width: '980px',
                  maxWidth: '100%',
                }}>

                  {/* 1. LEFT COLUMN: PLAYER'S STATS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '38px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center',
                    width: '290px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '24px',
                    boxSizing: 'border-box',
                  }}>
                    <h2 style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '2rem',
                      color: '#3b82f6',
                      margin: '0',
                      textAlign: 'center',
                      textTransform: 'uppercase',
                      letterSpacing: '0.02em',
                      lineHeight: 1.1,
                      width: '100%',
                      boxSizing: 'border-box',
                      wordBreak: 'break-word',
                    }}>
                      {isHost ? (roomState.slot1.playerName || 'HOST') : (roomState.slot2.playerName || 'CHALLENGER')}
                      <span style={{ fontSize: '0.75rem', color: '#64748b', marginLeft: '6px', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900 }}>(YOU)</span>
                    </h2>

                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '3.8rem',
                      color: 'var(--ink)',
                      textAlign: 'center',
                      lineHeight: 1
                    }}>
                      {myScore}/{myWickets}
                      <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>({myBalls})</span>
                    </div>

                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      width: '100%',
                      gap: '12px',
                      marginTop: '16px',
                      borderTop: '2px solid rgba(0,0,0,0.1)',
                      paddingTop: '16px'
                    }}>
                      {[
                        { label: "4's", value: myRunsLog.filter(x => x === 4).length },
                        { label: "6's", value: myRunsLog.filter(x => x === 6).length },
                        { label: 'RUN RATE', value: myBalls > 0 ? ((myScore / myBalls) * 6).toFixed(2) : '0.00' },
                        { label: 'STRIKE RATE', value: myBalls > 0 ? ((myScore / myBalls) * 100).toFixed(1) : '0.0' }
                      ].map(row => (
                        <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.95rem', fontWeight: 950 }}>
                          <span style={{ color: 'var(--ink)', opacity: 0.7 }}>{row.label}</span>
                          <span style={{ color: 'var(--ink)' }}>{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 2. CENTER COLUMN: OUTCOME & MERGED CHART & ACTIONS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '38px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    width: '380px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '20px',
                    boxSizing: 'border-box',
                  }}>
                    {/* Outcome Header */}
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '0.85rem', color: '#b91c1c', letterSpacing: '0.1em', marginBottom: '4px' }}>
                        MATCH COMPLETE
                      </div>
                      <div style={{
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '3rem',
                        color: winnerBanner === 'YOU WIN' ? '#16a34a' : (winnerBanner === 'YOU LOST' ? '#b91c1c' : 'var(--ink)'),
                        lineHeight: 1,
                      }}>
                        {winnerBanner}
                      </div>
                    </div>

                    {/* Merged Chart */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%', alignItems: 'center' }}>
                      <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.78rem', fontWeight: '900', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em', alignSelf: 'flex-start' }}>
                        Runs Progression
                      </span>
                      <div style={{ width: `${width}px`, height: `${height}px`, backgroundColor: '#f4f4f4', border: '1.5px solid #d1d5db', position: 'relative', borderRadius: '4px', overflow: 'hidden' }}>
                        <svg width={width} height={height}>
                          {/* Horizontal Gridlines & Y Labels */}
                          {yTicks.map(val => {
                            const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
                            return (
                              <g key={`y-${val}`}>
                                <line x1={paddingLeft} y1={y} x2={paddingLeft + chartWidth} y2={y} stroke="#e5e7eb" strokeWidth="1" />
                                <text x={paddingLeft - 8} y={y + 3.5} fontFamily="'Space Grotesk', sans-serif" fontSize="9" fontWeight="700" textAnchor="end" fill="#6b7280">{val}</text>
                              </g>
                            );
                          })}

                          {/* Vertical Gridlines & X Labels */}
                          {xTicks.map(val => {
                            const x = paddingLeft + (val / xMax) * chartWidth;
                            return (
                              <g key={`x-${val}`}>
                                <line x1={x} y1={paddingTop} x2={x} y2={paddingTop + chartHeight} stroke="#e5e7eb" strokeWidth="1" />
                                <text x={x} y={paddingTop + chartHeight + 14} fontFamily="'Space Grotesk', sans-serif" fontSize="9" fontWeight="700" textAnchor="middle" fill="#6b7280">{val}</text>
                              </g>
                            );
                          })}

                          {/* Y Axis Label ("Runs" rotated vertically) */}
                          <text transform={`rotate(-90, 12, ${paddingTop + chartHeight / 2})`} x="12" y={paddingTop + chartHeight / 2} fontFamily="'Space Grotesk', sans-serif" fontSize="10" fontWeight="900" textAnchor="middle" fill="#374151">Runs</text>

                          {/* X Axis Label ("Balls Faced" horizontally centered at bottom) */}
                          <text x={paddingLeft + chartWidth / 2} y={height - 6} fontFamily="'Space Grotesk', sans-serif" fontSize="10" fontWeight="900" textAnchor="middle" fill="#374151">Balls Faced</text>

                          {/* Your path (Blue) */}
                          {myPathD && <path d={myPathD} fill="none" stroke="#3b82f6" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
                          {/* Opponent path (Red) */}
                          {oppPathD && <path d={oppPathD} fill="none" stroke="#ff4d5a" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
                        </svg>
                      </div>
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
                      <button
                        onClick={() => {
                          setPlayAgainRequested(true);
                          socketRef.current?.emit('duel-play-again');
                        }}
                        disabled={playAgainRequested}
                        className="neo-btn neo-btn-green play-btn-3d"
                        style={{
                          padding: '14px 16px',
                          fontSize: '1.3rem',
                          fontFamily: "'Bungee', sans-serif",
                          letterSpacing: '0.04em',
                          width: '100%',
                          border: '3px solid var(--ink)',
                          boxShadow: '4px 4px 0px 0px var(--ink)',
                          cursor: playAgainRequested ? 'not-allowed' : 'pointer'
                        }}
                      >
                        {playAgainRequested ? 'WAITING...' : 'PLAY AGAIN'}
                      </button>
                      <button
                        onClick={() => {
                          socketRef.current?.emit('duel-exit');
                          onBackToMenu();
                        }}
                        className="neo-btn neo-btn-white"
                        style={{
                          padding: '12px 16px',
                          fontSize: '1rem',
                          fontFamily: "'Space Grotesk', sans-serif",
                          fontWeight: '900',
                          letterSpacing: '0.04em',
                          backgroundColor: '#ffffff',
                          color: 'var(--ink)',
                          width: '100%',
                          border: '3px solid var(--ink)',
                          boxShadow: '4px 4px 0px 0px var(--ink)'
                        }}
                      >
                        EXIT TO MENU
                      </button>
                    </div>
                  </div>

                  {/* 3. RIGHT COLUMN: OPPONENT'S STATS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '38px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center',
                    width: '290px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '24px',
                    boxSizing: 'border-box'
                  }}>
                    <h2 style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '2rem',
                      color: '#ff4d5a',
                      margin: '0',
                      textAlign: 'center',
                      textTransform: 'uppercase',
                      letterSpacing: '0.02em',
                      lineHeight: 1.1,
                      width: '100%',
                      boxSizing: 'border-box',
                      wordBreak: 'break-word',
                    }}>
                      {isHost ? (roomState.slot2.playerName || 'CHALLENGER') : (roomState.slot1.playerName || 'HOST')}
                    </h2>

                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '3.8rem',
                      color: 'var(--ink)',
                      textAlign: 'center',
                      lineHeight: 1
                    }}>
                      {oppScore}/{oppWickets}
                      <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>({oppBalls})</span>
                    </div>

                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      width: '100%',
                      gap: '12px',
                      marginTop: '16px',
                      borderTop: '2px solid rgba(0,0,0,0.1)',
                      paddingTop: '16px'
                    }}>
                      {[
                        { label: "4's", value: oppRunsLog.filter(x => x === 4).length },
                        { label: "6's", value: oppRunsLog.filter(x => x === 6).length },
                        { label: 'RUN RATE', value: oppBalls > 0 ? ((oppScore / oppBalls) * 6).toFixed(2) : '0.00' },
                        { label: 'STRIKE RATE', value: oppBalls > 0 ? ((oppScore / oppBalls) * 100).toFixed(1) : '0.0' }
                      ].map(row => (
                        <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.95rem', fontWeight: 950 }}>
                          <span style={{ color: 'var(--ink)', opacity: 0.7 }}>{row.label}</span>
                          <span style={{ color: 'var(--ink)' }}>{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Watermark in corner */}
                  <span style={{
                    position: 'absolute',
                    bottom: '8px',
                    right: '12px',
                    fontFamily: "'Baloo 2', sans-serif",
                    fontWeight: '800',
                    color: '#94a3b8',
                    fontSize: '0.62rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.1em',
                    pointerEvents: 'none',
                  }}>
                    SWING SPORTS
                  </span>

                </div>
              </div>
            );
          })()}"""

pattern = re.compile(r'\{\/\* DUEL RESULTS SCREEN OVERLAY \*\/.*?\{\/\* CUSTOM TUTORIAL HUD OVERLAYS \*\/', re.DOTALL)
content = pattern.sub(new_block + "\\n\\n          {/* CUSTOM TUTORIAL HUD OVERLAYS */", content)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)

print("Scorecard styling with watermark updated successfully.")
