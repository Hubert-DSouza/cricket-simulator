require('dotenv').config();
const express = require('express');
const https = require('https');
const socketIo = require('socket.io');
const cors = require('cors');
const os = require('os');
const selfsigned = require('selfsigned');
const path = require('path');
const { PostHog } = require('posthog-node');

const posthog = new PostHog(process.env.POSTHOG_API_KEY, {
  host: process.env.POSTHOG_HOST,
  enableExceptionAutocapture: true,
});

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3001;

// Toggle to enable/disable verbose client-side debug log printing in the server console.
// Set to true to re-enable in the future.
const ENABLE_VERBOSE_CLIENT_LOGS = false;

// CORS configuration supporting dynamic client origins and development subnets
const clientUrlEnv = process.env.CLIENT_URL;
const clientOrigins = clientUrlEnv 
  ? clientUrlEnv.split(',').map(url => url.trim()) 
  : [];

const defaultProdOrigins = [
  'https://swingsports.online',
  'https://www.swingsports.online'
];

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, etc.)
    if (!origin) return callback(null, true);
    
    // Check configured environment origins
    if (clientOrigins.some(o => o === origin || o === origin + '/')) {
      return callback(null, true);
    }

    if (isProd) {
      if (defaultProdOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    } else {
      // In development, allow localhost, 127.0.0.1, and local private network IPs (e.g. 192.168.x.x, 10.x.x.x, 172.x.x.x)
      const localRegex = /^https?:\/\/(?:localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+)(?::\d+)?$/;
      if (localRegex.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    }
  },
  credentials: true
};

const app = express();
app.use(cors(corsOptions));

let server;

if (isProd) {
  // Production: Hosting platforms (Render/Railway) handle SSL/HTTPS termination automatically.
  // We start a standard HTTP server.
  const http = require('http');
  server = http.createServer(app);
} else {
  // Local Development: We generate a self-signed SSL certificate to allow phone browsers
  // to access the DeviceOrientation/Motion sensors (which require a secure context).
  console.log('Generating self-signed SSL certificate for local HTTPS...');
  const attrs = [{ name: 'commonName', value: 'cricket-simulator.local' }];
  const pems = selfsigned.generate(attrs, {
    keySize: 2048,
    days: 365,
    algorithm: 'sha256'
  });

  const serverOptions = {
    key: pems.private,
    cert: pems.cert
  };

  server = https.createServer(serverOptions, app);
}

// Retrieve local network IP, ignoring virtual interfaces (e.g. VirtualBox)
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  let fallback = 'localhost';
  for (const name of Object.keys(interfaces)) {
    const lowerName = name.toLowerCase();
    if (lowerName.includes('virtual') || 
        lowerName.includes('vbox') || 
        lowerName.includes('vmware') || 
        lowerName.includes('host-only') ||
        lowerName.includes('loopback') ||
        lowerName.includes('vethernet')) {
      continue;
    }
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        // Prioritize common home network ranges
        if (iface.address.startsWith('192.168.1.') || iface.address.startsWith('192.168.0.')) {
          return iface.address;
        }
        fallback = iface.address;
      }
    }
  }
  return fallback;
}

// Bypass local IP detection in production to keep the application portable and avoid container runtime networking side-effects
const LOCAL_IP = isProd ? null : getLocalIP();
const io = socketIo(server, {
  cors: corsOptions
});

// Rooms dictionary to track connections
// roomCode -> { desktopSocketId, guestDesktopSocketId, mobileSocketId, guestMobileSocketId, ... }
const rooms = {};

// Periodic cleanup task to prune rooms that are inactive (no activity for > 1 hour)
// This task runs every 15 minutes to prevent memory leaks from abandoned sessions.
setInterval(() => {
  const now = Date.now();
  const oneHour = 60 * 60 * 1000;
  for (const [roomCode, room] of Object.entries(rooms)) {
    const lastActivity = room.lastActivity || now;
    if (now - lastActivity > oneHour) {
      console.log(`[CLEANUP] Pruned stale inactive room: ${roomCode}`);
      delete rooms[roomCode];
    }
  }
}, 15 * 60 * 1000); // 15 minutes

