import { trackEvent } from './analytics';

let activeSocket = null;
const logQueue = [];

// Initialize global debug states
if (typeof window !== 'undefined') {
  window.__debugState = window.__debugState || {
    socket: 'Disconnected ❌',
    gyroscope: 'Not Requested ❔',
    webrtc: 'Disconnected ❌',
    ua: navigator.userAgent,
    fps: 0
  };
  window.__debugLogs = window.__debugLogs || [];
}

/**
 * Update a specific key in the global debug state and notify the overlay.
 */
export const updateDebugState = (key, value) => {
  if (typeof window !== 'undefined' && window.__debugState) {
    window.__debugState[key] = value;
    window.dispatchEvent(new CustomEvent('debug-state-update', { detail: { key, value } }));
  }
};

/**
 * Flush any queued logs once a socket is connected.
 */
const flushQueue = () => {
  if (!activeSocket || !activeSocket.connected) return;
  while (logQueue.length > 0) {
    const logItem = logQueue.shift();
    activeSocket.emit('client-log', logItem);
  }
};

/**
 * Register the active socket connection for client log transmission.
 */
export const setSocketForLogging = (socket) => {
  activeSocket = socket;
  if (socket) {
    // If already connected, flush immediately
    if (socket.connected) {
      updateDebugState('socket', 'Connected ✅');
      flushQueue();
    } else {
      updateDebugState('socket', 'Connecting 🟡');
    }

    // Set up listeners for connection transitions to keep debug HUD in sync
    socket.on('connect', () => {
      updateDebugState('socket', 'Connected ✅');
      log('socket_connect');
      flushQueue();
    });

    socket.on('disconnect', (reason) => {
      updateDebugState('socket', 'Disconnected ❌');
      log('socket_disconnect', { reason });
    });

    socket.on('connect_error', (err) => {
      updateDebugState('socket', 'Error ❌');
      log('socket_connect_error', { message: err?.message || String(err) });
    });
  } else {
    updateDebugState('socket', 'Disconnected ❌');
  }
};

// Toggle to enable/disable developer debugging logs in the console and socket transmittal.
// Set to true to re-enable them in the future.
export const ENABLE_DEBUG_LOGS = true;

export const debugLog = (msg, ...args) => {
  if (ENABLE_DEBUG_LOGS) {
    console.log(msg, ...args);
  }
};

/**
 * Core log function to capture milestones, include browser details,
 * emit over sockets or queue if offline, and store in memory for Debug Overlay.
 */
export const log = (type, data = {}) => {
  const logItem = {
    type,
    ...data,
    browser: {
      ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
      width: typeof window !== 'undefined' ? screen.width : 0,
      height: typeof window !== 'undefined' ? screen.height : 0
    },
    timestamp: new Date().toISOString()
  };

  // Forward launch-critical milestones/metrics to PostHog
  const criticalPostHogEvents = [
    'webrtc_failed',
    'gyro_permission_denied',
    'socket_disconnect',
    'socket_connect_error',
    'room_joined',
    'webrtc_connected',
    'js_error',
    'promise_rejection'
  ];
  if (criticalPostHogEvents.includes(type)) {
    try {
      trackEvent(type, data);
    } catch (err) {
      console.error('Error tracking critical log in PostHog:', err);
    }
  }

  // Append to debug overlay's in-memory feed
  if (typeof window !== 'undefined' && window.__debugLogs) {
    window.__debugLogs.push(logItem);
    // Limit log history to last 50 entries to keep it light
    if (window.__debugLogs.length > 50) {
      window.__debugLogs.shift();
    }
    window.dispatchEvent(new CustomEvent('debug-logs-update'));
  }

  const isCritical = type === 'js_error' || type === 'promise_rejection' || type === 'webrtc_failed';

  // Print to browser developer console for local debugging
  if (ENABLE_DEBUG_LOGS || isCritical) {
    console.log(`[CLIENT-LOG:${type}]`, data);
  }

  // Emit or queue log payload
  if (ENABLE_DEBUG_LOGS || isCritical) {
    if (activeSocket && activeSocket.connected) {
      activeSocket.emit('client-log', logItem);
    } else {
      logQueue.push(logItem);
    }
  }
};

// Auto-initialize global handlers for runtime errors and promise rejections
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    log('js_error', {
      message: e.message,
      filename: e.filename,
      lineno: e.lineno,
      colno: e.colno,
      stack: e.error?.stack
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    log('promise_rejection', {
      reason: e.reason instanceof Error ? e.reason.message : String(e.reason),
      stack: e.reason instanceof Error ? e.reason.stack : undefined
    });
  });
}
