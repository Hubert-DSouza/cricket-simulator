import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabaseClient';

function MonthlyLeaderboard({ onClose, isDarkMode }) {
  const [loadedMonths, setLoadedMonths] = useState([]);
  const [monthsData, setMonthsData] = useState({});

  // Helper to format Date into e.g. "JULY 2026"
  const formatMonthTitle = (date) => {
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
  };

  // Helper to get key for state, e.g. "2026-06"
  const getMonthKey = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  };

  // Fetch data for a specific month date
  const fetchMonthData = async (date, isTopMonth = false) => {
    const key = getMonthKey(date);
    const limitCount = isTopMonth ? 10 : 5;
    
    // Mark as loading
    setMonthsData((prev) => ({
      ...prev,
      [key]: {
        loading: true,
        error: null,
        topScores: prev[key]?.topScores || [],
        userRank: prev[key]?.userRank || null
      }
    }));

    if (!supabase) {
      setMonthsData((prev) => ({
        ...prev,
        [key]: { loading: false, error: 'Database is not configured.', topScores: [], userRank: null }
      }));
      return;
    }

    try {
      const localPlayerId = localStorage.getItem('cricket_leaderboard_player_id') || '';
      const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
      const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);

      let topScores = [];
      let userRank = null;
      let rpcSucceeded = false;

      // 1. Try fetching via RPC first
      try {
        const { data, error } = await supabase.rpc('get_monthly_leaderboard', {
          month_date: startOfMonth.toISOString()
        });
        if (!error && data) {
          topScores = data.slice(0, limitCount);
          rpcSucceeded = true;
          
          if (localPlayerId) {
            const { data: userRow, error: userErr } = await supabase.rpc('get_monthly_leaderboard', {
              month_date: startOfMonth.toISOString(),
              target_player_id: localPlayerId
            });
            if (!userErr && userRow && userRow.length > 0) {
              userRank = {
                rank: parseInt(userRow[0].rank),
                runs: userRow[0].runs,
                balls_faced: userRow[0].balls_faced,
                name: userRow[0].player_name
              };
            } else {
              userRank = { unranked: true };
            }
          }
        }
      } catch (rpcErr) {
        console.warn("RPC fetch failed, using client-side fallback query:", rpcErr);
      }

      // 2. Fallback to direct table query if RPC failed/does not exist
      if (!rpcSucceeded) {
        // Fetch top scores
        const { data, error: topError } = await supabase
          .from('leaderboard')
          .select('*')
          .gte('created_at', startOfMonth.toISOString())
          .lt('created_at', endOfMonth.toISOString())
          .order('runs', { ascending: false })
          .order('balls_faced', { ascending: true })
          .order('created_at', { ascending: true })
          .limit(limitCount);

        if (topError) throw topError;
        
        topScores = (data || []).map((row, idx) => ({
          rank: idx + 1,
          player_id: row.player_id,
          player_name: row.player_name,
          runs: row.runs,
          balls_faced: row.balls_faced,
          created_at: row.created_at
        }));

        // Fetch user's best score in this month
        if (localPlayerId) {
          const { data: userScores, error: userError } = await supabase
            .from('leaderboard')
            .select('*')
            .eq('player_id', localPlayerId)
            .gte('created_at', startOfMonth.toISOString())
            .lt('created_at', endOfMonth.toISOString())
            .order('runs', { ascending: false })
            .order('balls_faced', { ascending: true })
            .limit(1);

          if (!userError && userScores && userScores.length > 0) {
            const bestScore = userScores[0];
            
            // Count how many players scored better than the user
            const { count, error: countError } = await supabase
              .from('leaderboard')
              .select('*', { count: 'exact', head: true })
              .gte('created_at', startOfMonth.toISOString())
              .lt('created_at', endOfMonth.toISOString())
              .or(`runs.gt.${bestScore.runs},and(runs.eq.${bestScore.runs},balls_faced.lt.${bestScore.balls_faced})`);
            
            userRank = {
              rank: (count || 0) + 1,
              runs: bestScore.runs,
              balls_faced: bestScore.balls_faced,
              name: bestScore.player_name
            };
          } else {
            userRank = { unranked: true };
          }
        }
      }

      setMonthsData((prev) => ({
        ...prev,
        [key]: { loading: false, error: null, topScores, userRank }
      }));
    } catch (err) {
      console.error(`Error loading data for ${key}:`, err);
      setMonthsData((prev) => ({
        ...prev,
        [key]: { loading: false, error: 'Failed to load scores for this month.', topScores: [], userRank: null }
      }));
    }
  };

  // Initialize with the current month (capped at June 2026 minimum)
  useEffect(() => {
    const now = new Date();
    // Cap starting month to be no earlier than June 2026 (index 5)
    if (now.getFullYear() < 2026 || (now.getFullYear() === 2026 && now.getMonth() < 5)) {
      now.setFullYear(2026);
      now.setMonth(5);
    }
    setLoadedMonths([now]);
    fetchMonthData(now, true);
  }, []);

  const loadMoreMonths = () => {
    if (loadedMonths.length === 0) return;
    
    // Stop loading if the last one is still active/loading
    const lastKey = getMonthKey(loadedMonths[loadedMonths.length - 1]);
    if (monthsData[lastKey]?.loading) return;

    const lastMonthDate = loadedMonths[loadedMonths.length - 1];
    
    // June 2026 (Year: 2026, Month Index: 5) is the absolute boundary.
    if (lastMonthDate.getFullYear() === 2026 && lastMonthDate.getMonth() <= 5) {
      return;
    }
    if (lastMonthDate.getFullYear() < 2026) {
      return;
    }

    const prevMonthDate = new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth() - 1, 1);
    setLoadedMonths((prev) => [...prev, prevMonthDate]);
    fetchMonthData(prevMonthDate, false);
  };

  const handleScroll = (e) => {
    const target = e.currentTarget;
    if (target.scrollHeight - target.scrollTop - target.clientHeight < 120) {
      loadMoreMonths();
    }
  };

  const themeColors = {
    overlayBg: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'rgba(248, 250, 252, 0.8)',
    textColor: isDarkMode ? '#f8fafc' : '#0f172a',
    cardBg: isDarkMode ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)',
    cardBorder: isDarkMode ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(15, 23, 42, 0.12)',
    shadow: 'none',
    stripeOdd: isDarkMode ? 'rgba(255, 255, 255, 0.02)' : 'rgba(15, 23, 42, 0.02)',
    stripeEven: 'transparent',
    borderCol: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'
  };

  return (
    <div
      onScroll={handleScroll}
      style={{
        position: 'fixed',
        top: 0, // start from the very top to cover/fill behind the header
        bottom: 0, // go all the way to the bottom
        left: 0,
        right: 0,
        background: themeColors.overlayBg,
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        zIndex: 8,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '98px', // push content below the header
        paddingBottom: '78px', // push content above the footer
        paddingLeft: '1.5rem',
        paddingRight: '1.5rem',
        boxSizing: 'border-box',
        overflowY: 'auto',
        fontFamily: "'Space Grotesk', sans-serif",
        color: themeColors.textColor
      }}
    >
      {/* FLOATING CLOSE X BUTTON - TOP RIGHT */}
      <button
        onClick={onClose}
        style={{
          position: 'fixed',
          top: '90px',
          right: '32px',
          width: '40px',
          height: '40px',
          borderRadius: '50%',
          backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.1)',
          border: `1px solid ${themeColors.borderCol}`,
          color: themeColors.textColor,
          fontSize: '1.6rem',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background-color 0.2s, transform 0.2s, color 0.2s',
          lineHeight: '0',
          paddingBottom: '3px',
          zIndex: 21
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = '#ff4d5a';
          e.currentTarget.style.color = '#ffffff';
          e.currentTarget.style.transform = 'scale(1.1)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.1)';
          e.currentTarget.style.color = themeColors.textColor;
          e.currentTarget.style.transform = 'scale(1)';
        }}
        title="Close"
      >
        ×
      </button>

      {/* GOLD HALL OF FAME TITLE */}
      <h1
        style={{
          fontFamily: "'Bungee', sans-serif",
          fontSize: '3.6rem',
          margin: '0 0 2.5rem 0',
          letterSpacing: '0.06em',
          color: '#ffc93c',
          textShadow: '0 0 24px rgba(255, 201, 60, 0.55)',
          textAlign: 'center',
          fontWeight: '900',
          lineHeight: '1'
        }}
      >
        HALL OF FAME
      </h1>

      {/* Leaderboard Lists */}
      <div
        style={{
          width: '100%',
          maxWidth: '650px',
          display: 'flex',
          flexDirection: 'column',
          gap: '3rem',
          paddingBottom: '4rem'
        }}
      >
        {loadedMonths.map((monthDate, index) => {
          const key = getMonthKey(monthDate);
          const data = monthsData[key] || {};
          const isLoading = data.loading !== false;
          const error = data.error || null;
          const topScores = data.topScores || [];
          const userRank = data.userRank || null;
          const title = formatMonthTitle(monthDate);
          const maxRankVisible = index === 0 ? 10 : 5;

          return (
            <div
              key={key}
              style={{
                backgroundColor: themeColors.cardBg,
                border: themeColors.cardBorder,
                borderRadius: '0px', // STRICTLY SHARP CORNERS
                padding: '0px', // Content spans fully to borders
                boxShadow: themeColors.shadow,
                display: 'flex',
                flexDirection: 'column',
                boxSizing: 'border-box'
              }}
            >
              {/* Header Box (Reusing previous layout styling) */}
              <div style={{
                backgroundColor: isDarkMode ? '#1e293b' : '#eae6dc',
                padding: '16px 20px',
                borderBottom: 'none',
                display: 'flex',
                alignItems: 'center'
              }}>
                <h2 style={{
                  fontSize: '1.45rem',
                  margin: 0,
                  fontWeight: '900',
                  fontFamily: "'Bungee', sans-serif",
                  color: themeColors.textColor,
                  letterSpacing: '0.02em'
                }}>
                  {title}
                </h2>
              </div>

              {/* Leaderboard Table Area */}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {isLoading && topScores.length === 0 ? (
                  <div style={{ padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '500', color: themeColors.subTitleColor, fontSize: '0.95rem' }}>
                    Loading rankings...
                  </div>
                ) : error ? (
                  <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', color: '#ff4d5a', fontWeight: 'bold' }}>
                    <span>{error}</span>
                    <button
                      onClick={() => fetchMonthData(monthDate, index === 0)}
                      style={{
                        padding: '6px 16px',
                        border: '1px solid #ff4d5a',
                        borderRadius: '0px',
                        fontSize: '0.75rem',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        backgroundColor: '#ff4d5a',
                        color: '#ffffff'
                      }}
                    >
                      Retry
                    </button>
                  </div>
                ) : topScores.length === 0 ? (
                  <div style={{ padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.9rem', color: themeColors.subTitleColor }}>
                    No scores submitted in {title} yet.
                  </div>
                ) : (
                  <div style={{ width: '100%' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${themeColors.borderCol}`, textAlign: 'left', fontWeight: '900', opacity: 0.85 }}>
                          <th style={{ padding: '10px 12px', width: '50px' }}>#</th>
                          <th style={{ padding: '10px 12px' }}>PLAYER</th>
                          <th style={{ padding: '10px 12px', textAlign: 'right' }}>RUNS</th>
                          <th style={{ padding: '10px 12px', textAlign: 'right' }}>BALLS</th>
                          <th style={{ padding: '10px 12px', textAlign: 'right' }}>S/R</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topScores.map((row, idx) => {
                          const localPlayerId = localStorage.getItem('cricket_leaderboard_player_id');
                          const isLocalPlayer = localPlayerId && row.player_id === localPlayerId;
                          
                          // Style highlights based on the original leaderboard:
                          // Yellow (Gold), White (Silver), Orange/Amber (Bronze)
                          let rowBg = 'transparent';
                          let rowText = themeColors.textColor;
                          let sOrColor = '#ff4d5a'; // Red text for runs on light rows
                          
                          if (row.rank === 1) {
                            rowBg = '#ffc93c'; // Gold Bar
                            rowText = '#000000';
                            sOrColor = '#000000';
                          } else if (row.rank === 2) {
                            rowBg = '#f1f5f9'; // Silver/White Bar
                            rowText = '#000000';
                            sOrColor = '#000000';
                          } else if (row.rank === 3) {
                            rowBg = '#f97316'; // Bronze/Orange Bar
                            rowText = '#ffffff';
                            sOrColor = '#ffffff';
                          } else if (isLocalPlayer) {
                            rowBg = '#1d4ed8'; // Blue player highlight
                            rowText = '#ffffff';
                            sOrColor = '#ffffff';
                          } else if (idx % 2 === 1) {
                            rowBg = themeColors.stripeOdd;
                          }

                          return (
                            <tr
                              key={row.player_id + '_' + idx}
                              style={{
                                backgroundColor: rowBg,
                                color: rowText,
                                borderBottom: `1px solid ${themeColors.borderCol}`,
                                fontWeight: '700'
                              }}
                            >
                              <td style={{ padding: '12px', fontWeight: '900' }}>
                                {row.rank}
                              </td>
                              <td style={{ padding: '12px', textTransform: 'uppercase' }}>
                                {row.player_name || 'Anonymous'} {isLocalPlayer && <span style={{ color: '#ff4d5a', fontSize: '0.75rem', fontWeight: '900', marginLeft: '4px' }}>(YOU)</span>}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right', fontWeight: '900', color: sOrColor }}>
                                {row.runs}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right' }}>
                                {row.balls_faced}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right', fontWeight: '900' }}>
                                {row.balls_faced > 0 ? ((row.runs / row.balls_faced) * 100).toFixed(1) : '0.0'}
                              </td>
                            </tr>
                          );
                        })}

                        {/* If user is ranked outside the visible limit for this month */}
                        {userRank && !userRank.unranked && userRank.rank > maxRankVisible && (
                          <>
                            <tr style={{ borderBottom: 'none' }}>
                              <td colSpan="5" style={{ padding: '4px 12px', textAlign: 'center', color: themeColors.subTitleColor, fontWeight: 'bold' }}>
                                •••
                              </td>
                            </tr>
                            <tr style={{ backgroundColor: '#1d4ed8', color: '#ffffff', fontWeight: '700' }}>
                              <td style={{ padding: '12px', fontWeight: '900' }}>
                                {userRank.rank}
                              </td>
                              <td style={{ padding: '12px', textTransform: 'uppercase' }}>
                                {userRank.name || 'Anonymous'} <span style={{ color: '#ffffff', fontSize: '0.75rem', fontWeight: '900', marginLeft: '4px' }}>(YOU)</span>
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right', fontWeight: '900', color: '#ffffff' }}>
                                {userRank.runs}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right' }}>
                                {userRank.balls_faced}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right', fontWeight: '900' }}>
                                {userRank.balls_faced > 0 ? ((userRank.runs / userRank.balls_faced) * 100).toFixed(1) : '0.0'}
                              </td>
                            </tr>
                          </>
                        )}

                        {/* If user is unranked this month */}
                        {userRank && userRank.unranked && (
                          <>
                            <tr style={{ borderBottom: 'none' }}>
                              <td colSpan="5" style={{ padding: '4px 12px', textAlign: 'center', color: themeColors.subTitleColor, fontWeight: 'bold' }}>
                                •••
                              </td>
                            </tr>
                            <tr style={{ backgroundColor: 'transparent', color: themeColors.subTitleColor }}>
                              <td colSpan="5" style={{ padding: '12px', textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.75rem', fontWeight: 'bold' }}>
                                YOUR RANK THIS MONTH: NOT RANKED
                              </td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default MonthlyLeaderboard;