io.on('connection', (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Socket middleware to touch room's activity timestamp on any incoming event
  socket.use((packet, next) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode && rooms[roomCode]) {
      rooms[roomCode].lastActivity = Date.now();
    }
    next();
  });

  posthog.identify({
    distinctId: socket.id,
    properties: { $set: { connected_at: new Date().toISOString() } },
  });

  // Handle client production diagnostics logging
  socket.on('client-log', (data) => {
    const isCritical = data && (data.type === 'js_error' || data.type === 'promise_rejection' || data.type === 'webrtc_failed');
    if (ENABLE_VERBOSE_CLIENT_LOGS || isCritical) {
      console.log('[CLIENT]', JSON.stringify(data));
    }
  });

  // Create room (Desktop Host)
  socket.on('create-room', () => {
    let roomCode;
    do {
      roomCode = Math.floor(1000 + Math.random() * 9000).toString();
    } while (rooms[roomCode]);

    rooms[roomCode] = {
      roomId: roomCode,
      type: 'single',
      matchState: 'lobby',
      lastActivity: Date.now(),
      matchLength: 18,
      matchSeed: Math.random().toString(36).substr(2, 9).toUpperCase(),
      currentBall: 0,
      players: {
        playerA: {
          id: socket.id,
          name: 'PLAYER A',
          score: 0,
          wickets: 0,
          balls: 0,
          readyState: false,
          phoneConnected: false,
          socketId: socket.id,
          mobileSocketId: null
        },
        playerB: {
          id: null,
          name: 'PLAYER B',
          score: 0,
          wickets: 0,
          balls: 0,
          readyState: false,
          phoneConnected: false,
          socketId: null,
          mobileSocketId: null
        }
      }
    };

    // For backwards compatibility with older components
    rooms[roomCode].desktopSocketId = socket.id;
    rooms[roomCode].guestDesktopSocketId = null;
    rooms[roomCode].mobileSocketId = null;
    rooms[roomCode].guestMobileSocketId = null;
    rooms[roomCode].ready = { host: false, guest: false };
    rooms[roomCode].scores = { host: 0, guest: 0 };
    rooms[roomCode].wickets = { host: 0, guest: 0 };
    rooms[roomCode].balls = { host: 0, guest: 0 };

    socket.join(roomCode);
    socket.emit('room-created', { roomCode, localIp: LOCAL_IP, port: PORT });
    posthog.capture({
      distinctId: socket.id,
      event: 'room_created',
      properties: { room_code: roomCode, match_length: rooms[roomCode].matchLength },
    });
    console.log(`Room created: ${roomCode} by desktop ${socket.id}`);
  });

  // Join room (Desktop Guest)
  socket.on('join-room-desktop', (roomCode) => {
    console.log(`Desktop Guest join room request for: ${roomCode} from ${socket.id}`);
    const room = rooms[roomCode];
    if (room) {
      room.lastActivity = Date.now();
      room.players.playerB.socketId = socket.id;
      room.players.playerB.id = socket.id;
      room.guestDesktopSocketId = socket.id;
      room.type = 'duel';
      socket.join(roomCode);
      socket.emit('joined-desktop-successfully', { matchLength: room.matchLength });
      posthog.capture({
        distinctId: socket.id,
        event: 'room_joined_desktop',
        properties: { room_code: roomCode },
      });

      const pAId = room.players.playerA.socketId;
      if (pAId) {
        io.to(pAId).emit('guest-desktop-connected', { guestSocketId: socket.id });
      }

      // Sync initial ready statuses immediately to both desktops
      const readyStatus = {
        playerA: room.players.playerA.readyState,
        playerB: room.players.playerB.readyState,
        host: room.players.playerA.readyState,
        guest: room.players.playerB.readyState
      };
      io.to(roomCode).emit('duel-ready-status', readyStatus);
      console.log(`Desktop Guest ${socket.id} joined room ${roomCode} and synced ready statuses`);

      // Auto-migrate any controller already paired to this guest desktop's old self-hosted lobby
      let oldRoomCode = null;
      for (const [code, r] of Object.entries(rooms)) {
        if (code !== roomCode && r.players && r.players.playerA && r.players.playerA.socketId === socket.id) {
          oldRoomCode = code;
          break;
        }
      }

      if (oldRoomCode) {
        const oldRoom = rooms[oldRoomCode];
        if (oldRoom && oldRoom.players.playerA.mobileSocketId) {
          const mobileSocket = io.of("/").sockets.get(oldRoom.players.playerA.mobileSocketId) || io.sockets.sockets.get(oldRoom.players.playerA.mobileSocketId);
          if (mobileSocket) {
            mobileSocket.leave(oldRoomCode);
            mobileSocket.join(roomCode);
            room.players.playerB.mobileSocketId = oldRoom.players.playerA.mobileSocketId;
            room.players.playerB.phoneConnected = true;
            room.guestMobileSocketId = oldRoom.players.playerA.mobileSocketId;

            // Resolve the new desktop guest's IP
            const desktopSocket = io.sockets.sockets.get(room.players.playerB.socketId);
            let desktopIp = 'localhost';
            if (desktopSocket) {
              const addr = desktopSocket.handshake.address;
              desktopIp = addr.includes('::ffff:') ? addr.split('::ffff:')[1] : addr;
              if (desktopIp === '127.0.0.1' || desktopIp === '::1' || desktopIp === 'localhost') {
                desktopIp = LOCAL_IP;
              }
            }

            mobileSocket.emit('role-changed', { role: 'playerB', roomCode, desktopIp });
            console.log(`Automatically moved mobile controller ${oldRoom.players.playerA.mobileSocketId} to room ${roomCode} as playerB with desktopIp ${desktopIp}`);
          }
        }
        delete rooms[oldRoomCode];
      }
    } else {
      socket.emit('error-msg', 'Room not found');
      console.log(`Room not found for desktop guest: ${roomCode}`);
    }
  });

  // Join room (Mobile)
  socket.on('join-room', (roomCode, role = 'playerA') => {
    console.log(`Join room request for: ${roomCode} from mobile ${socket.id} with role: ${role}`);
    const room = rooms[roomCode];
    if (room) {
      room.lastActivity = Date.now();
      let finalRole = role;
      if (role === 'host') finalRole = 'playerA';
      if (role === 'guest') finalRole = 'playerB';

      // Smart role assignment: if joining as playerA but playerA slot is already filled, assign as playerB
      if (finalRole === 'playerA' && room.players.playerA.mobileSocketId && room.players.playerA.mobileSocketId !== socket.id) {
        finalRole = 'playerB';
        console.log(`Smart Role Assignment: playerA slot occupied in room ${roomCode}. Assigning mobile ${socket.id} as playerB`);
      }

      if (finalRole === 'playerB') {
        room.players.playerB.mobileSocketId = socket.id;
        room.players.playerB.phoneConnected = true;
        room.guestMobileSocketId = socket.id;
      } else {
        room.players.playerA.mobileSocketId = socket.id;
        room.players.playerA.phoneConnected = true;
        room.mobileSocketId = socket.id;
      }
      
      socket.join(roomCode);

      // Resolve the matched desktop's local IP
      const desktopSocketId = room.players[finalRole]?.socketId;
      let desktopIp = 'localhost';
      if (desktopSocketId) {
        const desktopSocket = io.sockets.sockets.get(desktopSocketId);
        if (desktopSocket) {
          const addr = desktopSocket.handshake.address;
          desktopIp = addr.includes('::ffff:') ? addr.split('::ffff:')[1] : addr;
          if (desktopIp === '127.0.0.1' || desktopIp === '::1' || desktopIp === 'localhost') {
            desktopIp = LOCAL_IP;
          }
        }
      }

      socket.emit('joined-successfully', { desktopIp });
      socket.emit('role-changed', { role: finalRole, roomCode, desktopIp });
      posthog.capture({
        distinctId: socket.id,
        event: 'mobile_controller_connected',
        properties: { room_code: roomCode, role: finalRole },
      });

      // Notify desktops
      const desktops = [room.players.playerA.socketId, room.players.playerB.socketId].filter(Boolean);
      desktops.forEach(dId => {
        io.to(dId).emit('controller-connected', { role: finalRole });
      });
      console.log(`Mobile ${socket.id} joined room ${roomCode} as ${finalRole} with desktopIp ${desktopIp}`);
    } else {
      socket.emit('error-msg', 'Room not found');
      console.log(`Room not found for mobile: ${roomCode}`);
    }
  });

  // Rejoin room (Desktop)
  socket.on('rejoin-room-desktop', ({ roomCode, role }) => {
    console.log(`Rejoin room request for: ${roomCode} from desktop ${socket.id} with role: ${role}`);
    const room = rooms[roomCode];
    if (room) {
      let finalRole = role;
      if (role === 'host') finalRole = 'playerA';
      if (role === 'guest') finalRole = 'playerB';

      if (room.players[finalRole]) {
        room.players[finalRole].socketId = socket.id;
        room.players[finalRole].id = socket.id;
        if (finalRole === 'playerA') {
          room.desktopSocketId = socket.id;
        } else if (finalRole === 'playerB') {
          room.guestDesktopSocketId = socket.id;
        }
      }
      socket.join(roomCode);
      socket.emit('joined-desktop-successfully', { matchLength: room.matchLength });
      console.log(`Desktop ${socket.id} successfully rejoined room ${roomCode} as ${finalRole}`);
    }
  });

  // Initialize Duel settings
  socket.on('duel-init', ({ matchLength }) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        room.type = 'duel';
        room.matchLength = matchLength;
        room.matchSeed = Math.random().toString(36).substr(2, 9).toUpperCase();
        io.to(roomCode).emit('duel-initialized', { matchLength, matchSeed: room.matchSeed });
        posthog.capture({
          distinctId: socket.id,
          event: 'duel_initialized',
          properties: { room_code: roomCode, match_length: matchLength },
        });
        console.log(`Duel initialized in room ${roomCode}: ${matchLength} balls, seed: ${room.matchSeed}`);
      }
    }
  });

  socket.on('duel-ready', ({ roomCode: clientRoomCode, role, ready }) => {
    console.log(`[DUEL-READY] Received: clientRoomCode=${clientRoomCode}, role=${role}, ready=${ready} (type: ${typeof ready}) from socket ${socket.id}`);
    let finalRole = role;
    if (role === 'host') finalRole = 'playerA';
    if (role === 'guest') finalRole = 'playerB';

    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    console.log(`[DUEL-READY] Resolved roomCode=${roomCode}, finalRole=${finalRole}`);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const isReady = (ready !== undefined) ? ready : true;
        if (room.players[finalRole]) {
          room.players[finalRole].readyState = isReady;
        }

        // Keep backwards compatible legacy variables in sync
        if (finalRole === 'playerA') room.ready.host = isReady;
        if (finalRole === 'playerB') room.ready.guest = isReady;

        const readyStatus = {
          playerA: room.players.playerA.readyState,
          playerB: room.players.playerB.readyState,
          host: room.players.playerA.readyState,
          guest: room.players.playerB.readyState
        };

        io.to(roomCode).emit('duel-ready-status', readyStatus);
        console.log(`[DUEL-READY] Player ${finalRole} ready status set to ${isReady} in room ${roomCode}. Broadcast status:`, readyStatus);

        if (room.players.playerA.readyState && room.players.playerB.readyState) {
          room.matchState = 'playing';
          
          // Generate a delivery seed
          const deliverySeed = Math.random().toString(36).substr(2, 9).toUpperCase();
          const startTimestamp = Date.now() + 3500; // 3.5 seconds countdown
          
          io.to(roomCode).emit('duel-start', {
            deliverySeed,
            startTimestamp,
            currentBall: room.currentBall
          });
          posthog.capture({
            distinctId: room.players.playerA.socketId,
            event: 'duel_started',
            properties: {
              room_code: roomCode,
              match_length: room.matchLength,
              player_b_socket_id: room.players.playerB.socketId,
            },
          });
          console.log(`Duel starting in room ${roomCode} with deliverySeed ${deliverySeed}`);
        }
      }
    }
  });

  // Fetch current duel room status (ready states, match seed)
  socket.on('duel-get-status', (clientRoomCode) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const readyStatus = {
          playerA: room.players.playerA.readyState,
          playerB: room.players.playerB.readyState,
          host: room.players.playerA.readyState,
          guest: room.players.playerB.readyState
        };
        socket.emit('duel-ready-status', readyStatus);
        console.log(`Sent room status for ${roomCode} to socket ${socket.id}`);
      }
    }
  });

  // Track score & ball outcome
  socket.on('duel-ball-outcome', ({ role, runs, wicketsCount, ballIndex, outcomeMsg }) => {
    let finalRole = role;
    if (role === 'host') finalRole = 'playerA';
    if (role === 'guest') finalRole = 'playerB';

    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const p = room.players[finalRole];
        if (p) {
          const numericRuns = typeof runs === 'number' ? runs : 0;
          p.score += numericRuns;
          p.wickets += (wicketsCount || 0);
          p.balls = ballIndex + 1;
          
          // Reset ready states for next ball
          room.players.playerA.readyState = false;
          room.players.playerB.readyState = false;
          room.ready.host = false;
          room.ready.guest = false;

          const readyStatus = {
            playerA: false,
            playerB: false,
            host: false,
            guest: false
          };
          io.to(roomCode).emit('duel-ready-status', readyStatus);
        }

        room.currentBall = Math.max(room.players.playerA.balls, room.players.playerB.balls);

        const scores = {
          playerA: room.players.playerA.score,
          playerB: room.players.playerB.score,
          host: room.players.playerA.score,
          guest: room.players.playerB.score
        };
        const wickets = {
          playerA: room.players.playerA.wickets,
          playerB: room.players.playerB.wickets,
          host: room.players.playerA.wickets,
          guest: room.players.playerB.wickets
        };
        const balls = {
          playerA: room.players.playerA.balls,
          playerB: room.players.playerB.balls,
          host: room.players.playerA.balls,
          guest: room.players.playerB.balls
        };

        io.to(roomCode).emit('duel-score-update', {
          scores,
          wickets,
          balls,
          lastOutcome: { role: finalRole, runs, outcomeMsg }
        });
        posthog.capture({
          distinctId: room.players[finalRole].socketId || socket.id,
          event: 'ball_outcome',
          properties: {
            room_code: roomCode,
            role: finalRole,
            runs,
            is_wicket: (wicketsCount || 0) > 0,
            ball_index: ballIndex,
            outcome_message: outcomeMsg,
          },
        });
      }
    }
  });

  // Relay real-time bat state updates from one player's controller/desktop to the other desktop(s)
  socket.on('bat-state-update', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      socket.to(roomCode).emit('bat-state-update', data);
    }
  });

  // Relay swing events
  socket.on('swing-start', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      socket.to(roomCode).emit('swing-start', data);
    }
  });

  socket.on('swing-end', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      socket.to(roomCode).emit('swing-end', data);
    }
  });

  // Relay shot contact results
  socket.on('shot-result', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      io.to(roomCode).emit('shot-result', data);
    }
  });

  // Synchronized bowl trigger
  socket.on('duel-trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      io.to(roomCode).emit('desktop-bowl');
    }
  });

  // Rematch request
  socket.on('duel-rematch', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        room.players.playerA.score = 0;
        room.players.playerA.wickets = 0;
        room.players.playerA.balls = 0;
        room.players.playerA.readyState = false;
        
        room.players.playerB.score = 0;
        room.players.playerB.wickets = 0;
        room.players.playerB.balls = 0;
        room.players.playerB.readyState = false;

        room.currentBall = 0;
        room.matchSeed = Math.random().toString(36).substr(2, 9).toUpperCase();
        room.matchState = 'lobby';
        room.duelBallReady = { playerA: false, playerB: false };

        // Legacy states
        room.scores = { host: 0, guest: 0 };
        room.wickets = { host: 0, guest: 0 };
        room.balls = { host: 0, guest: 0 };
        room.ready = { host: false, guest: false };
        room.outcomes = { host: [], guest: [] };

        io.to(roomCode).emit('duel-reset', { matchSeed: room.matchSeed });
        posthog.capture({
          distinctId: socket.id,
          event: 'rematch_requested',
          properties: { room_code: roomCode },
        });
        console.log(`Duel reset/rematch requested in room ${roomCode}`);
      }
    }
  });

  // Relay motion sensor data from Mobile to Desktop
  socket.on('sensor-data', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let playerId = null;
        if (socket.id === room.players.playerA.mobileSocketId) {
          playerId = 'playerA';
        } else if (socket.id === room.players.playerB.mobileSocketId) {
          playerId = 'playerB';
        }

        if (playerId) {
          const desktops = [room.players.playerA.socketId, room.players.playerB.socketId].filter(Boolean);
          desktops.forEach(dId => {
            io.to(dId).emit('bat-motion', { ...data, playerId });
          });
        }
      }
    }
  });

  // Relay calibration trigger from Mobile to Desktop
  socket.on('calibrate', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let playerId = null;
        if (socket.id === room.players.playerA.mobileSocketId) {
          playerId = 'playerA';
        } else if (socket.id === room.players.playerB.mobileSocketId) {
          playerId = 'playerB';
        }

        if (playerId) {
          const desktops = [room.players.playerA.socketId, room.players.playerB.socketId].filter(Boolean);
          desktops.forEach(dId => {
            io.to(dId).emit('bat-calibrate', { playerId });
          });
        }
      }
    }
  });

  // Relay bowl trigger from Mobile to Desktop
  // In DUEL mode: both players must press bowl before the ball is pitched.
  // We track per-player readiness; only bowl when both are ready.
  socket.on('trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        if (room.type === 'duel') {
          // Identify which player pressed bowl
          let playerId = null;
          if (socket.id === room.players.playerA.mobileSocketId) playerId = 'playerA';
          else if (socket.id === room.players.playerB.mobileSocketId) playerId = 'playerB';

          if (!playerId) return;

          // Initialise per-ball ready tracking if needed
          if (!room.duelBallReady) room.duelBallReady = { playerA: false, playerB: false };
          room.duelBallReady[playerId] = true;

          console.log(`[BOWL-READY] ${playerId} ready in room ${roomCode}. State: A=${room.duelBallReady.playerA} B=${room.duelBallReady.playerB}`);

          // Broadcast current ready status so clients can show UI
          io.to(roomCode).emit('duel-bowl-ready-status', {
            playerA: room.duelBallReady.playerA,
            playerB: room.duelBallReady.playerB,
            host: room.duelBallReady.playerA,
            guest: room.duelBallReady.playerB
          });

          // Both ready — bowl!
          if (room.duelBallReady.playerA && room.duelBallReady.playerB) {
            room.duelBallReady = { playerA: false, playerB: false };
            console.log(`[BOWL-READY] Both ready in room ${roomCode} — bowling!`);
            io.to(roomCode).emit('desktop-bowl');
            // Acknowledge both mobile clients that the bowl was accepted
            if (room.players.playerA.mobileSocketId) io.to(room.players.playerA.mobileSocketId).emit('bowl-accepted');
            if (room.players.playerB.mobileSocketId) io.to(room.players.playerB.mobileSocketId).emit('bowl-accepted');
          }
        } else {
          if (socket.id === room.players.playerA.mobileSocketId && room.players.playerA.socketId) {
            io.to(room.players.playerA.socketId).emit('desktop-bowl');
            // Acknowledge the mobile client that the bowl was received
            socket.emit('bowl-accepted');
          }
        }
      }
    }
  });

  // Relay bowler run-up start signal from Mobile to Desktop
  // This lets the desktop begin the bowler animation in sync with the mobile countdown
  socket.on('start-runup', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.players.playerA.mobileSocketId) desktopId = room.players.playerA.socketId;
        else if (socket.id === room.players.playerB.mobileSocketId) desktopId = room.players.playerB.socketId;
        if (desktopId) {
          io.to(desktopId).emit('desktop-startrunup');
        }
      }
    }
  });

  // Relay end-to-end latency ping from Mobile to Desktop
  socket.on('sensor-ping', (timestamp) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let targetDesktopId = null;
        let mobileId = socket.id;

        if (socket.id === room.players.playerA.mobileSocketId) {
          targetDesktopId = room.players.playerA.socketId;
        } else if (socket.id === room.players.playerB.mobileSocketId) {
          targetDesktopId = room.players.playerB.socketId;
        }

        if (targetDesktopId) {
          io.to(targetDesktopId).emit('sensor-ping', { timestamp, mobileSocketId: mobileId });
        }
      }
    }
  });

  // Relay pong back to Mobile from Desktop
  socket.on('sensor-pong', (data) => {
    io.to(data.mobileSocketId).emit('sensor-pong', data.timestamp);
  });

  // Relay final latency report from Mobile to Desktop
  socket.on('latency-report', (latency) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let targetDesktopId = null;
        if (socket.id === room.players.playerA.mobileSocketId) {
          targetDesktopId = room.players.playerA.socketId;
        } else if (socket.id === room.players.playerB.mobileSocketId) {
          targetDesktopId = room.players.playerB.socketId;
        }

        if (targetDesktopId) {
          io.to(targetDesktopId).emit('latency-report', latency);
        }
      }
    }
  });

  // Relay haptic feedback trigger from Desktop to Mobile
  socket.on('haptic-trigger', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let targetMobileId = null;
        if (socket.id === room.players.playerA.socketId) {
          targetMobileId = room.players.playerA.mobileSocketId;
        } else if (socket.id === room.players.playerB.socketId) {
          targetMobileId = room.players.playerB.mobileSocketId;
        }

        if (targetMobileId) {
          io.to(targetMobileId).emit('haptic-trigger', data);
        }
      }
    }
  });

  // Relay WebRTC signaling from Desktop to Mobile or vice-versa
  socket.on('webrtc-signal', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    console.log(`Server webrtc-signal from ${socket.id} in room ${roomCode || 'unknown'}. Has SDP: ${!!data.sdp}, Has Candidate: ${!!data.candidate}`);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const isPlayerA = socket.id === room.players.playerA.socketId || socket.id === room.players.playerA.mobileSocketId;
        const targetSocketId = isPlayerA 
          ? (socket.id === room.players.playerA.socketId ? room.players.playerA.mobileSocketId : room.players.playerA.socketId)
          : (socket.id === room.players.playerB.socketId ? room.players.playerB.mobileSocketId : room.players.playerB.socketId);
        
        console.log(`  Sender is ${isPlayerA ? 'playerA' : 'playerB'}. Target: ${targetSocketId}`);
        if (targetSocketId) {
          io.to(targetSocketId).emit('webrtc-signal', data);
        } else {
          console.warn(`  Warning: WebRTC signal target socket ID not found for room ${roomCode}`);
        }
      }
    } else {
      console.warn(`  Warning: Socket ${socket.id} sent webrtc-signal but is not associated with any active room`);
    }
  });

  // Relay next ball ready event from Desktop to Mobile
  socket.on('next-ball-ready', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.players.playerA.socketId) mobileId = room.players.playerA.mobileSocketId;
        if (socket.id === room.players.playerB.socketId) mobileId = room.players.playerB.mobileSocketId;
        if (mobileId) {
          io.to(mobileId).emit('next-ball-ready', data);
        }
      }
    }
  });

  // Relay transport mode change command from Desktop to Mobile
  socket.on('change-transport', (mode) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    console.log(`Server change-transport from ${socket.id} to ${mode} in room ${roomCode || 'unknown'}`);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.players.playerA.socketId) mobileId = room.players.playerA.mobileSocketId;
        if (socket.id === room.players.playerB.socketId) mobileId = room.players.playerB.mobileSocketId;
        
        if (mobileId) {
          io.to(mobileId).emit('change-transport', mode);
        }
      }
    }
  });

  // Relay view adjustment command from Mobile to Desktop
  socket.on('adjust-view', (direction) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.players.playerA.mobileSocketId) desktopId = room.players.playerA.socketId;
        if (socket.id === room.players.playerB.mobileSocketId) desktopId = room.players.playerB.socketId;
        
        if (desktopId) {
          io.to(desktopId).emit('desktop-adjust-view', direction);
        }
      }
    }
  });

  // Relay direct streaming mode change command from Desktop to Mobile
  socket.on('change-direct-streaming', (enabled) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.players.playerA.socketId) mobileId = room.players.playerA.mobileSocketId;
        if (socket.id === room.players.playerB.socketId) mobileId = room.players.playerB.mobileSocketId;

        if (mobileId) {
          io.to(mobileId).emit('change-direct-streaming', enabled);
        }
      }
    }
  });

  // Relay rates report from Mobile to Desktop
  socket.on('rates-report', (rates) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.players.playerA.mobileSocketId) desktopId = room.players.playerA.socketId;
        if (socket.id === room.players.playerB.mobileSocketId) desktopId = room.players.playerB.socketId;

        if (desktopId) {
          io.to(desktopId).emit('desktop-rates-report', rates);
        }
      }
    }
  });

  // Relay WebRTC diagnostics from Mobile to Desktop
  socket.on('webrtc-diag', (msg) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.players.playerA.mobileSocketId) desktopId = room.players.playerA.socketId;
        if (socket.id === room.players.playerB.mobileSocketId) desktopId = room.players.playerB.socketId;

        if (desktopId) {
          io.to(desktopId).emit('webrtc-diag', msg);
        }
      }
    }
  });

  socket.on('disconnecting', () => {
    // Notify corresponding client of disconnect
    const roomsJoined = Array.from(socket.rooms);
    roomsJoined.forEach(roomCode => {
      const room = rooms[roomCode];
      if (room) {
        if (socket.id === room.players.playerA.socketId) {
          // Player A Desktop disconnected: end the room
          if (room.players.playerA.mobileSocketId) {
            io.to(room.players.playerA.mobileSocketId).emit('desktop-disconnected');
          }
          if (room.players.playerB.mobileSocketId) {
            io.to(room.players.playerB.mobileSocketId).emit('desktop-disconnected');
          }
          if (room.players.playerB.socketId) {
            io.to(room.players.playerB.socketId).emit('error-msg', 'Host ended the session');
          }
          delete rooms[roomCode];
        } else if (socket.id === room.players.playerB.socketId) {
          // Player B Desktop disconnected: revert room to single player
          if (room.players.playerB.mobileSocketId) {
            io.to(room.players.playerB.mobileSocketId).emit('desktop-disconnected');
            room.players.playerB.mobileSocketId = null;
          }
          room.players.playerB.socketId = null;
          room.players.playerB.id = null;
          room.type = 'single';
          
          // Notify Player A desktop
          io.to(room.players.playerA.socketId).emit('guest-desktop-disconnected');
        } else if (socket.id === room.players.playerA.mobileSocketId) {
          // Player A Mobile controller disconnected
          if (room.players.playerA.socketId) {
            io.to(room.players.playerA.socketId).emit('controller-disconnected', { role: 'playerA' });
          }
          room.players.playerA.mobileSocketId = null;
          room.players.playerA.phoneConnected = false;
        } else if (socket.id === room.players.playerB.mobileSocketId) {
          // Player B Mobile controller disconnected
          if (room.players.playerB.socketId) {
            io.to(room.players.playerB.socketId).emit('controller-disconnected', { role: 'playerB' });
          }
          room.players.playerB.mobileSocketId = null;
          room.players.playerB.phoneConnected = false;
        }
      }
    });
  });

  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

app.get('/health', (req, res) => {
  res.send({ status: 'ok' });
});

// Serve React client app static build files in production
if (isProd) {
  app.get('/', (req, res) => {
    res.redirect('/cricket.html');
  });
  app.get('/sports', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/sports.html'));
  });
  app.use(express.static(path.join(__dirname, '../client/dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
}

process.on('uncaughtException', (err) => {
  posthog.captureException(err);
});

process.on('SIGINT', async () => {
  await posthog.shutdown();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await posthog.shutdown();
  process.exit(0);
});

server.listen(PORT, '0.0.0.0', () => {
  const protocol = isProd ? 'http' : 'https';
  const displayHost = isProd ? 'localhost' : (LOCAL_IP || 'localhost');
  console.log(`-----------------------------------------------------`);
  console.log(`Socket.IO Server running in ${isProd ? 'production' : 'development'} mode`);
  console.log(`Server URL: ${protocol}://${displayHost}:${PORT}`);
  console.log(`Health check: ${protocol}://${displayHost}:${PORT}/health`);
  console.log(`-----------------------------------------------------`);
});
