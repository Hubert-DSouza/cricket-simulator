import React, { useState, useEffect, useRef } from 'react';
import { Terminal, X, Copy, RefreshCw, AlertTriangle, ShieldCheck } from 'lucide-react';
import { log } from '../utils/logger';

function DebugOverlay() {
  const [isOpen, setIsOpen] = useState(false);
  const [debugState, setDebugState] = useState({
    socket: 'Disconnected ❌',
    gyroscope: 'Not Requested ❔',
    webrtc: 'Disconnected ❌',
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown',
  });
  const [logs, setLogs] = useState([]);
  const [fps, setFps] = useState(0);
  const [copied, setCopied] = useState(false);

  const fpsRef = useRef(0);
  const frameCountRef = useRef(0);
  const lastFpsTimeRef = useRef(performance.now());
  const rafIdRef = useRef(null);

  // Determine if debug parameter is active
  const isDebugMode = typeof window !== 'undefined' && 
    new URLSearchParams(window.location.search).get('debug') === '1';

  // Listen for updates from the logging utility
  useEffect(() => {
    if (!isDebugMode) return;

    // Set initial values
    if (window.__debugState) {
      setDebugState({ ...window.__debugState });
    }
    if (window.__debugLogs) {
      setLogs([...window.__debugLogs].reverse()); // Show newest logs first
    }

    const handleStateUpdate = () => {
      if (window.__debugState) {
        setDebugState({ ...window.__debugState });
      }
    };

    const handleLogsUpdate = () => {
      if (window.__debugLogs) {
        setLogs([...window.__debugLogs].reverse());
      }
    };

    window.addEventListener('debug-state-update', handleStateUpdate);
    window.addEventListener('debug-logs-update', handleLogsUpdate);

    return () => {
      window.removeEventListener('debug-state-update', handleStateUpdate);
      window.removeEventListener('debug-logs-update', handleLogsUpdate);
    };
  }, [isDebugMode]);

  // Live FPS counter
  useEffect(() => {
    if (!isDebugMode) return;

    const measureFps = () => {
      frameCountRef.current++;
      const now = performance.now();
      const elapsed = now - lastFpsTimeRef.current;

      if (elapsed >= 1000) {
        const calculatedFps = Math.round((frameCountRef.current * 1000) / elapsed);
        setFps(calculatedFps);
        frameCountRef.current = 0;
        lastFpsTimeRef.current = now;
        
        // Expose FPS globally
        if (window.__debugState) {
          window.__debugState.fps = calculatedFps;
        }
      }
      rafIdRef.current = requestAnimationFrame(measureFps);
    };

    rafIdRef.current = requestAnimationFrame(measureFps);

    return () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, [isDebugMode]);

  if (!isDebugMode) return null;

  const handleCopyDiagnostics = () => {
    const diagnosticText = `
=== SWING SPORTS CRICKET DIAGNOSTICS ===
Timestamp: ${new Date().toISOString()}
Socket Status: ${debugState.socket}
Gyroscope Status: ${debugState.gyroscope}
WebRTC Status: ${debugState.webrtc}
Device User Agent: ${debugState.ua}
Platform: ${typeof navigator !== 'undefined' ? navigator.platform : 'Unknown'}
Screen Dimensions: ${typeof window !== 'undefined' ? `${screen.width}x${screen.height} (inner: ${window.innerWidth}x${window.innerHeight})` : 'Unknown'}
FPS Rate: ${fps}

--- RECENT LOG MILESTONES ---
${logs.map(l => `[${new Date(l.timestamp).toLocaleTimeString()}] ${l.type} - ${JSON.stringify(l)}`).join('\n')}
========================================
`.trim();

    navigator.clipboard.writeText(diagnosticText)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(err => {
        console.error('Failed to copy diagnostics text:', err);
      });
  };

  const triggerTestError = () => {
    log('test_error_trigger', { comment: 'User triggered simulation error' });
    // Intentionally call a non-existent function to trigger window.onerror
    setTimeout(() => {
      window.__triggerNonExistentFunction();
    }, 50);
  };

  const getStatusStyle = (statusText) => {
    const lower = String(statusText).toLowerCase();
    if (lower.includes('connected') || lower.includes('granted') || lower.includes('✅')) {
      return { backgroundColor: 'var(--green)', color: '#ffffff' };
    }
    if (lower.includes('connecting') || lower.includes('🟡')) {
      return { backgroundColor: 'var(--sun)', color: 'var(--ink)' };
    }
    if (lower.includes('denied') || lower.includes('failed') || lower.includes('error') || lower.includes('❌')) {
      return { backgroundColor: 'var(--coral)', color: '#ffffff' };
    }
    return { backgroundColor: '#e2e8f0', color: '#64748b' }; // grey fallback
  };

  return (
    <div style={{ position: 'fixed', bottom: '20px', right: '20px', zIndex: 9999, fontFamily: "'Space Grotesk', sans-serif" }}>
      {/* Toggle Badge */}
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: 'var(--sun)',
            color: 'var(--ink)',
            border: '3px solid var(--ink)',
            borderRadius: '12px',
            padding: '10px 16px',
            fontWeight: 900,
            fontSize: '0.9rem',
            cursor: 'pointer',
            boxShadow: '4px 4px 0px var(--ink)',
            transition: 'all 0.1s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px)';
            e.currentTarget.style.boxShadow = '5px 5px 0px var(--ink)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'none';
            e.currentTarget.style.boxShadow = '4px 4px 0px var(--ink)';
          }}
        >
          <Terminal size={18} />
          <span>DEBUG HUD ({fps} FPS)</span>
        </button>
      ) : (
        /* Expanded Diagnostics Panel */
        <div
          style={{
            width: '350px',
            maxWidth: '90vw',
            backgroundColor: '#ffffff',
            border: '3px solid var(--ink)',
            boxShadow: '6px 6px 0px var(--ink)',
            padding: '20px',
            borderRadius: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxSizing: 'border-box',
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '3px solid var(--ink)', paddingBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Terminal size={20} style={{ color: 'var(--purple)' }} />
              <h3 style={{ margin: 0, fontFamily: "'Baloo 2', sans-serif", fontSize: '1.25rem', fontWeight: 900, textTransform: 'uppercase', color: 'var(--ink)' }}>
                DIAGNOSTICS HUD
              </h3>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--ink)',
                display: 'flex',
                alignItems: 'center',
                padding: '4px',
              }}
            >
              <X size={20} />
            </button>
          </div>

          {/* Indicators Grid */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 700 }}>
              <span style={{ color: '#475569' }}>Socket Connection:</span>
              <span style={{
                padding: '4px 10px',
                borderRadius: '8px',
                border: '2px solid var(--ink)',
                fontSize: '0.75rem',
                fontWeight: 900,
                textTransform: 'uppercase',
                ...getStatusStyle(debugState.socket)
              }}>
                {debugState.socket}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 700 }}>
              <span style={{ color: '#475569' }}>Gyroscope Permission:</span>
              <span style={{
                padding: '4px 10px',
                borderRadius: '8px',
                border: '2px solid var(--ink)',
                fontSize: '0.75rem',
                fontWeight: 900,
                textTransform: 'uppercase',
                ...getStatusStyle(debugState.gyroscope)
              }}>
                {debugState.gyroscope}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 700 }}>
              <span style={{ color: '#475569' }}>WebRTC Channel:</span>
              <span style={{
                padding: '4px 10px',
                borderRadius: '8px',
                border: '2px solid var(--ink)',
                fontSize: '0.75rem',
                fontWeight: 900,
                textTransform: 'uppercase',
                ...getStatusStyle(debugState.webrtc)
              }}>
                {debugState.webrtc}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 700 }}>
              <span style={{ color: '#475569' }}>Performance Rate:</span>
              <span style={{
                padding: '4px 10px',
                borderRadius: '8px',
                border: '2px solid var(--ink)',
                fontSize: '0.75rem',
                fontWeight: 900,
                backgroundColor: 'var(--cream)',
                color: 'var(--ink)'
              }}>
                {fps} FPS
              </span>
            </div>
          </div>

          {/* User Agent Block */}
          <div style={{ backgroundColor: '#f8fafc', border: '2px solid var(--ink)', padding: '10px', fontSize: '0.75rem', borderRadius: '8px' }}>
            <div style={{ fontWeight: 800, color: 'var(--ink)', marginBottom: '4px', textTransform: 'uppercase' }}>User Agent & Display:</div>
            <div style={{ fontFamily: 'monospace', wordBreak: 'break-all', color: '#475569', lineHeight: '1.2' }}>
              {debugState.ua}
            </div>
            <div style={{ marginTop: '6px', fontWeight: 800, color: 'var(--ink)' }}>
              Screen: <span style={{ fontFamily: 'monospace', color: '#475569' }}>{screen.width}x{screen.height}</span>
            </div>
          </div>

          {/* Live Log History */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 800 }}>
              <span style={{ color: 'var(--ink)' }}>LIVE EVENT MILESTONES:</span>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>({logs.length} logged)</span>
            </div>
            <div
              style={{
                height: '140px',
                overflowY: 'auto',
                border: '2px solid var(--ink)',
                borderRadius: '8px',
                padding: '8px',
                backgroundColor: '#0f172a',
                fontFamily: 'monospace',
                fontSize: '0.7rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              {logs.length === 0 ? (
                <div style={{ color: '#64748b', fontStyle: 'italic', textAlign: 'center', marginTop: '40px' }}>No events recorded yet.</div>
              ) : (
                logs.map((log, index) => (
                  <div key={index} style={{ borderBottom: '1px solid #1e293b', paddingBottom: '3px', color: log.type.includes('error') || log.type.includes('rejection') ? 'var(--coral)' : '#e2e8f0' }}>
                    <span style={{ color: '#64748b' }}>[{new Date(log.timestamp).toLocaleTimeString()}]</span>{' '}
                    <span style={{ fontWeight: 'bold' }}>{log.type}</span>
                    {log.message && <span style={{ color: '#3db7ff' }}>: {log.message}</span>}
                    {log.reason && <span style={{ color: '#3db7ff' }}>: {log.reason}</span>}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Controls Footer */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '8px', marginTop: '4px' }}>
            <button
              onClick={handleCopyDiagnostics}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                backgroundColor: copied ? 'var(--green)' : 'var(--purple)',
                color: '#ffffff',
                border: '2px solid var(--ink)',
                borderRadius: '10px',
                padding: '10px 8px',
                fontWeight: 900,
                fontSize: '0.8rem',
                cursor: 'pointer',
                boxShadow: '2px 2px 0px var(--ink)',
                textTransform: 'uppercase',
                transition: 'all 0.1s ease',
              }}
              onMouseDown={(e) => { e.currentTarget.style.transform = 'translate(1px, 1px)'; e.currentTarget.style.boxShadow = '1px 1px 0px var(--ink)'; }}
              onMouseUp={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '2px 2px 0px var(--ink)'; }}
            >
              <Copy size={14} />
              <span>{copied ? 'Copied! ✅' : 'Copy Diagnostics'}</span>
            </button>

            <button
              onClick={triggerTestError}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                backgroundColor: '#f1f5f9',
                color: 'var(--coral)',
                border: '2px solid var(--ink)',
                borderRadius: '10px',
                padding: '10px 8px',
                fontWeight: 900,
                fontSize: '0.8rem',
                cursor: 'pointer',
                boxShadow: '2px 2px 0px var(--ink)',
                textTransform: 'uppercase',
                transition: 'all 0.1s ease',
              }}
              onMouseDown={(e) => { e.currentTarget.style.transform = 'translate(1px, 1px)'; e.currentTarget.style.boxShadow = '1px 1px 0px var(--ink)'; }}
              onMouseUp={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '2px 2px 0px var(--ink)'; }}
            >
              <AlertTriangle size={14} />
              <span>Sim Error</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default DebugOverlay;
