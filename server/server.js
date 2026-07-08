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

const fs = require('fs');
const logFile = path.join(__dirname, '../server_debug.log');
// Truncate on server start
try { fs.writeFileSync(logFile, `=== SERVER START ${new Date().toISOString()} ===\n`); } catch(e) {}

const originalLog = console.log;
const originalWarn = console.warn;
console.log = (...args) => {
  originalLog(...args);
  try { fs.appendFileSync(logFile, `[LOG] ${args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')}\n`); } catch(e) {}
};
console.warn = (...args) => {
  originalWarn(...args);
  try { fs.appendFileSync(logFile, `[WARN] ${args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')}\n`); } catch(e) {}
};

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3001;

// Toggle to enable/disable verbose client-side debug log printing in the server console.
const ENABLE_VERBOSE_CLIENT_LOGS = false;
const ENABLE_VERBOSE_LOGS = false;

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
    if (!origin) return callback(null, true);
    
    // 1. Allow origins specified in CLIENT_URL environment variable or default production domains
    const allowedOrigins = [...clientOrigins, ...defaultProdOrigins];
    if (allowedOrigins.some(o => o === origin || o === origin + '/')) {
      return callback(null, true);
    }

    // 2. Allow Vercel preview/production domains for this project
    const vercelRegex = /^https:\/\/cricket-simulator(?:-[a-z0-9-]+)?\.vercel\.app$/;
    if (vercelRegex.test(origin)) {
      return callback(null, true);
    }

    // 3. Allow local subnets / localhost only in development mode
    if (!isProd) {
      const localRegex = /^https?:\/\/(?:localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+)(?::\d+)?$/;
      if (localRegex.test(origin)) {
        return callback(null, true);
      }
    }

    return callback(null, false);
  },
  credentials: true
};

const rateLimit = require('express-rate-limit');

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 600, // Limit each IP to 600 requests per windowMs
  skip: (req) => req.method === 'GET' && /\.(js|css|map|png|jpg|jpeg|gif|svg|ico|webp|mp3|mp4|woff2?|ttf)$/i.test(req.path),
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

const app = express();
app.use(cors(corsOptions));
app.use(limiter);

let server;

if (isProd) {
  const http = require('http');
  server = http.createServer(app);
} else {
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
        if (iface.address.startsWith('192.168.1.') || iface.address.startsWith('192.168.0.')) {
          return iface.address;
        }
        fallback = iface.address;
      }
    }
  }
  return fallback;
}

const LOCAL_IP = isProd ? null : getLocalIP();
const io = socketIo(server, {
  cors: corsOptions
});

// Rooms dictionary to track connections
const rooms = {};

// Helper to broadcast room status to both desktops in a duel
function broadcastRoomState(roomCode) {
  const room = rooms[roomCode];
  console.log(`[SERVER] broadcastRoomState called for roomCode=${roomCode}. Room found: ${!!room}`);
  if (room) {
    const state = {
      matchState: room.matchState,
      matchLength: room.matchLength,
      duelCode: room.duelCode || null,
      slot1: {
        desktopConnected: !!room.slot1.desktopSocketId,
        phoneConnected: room.slot1.controlMode === 'mouse' || !!room.slot1.phoneSocketId,
        ready: room.slot1.ready,
        score: room.slot1.score,
        wickets: room.slot1.wickets,
        balls: room.slot1.balls,
        playerName: room.slot1.playerName || 'GUEST',
        controlMode: room.slot1.controlMode || 'phone'
      },
      slot2: {
        desktopConnected: !!room.slot2.desktopSocketId,
        phoneConnected: room.slot2.controlMode === 'mouse' || !!room.slot2.phoneSocketId,
        ready: room.slot2.ready,
        score: room.slot2.score,
        wickets: room.slot2.wickets,
        balls: room.slot2.balls,
        playerName: room.slot2.playerName || 'GUEST',
        controlMode: room.slot2.controlMode || 'phone'
      },
      slot1PlayAgain: room.slot1PlayAgain || false,
      slot2PlayAgain: room.slot2PlayAgain || false
    };
    if (ENABLE_VERBOSE_LOGS) {
      console.log(`[SERVER] broadcastRoomState called for roomCode=${roomCode}. Room found: ${!!room}`);
      console.log(
        "[ROOM STATE SERVER]",
        roomCode,
        JSON.stringify(state, null, 2)
      );
    }
    io.to(roomCode).emit('room-state', state);
  }
}

function generateDuelCode(room) {
  if (room && !room.duelCode) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code;
    do {
      code = '';
      for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
    } while (Object.values(rooms).some(r => r.duelCode === code));
    room.duelCode = code;
    console.log(`Generated alphabetic duelCode ${code} for room ${room.roomId}`);
  }
}

function getPairedSocket(room, socketId) {
  if (!room) return null;

  if (socketId === room.slot1.desktopSocketId) {
    return {
      slot: 'slot1',
      sourceType: 'desktop',
      targetType: 'phone',
      sourceSocketId: socketId,
      targetSocketId: room.slot1.phoneSocketId
    };
  }

  if (socketId === room.slot1.phoneSocketId) {
    return {
      slot: 'slot1',
      sourceType: 'phone',
      targetType: 'desktop',
      sourceSocketId: socketId,
      targetSocketId: room.slot1.desktopSocketId
    };
  }

  if (socketId === room.slot2.desktopSocketId) {
    return {
      slot: 'slot2',
      sourceType: 'desktop',
      targetType: 'phone',
      sourceSocketId: socketId,
      targetSocketId: room.slot2.phoneSocketId
    };
  }

  if (socketId === room.slot2.phoneSocketId) {
    return {
      slot: 'slot2',
      sourceType: 'phone',
      targetType: 'desktop',
      sourceSocketId: socketId,
      targetSocketId: room.slot2.desktopSocketId
    };
  }

  return null;
}

// Periodic cleanup task to prune rooms that are inactive (no activity for > 1 hour)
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

  const leaveRoomWithCleanup = (sock, r) => {
    if (rooms[r]) {
      if (rooms[r].slot1 && rooms[r].slot1.desktopSocketId === sock.id) {
        rooms[r].slot1.desktopSocketId = null;
        if (rooms[r].slot1.phoneSocketId) {
          io.to(rooms[r].slot1.phoneSocketId).emit('desktop-disconnected');
        }
      }
      if (rooms[r].slot2 && rooms[r].slot2.desktopSocketId === sock.id) {
        rooms[r].slot2.desktopSocketId = null;
        if (rooms[r].slot2.phoneSocketId) {
          io.to(rooms[r].slot2.phoneSocketId).emit('desktop-disconnected');
        }
      }
    }
    sock.leave(r);
  };

  // Create room (Desktop Host)
  socket.on('create-room', (data = {}) => {
    console.log(`\n--- [SERVER] CREATE-ROOM INITIATED by socket: ${socket.id} ---`);
    console.log(`[SERVER] Current rooms for socket:`, Array.from(socket.rooms));
    let playerName = 'GUEST';
    if (data && data.playerName) playerName = data.playerName;
    let roomCode;
    do {
      roomCode = Math.floor(1000 + Math.random() * 9000).toString();
    } while (rooms[roomCode]);

    rooms[roomCode] = {
      roomId: roomCode,
      type: 'single',
      matchState: 'lobby',
      lastActivity: Date.now(),
      matchLength: 6,
      matchSeed: Math.random().toString(36).substr(2, 9).toUpperCase(),
      currentBall: 0,
      slot1: {
        desktopSocketId: socket.id,
        phoneSocketId: null,
        ready: false,
        score: 0,
        wickets: 0,
        balls: 0,
        playerName: playerName,
        controlMode: 'phone'
      },
      slot2: {
        desktopSocketId: null,
        phoneSocketId: null,
        ready: false,
        score: 0,
        wickets: 0,
        balls: 0,
        playerName: 'GUEST',
        controlMode: 'phone'
      },
      outcomes: { slot1: {}, slot2: {} },
      lastBallOutcomes: { slot1: null, slot2: null }
    };

    Array.from(socket.rooms).forEach(r => {
      if (r !== socket.id && /^\d{4}$/.test(r)) {
        console.log(`[SERVER] Cleaning up leftover room: ${r}`);
        leaveRoomWithCleanup(socket, r);
      }
    });
    socket.join(roomCode);
    console.log(`[SERVER] Desktop ${socket.id} joined new room ${roomCode}`);
    
    socket.emit('room-created', { roomCode, localIp: LOCAL_IP, port: PORT });
    console.log(`[SERVER] Emitted room-created to Desktop ${socket.id}`);
    
    posthog.capture({
      distinctId: socket.id,
      event: 'room_created',
      properties: { room_code: roomCode, match_length: rooms[roomCode].matchLength },
    });
    console.log(`--- [SERVER] CREATE-ROOM COMPLETE for ${roomCode} ---\n`);
  });

  // Join room (Mobile)
  socket.on('join-room', (roomCode, requestedRole) => {
    console.log(`\n--- [SERVER] MOBILE JOIN-ROOM INITIATED ---`);
    console.log(`[SERVER] Mobile ${socket.id} requested to join room: ${roomCode} with role: ${requestedRole}`);
    
    // Resolve 4-letter alphabetic duelCode to the actual numeric room code if applicable
    let resolvedRoomCode = roomCode;
    if (roomCode && isNaN(roomCode)) {
      const match = Object.keys(rooms).find(key => rooms[key].duelCode === roomCode.toUpperCase());
      if (match) {
        resolvedRoomCode = match;
        console.log(`Mobile resolved alphabetic room code ${roomCode} to numeric room ${resolvedRoomCode}`);
      }
    }
    roomCode = resolvedRoomCode;

    const room = rooms[roomCode];
    if (room) {
      room.lastActivity = Date.now();
      
      if (ENABLE_VERBOSE_LOGS) {
        console.log(
          "[PHONE ASSIGNMENT ATTEMPT]",
          {
            roomCode,
            slot1Phone: !!room.slot1.phoneSocketId,
            slot2Phone: !!room.slot2.phoneSocketId
          }
        );
      }
      // Slot assignment logic
      let targetSlot = 'slot1';
      let targetRole = 'playerA';
      
      if (room.type === 'single') {
        // Single player mode: Always overwrite slot1 to prevent dead sockets from blocking connection
        if (room.slot1.phoneSocketId && room.slot1.phoneSocketId !== socket.id) {
          console.log(`[SERVER] Single player mode: overwriting dead phone socket ${room.slot1.phoneSocketId} with new phone ${socket.id}`);
          const oldPhoneSocket = io.sockets.sockets.get(room.slot1.phoneSocketId);
          if (oldPhoneSocket) {
            oldPhoneSocket.emit('error-msg', 'Another device connected');
            oldPhoneSocket.disconnect();
          }
        }
      } else {
        // Duel mode: Use requestedRole if provided to overwrite the specific slot
        if (requestedRole === 'host' || requestedRole === 'playerA') {
          targetSlot = 'slot1';
          targetRole = 'playerA';
        } else if (requestedRole === 'guest' || requestedRole === 'playerB') {
          targetSlot = 'slot2';
          targetRole = 'playerB';
        } else {
          // Fallback to auto slot assignment
          if (room.slot1.phoneSocketId && room.slot1.phoneSocketId !== socket.id) {
            if (room.slot2.phoneSocketId && room.slot2.phoneSocketId !== socket.id) {
              socket.emit('error-msg', 'Room is full');
              console.log(`[SERVER] Room ${roomCode} is full. Rejecting mobile ${socket.id}`);
              return;
            }
            targetSlot = 'slot2';
            targetRole = 'playerB';
          }
        }
        
        // Overwrite the specific target slot if it's already occupied by a different socket
        if (room[targetSlot].phoneSocketId && room[targetSlot].phoneSocketId !== socket.id) {
          console.log(`[SERVER] Duel mode: overwriting dead phone socket ${room[targetSlot].phoneSocketId} for slot ${targetSlot} with new phone ${socket.id}`);
          const oldPhoneSocket = io.sockets.sockets.get(room[targetSlot].phoneSocketId);
          if (oldPhoneSocket) {
            oldPhoneSocket.emit('error-msg', 'Another device connected');
            oldPhoneSocket.disconnect();
          }
        }
      }

      room[targetSlot].phoneSocketId = socket.id;
      if (ENABLE_VERBOSE_LOGS) {
        console.log(
          "[PHONE ASSIGNED]",
          {
            roomCode,
            assignedSlot: targetSlot,
            socketId: socket.id
          }
        );
      }
      Array.from(socket.rooms).forEach(r => {
        if (r !== socket.id && /^\d{4}$/.test(r)) leaveRoomWithCleanup(socket, r);
      });
      socket.join(roomCode);

      // Resolve the matched desktop's local IP
      const desktopSocketId = room[targetSlot].desktopSocketId;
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
      // Emit role-changed event to phone for backwards compatibility
      socket.emit('role-changed', { role: targetRole, roomCode, desktopIp });
      posthog.capture({
        distinctId: socket.id,
        event: 'mobile_controller_connected',
        properties: { room_code: roomCode, slot: targetSlot },
      });

      // Notify desktop
      if (desktopSocketId) {
        console.log(`[SERVER] desktopSocketId found: ${desktopSocketId}. Emitting 'controller-connected' to desktop...`);
        io.to(desktopSocketId).emit('controller-connected', { role: targetRole });
        console.log(`[SERVER] Emitted 'controller-connected' to ${desktopSocketId}`);
      } else {
        console.log(`[SERVER] WARNING: No desktopSocketId found in room ${roomCode} for targetSlot ${targetSlot}! Desktop will NOT be notified.`);
      }
      console.log(`[SERVER] Mobile ${socket.id} successfully joined room ${roomCode} as ${targetSlot} (${targetRole}) with desktopIp ${desktopIp}`);
      console.log(`--- [SERVER] MOBILE JOIN-ROOM COMPLETE ---\n`);
      
      broadcastRoomState(roomCode);
    } else {
      socket.emit('error-msg', 'Room not found');
      console.log(`[SERVER] Room not found for mobile: ${roomCode}`);
    }
  });

  // Join room (Desktop Guest)
  socket.on('join-room-desktop', (data) => {
    let roomCode;
    let playerName = 'GUEST';
    if (data && typeof data === 'object') {
      roomCode = data.roomCode;
      playerName = data.playerName || 'GUEST';
    } else {
      roomCode = data;
    }
    console.log(`Desktop Guest join room request for: ${roomCode} from ${socket.id}`);
    
    // Resolve 4-letter alphabetic duelCode to the actual numeric room code if applicable
    let resolvedRoomCode = roomCode;
    if (roomCode && isNaN(roomCode)) {
      const match = Object.keys(rooms).find(key => rooms[key].duelCode === roomCode.toUpperCase());
      if (match) {
        resolvedRoomCode = match;
        console.log(`Resolved alphabetic room code ${roomCode} to numeric room ${resolvedRoomCode}`);
      }
    }
    roomCode = resolvedRoomCode;
    const room = rooms[roomCode];
    if (room) {
      if (room.slot2.desktopSocketId && room.slot2.desktopSocketId !== socket.id) {
        socket.emit('error-msg', 'Lobby is full');
        return;
      }
      room.lastActivity = Date.now();
      room.slot2.desktopSocketId = socket.id;
      room.slot2.playerName = playerName;
      room.slot2.controlMode = 'phone';
      room.type = 'duel';
      generateDuelCode(room);
      Array.from(socket.rooms).forEach(r => {
        if (r !== socket.id && /^\d{4}$/.test(r)) leaveRoomWithCleanup(socket, r);
      });
      socket.join(roomCode);
      socket.emit('joined-desktop-successfully', { roomCode: room.roomId, matchLength: room.matchLength, slot: 2, role: 'guest' });
      posthog.capture({
        distinctId: socket.id,
        event: 'room_joined_desktop',
        properties: { room_code: roomCode },
      });

      const pAId = room.slot1.desktopSocketId;
      if (pAId) {
        io.to(pAId).emit('guest-desktop-connected', { guestSocketId: socket.id });
      }

      // Auto-migrate phone logic from guest's temporary room (if it was paired)
      let oldRoomCode = null;
      for (const [code, r] of Object.entries(rooms)) {
        if (code !== roomCode && r.slot1 && r.slot1.desktopSocketId === socket.id) {
          oldRoomCode = code;
          break;
        }
      }

      if (oldRoomCode) {
        const oldRoom = rooms[oldRoomCode];
        if (oldRoom && oldRoom.slot1.phoneSocketId) {
          const mobileSocket = io.sockets.sockets.get(oldRoom.slot1.phoneSocketId);
          if (mobileSocket) {
            mobileSocket.leave(oldRoomCode);
            Array.from(mobileSocket.rooms).forEach(r => {
              if (r !== mobileSocket.id && /^\d{4}$/.test(r)) mobileSocket.leave(r);
            });
            mobileSocket.join(roomCode);
            room.slot2.phoneSocketId = oldRoom.slot1.phoneSocketId;

            const desktopSocket = io.sockets.sockets.get(room.slot2.desktopSocketId);
            let desktopIp = 'localhost';
            if (desktopSocket) {
              const addr = desktopSocket.handshake.address;
              desktopIp = addr.includes('::ffff:') ? addr.split('::ffff:')[1] : addr;
              if (desktopIp === '127.0.0.1' || desktopIp === '::1' || desktopIp === 'localhost') {
                desktopIp = LOCAL_IP;
              }
            }

            mobileSocket.emit('role-changed', { role: 'playerB', roomCode, desktopIp });
          }
        }
        delete rooms[oldRoomCode];
      }

      broadcastRoomState(roomCode);
    } else {
      socket.emit('error-msg', 'Room not found');
    }
  });

  // Rejoin room (Desktop)
  socket.on('rejoin-room-desktop', ({ roomCode, role }) => {
    let room = rooms[roomCode];
    if (!room && role === 'host') {
      console.log(`[SERVER] Re-creating missing room ${roomCode} for reconnecting host ${socket.id}`);
      rooms[roomCode] = {
        roomId: roomCode,
        type: 'single',
        matchState: 'lobby',
        lastActivity: Date.now(),
        matchLength: 6,
        matchSeed: Math.random().toString(36).substr(2, 9).toUpperCase(),
        currentBall: 0,
        slot1: {
          desktopSocketId: socket.id,
          phoneSocketId: null,
          ready: false,
          score: 0,
          wickets: 0,
          balls: 0,
          playerName: 'GUEST',
          controlMode: 'phone'
        },
        slot2: {
          desktopSocketId: null,
          phoneSocketId: null,
          ready: false,
          score: 0,
          wickets: 0,
          balls: 0,
          playerName: 'GUEST',
          controlMode: 'phone'
        },
        outcomes: { slot1: {}, slot2: {} },
        lastBallOutcomes: { slot1: null, slot2: null }
      };
      room = rooms[roomCode];
    }

    if (room) {
      let slotKey = 'slot1';
      if (role === 'guest' || role === 'playerB') {
        slotKey = 'slot2';
      }
      room[slotKey].desktopSocketId = socket.id;
      Array.from(socket.rooms).forEach(r => {
        if (r !== socket.id && /^\d{4}$/.test(r)) leaveRoomWithCleanup(socket, r);
      });
      socket.join(roomCode);
      socket.emit('joined-desktop-successfully', { roomCode: room.roomId, matchLength: room.matchLength, slot: slotKey === 'slot1' ? 1 : 2, role: slotKey === 'slot1' ? 'host' : 'guest' });
      broadcastRoomState(roomCode);
    }
  });

  // Update Player Name
  socket.on('update-name', ({ roomCode, slot, playerName }) => {
    const room = rooms[roomCode];
    if (room) {
      const slotKey = slot === 1 ? 'slot1' : 'slot2';
      room[slotKey].playerName = playerName;
      broadcastRoomState(roomCode);
    }
  });

  // Change Control Mode
  socket.on('change-control-mode', ({ roomCode, slot, controlMode }) => {
    const room = rooms[roomCode];
    if (room) {
      const slotKey = slot === 1 ? 'slot1' : 'slot2';
      room[slotKey].controlMode = controlMode;
      broadcastRoomState(roomCode);
    }
  });

  // Initialize Duel settings
  socket.on('duel-init', ({ roomCode: clientRoomCode, matchLength }) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      let room = rooms[roomCode];
      if (!room) {
        console.log(`[SERVER] Creating missing room ${roomCode} during duel-init for socket ${socket.id}`);
        rooms[roomCode] = {
          roomId: roomCode,
          type: 'duel',
          matchState: 'lobby',
          lastActivity: Date.now(),
          matchLength: matchLength || 6,
          matchSeed: Math.random().toString(36).substr(2, 9).toUpperCase(),
          currentBall: 0,
          slot1: {
            desktopSocketId: socket.id,
            phoneSocketId: null,
            ready: false,
            score: 0,
            wickets: 0,
            balls: 0,
            playerName: 'GUEST',
            controlMode: 'phone'
          },
          slot2: {
            desktopSocketId: null,
            phoneSocketId: null,
            ready: false,
            score: 0,
            wickets: 0,
            balls: 0,
            playerName: 'GUEST',
            controlMode: 'phone'
          },
          outcomes: { slot1: {}, slot2: {} },
          lastBallOutcomes: { slot1: null, slot2: null }
        };
        room = rooms[roomCode];
        Array.from(socket.rooms).forEach(r => {
          if (r !== socket.id && /^\d{4}$/.test(r)) leaveRoomWithCleanup(socket, r);
        });
        socket.join(roomCode);
      } else {
        room.type = 'duel';
        room.matchLength = matchLength;
      }
      
      generateDuelCode(room);
      
      room.matchSeed = Math.random().toString(36).substr(2, 9).toUpperCase();
      io.to(roomCode).emit('duel-initialized', { matchLength, matchSeed: room.matchSeed });
      broadcastRoomState(roomCode);
    }
  });

  // Duel Ready Status
  socket.on('duel-ready', ({ roomCode: clientRoomCode, role, ready }) => {
    if (ENABLE_VERBOSE_LOGS) {
      console.log(`[SERVER] Received duel-ready event: role=${role}, roomCode=${clientRoomCode}, ready=${ready} from socket=${socket.id}`);
    }
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const isReady = (ready !== undefined) ? ready : true;
        let slotKey = 'slot1';
        if (socket.id === room.slot2.desktopSocketId || role === 'guest' || role === 'playerB') {
          slotKey = 'slot2';
        }
        if (ENABLE_VERBOSE_LOGS) {
          console.log(
            "[READY RECEIVED]",
            {
              roomCode,
              slot: slotKey,
              ready: isReady
            }
          );
        }
        room[slotKey].ready = isReady;
        if (ENABLE_VERBOSE_LOGS) {
          console.log(
            "[READY STORED]",
            {
              slot1Ready: room.slot1.ready,
              slot2Ready: room.slot2.ready
            }
          );
          console.log(`[SERVER] Updated readiness for ${slotKey}: ready=${isReady}. Broadcasting status.`);
        }
        broadcastRoomState(roomCode);
      }
    }
  });

  // Duel Start Trigger (Host confirms start)
  socket.on('duel-start-trigger', (data) => {
    const clientRoomCode = data?.roomCode;
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const slot1PhoneValid = room.slot1.controlMode === 'mouse' || room.slot1.phoneSocketId;
        const slot2PhoneValid = room.slot2.controlMode === 'mouse' || room.slot2.phoneSocketId;
        const canStart = room.slot1.ready && room.slot2.ready;
                         
        if (canStart) {
          // Reset gameplay scores, wickets, balls, and finished flags on match start
          room.slot1.score = 0;
          room.slot1.wickets = 0;
          room.slot1.balls = 0;

          room.slot2.score = 0;
          room.slot2.wickets = 0;
          room.slot2.balls = 0;

          room.outcomes = { slot1: {}, slot2: {} };
          room.lastBallOutcomes = { slot1: null, slot2: null };
          room.currentBall = 0;
          room.matchFinished = false;

          room.matchState = 'playing';
          const deliverySeed = Math.random().toString(36).substr(2, 9).toUpperCase();
          const startTimestamp = Date.now() + 3500;
          
          console.log(`[SERVER START] Starting match in room ${roomCode}. Match length (balls) = ${room.matchLength}`);

          io.to(roomCode).emit('duel-start', {
            deliverySeed,
            startTimestamp,
            currentBall: 0
          });
          broadcastRoomState(roomCode);
        } else {
          socket.emit('error-msg', 'Cannot start match: both players and phones must be connected and ready');
        }
      }
    }
  });

  // Duel Play Again Trigger
  socket.on('duel-play-again', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let slotKey = 'slot1';
        if (socket.id === room.slot2.desktopSocketId || socket.id === room.slot2.phoneSocketId) {
          slotKey = 'slot2';
        } else if (socket.id === room.slot1.desktopSocketId || socket.id === room.slot1.phoneSocketId) {
          slotKey = 'slot1';
        }

        if (slotKey === 'slot1') {
          room.slot1PlayAgain = true;
        } else {
          room.slot2PlayAgain = true;
        }

        console.log(`[PLAY AGAIN] Slot ${slotKey} clicked Play Again in roomCode=${roomCode}. States: slot1PlayAgain=${room.slot1PlayAgain}, slot2PlayAgain=${room.slot2PlayAgain}`);
        broadcastRoomState(roomCode);

        if (room.slot1PlayAgain && room.slot2PlayAgain) {
          // Reset gameplay scores, wickets, and outcomes
          room.slot1.score = 0;
          room.slot1.wickets = 0;
          room.slot1.balls = 0;
          room.slot1.ready = true; // Retain ready states

          room.slot2.score = 0;
          room.slot2.wickets = 0;
          room.slot2.balls = 0;
          room.slot2.ready = true; // Retain ready states

          room.outcomes = { slot1: {}, slot2: {} };
          room.lastBallOutcomes = { slot1: null, slot2: null };
          room.currentBall = 0;
          room.matchFinished = false;
          room.slot1PlayAgain = false;
          room.slot2PlayAgain = false;
          room.matchState = 'lobby'; // Return to lobby

          // Generate new seed
          room.matchSeed = Math.random().toString(36).substr(2, 9).toUpperCase();

          console.log(`[PLAY AGAIN] Both slots ready. Returning to lobby. New seed: ${room.matchSeed}`);
          io.to(roomCode).emit('duel-return-lobby', { matchSeed: room.matchSeed });
          broadcastRoomState(roomCode);
        }
      }
    }
  });

  // Duel Exit Trigger
  socket.on('duel-exit', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        console.log(`[DUEL EXIT] Socket ${socket.id} requested exit. Notifying opponent.`);
        
        // Mark player disconnected in room slots and reset ready status
        // Match both desktop and phone socket IDs
        if (socket.id === room.slot1.desktopSocketId || socket.id === room.slot1.phoneSocketId) {
          room.slot1.desktopSocketId = socket.id === room.slot1.desktopSocketId ? null : room.slot1.desktopSocketId;
          room.slot1.phoneSocketId = socket.id === room.slot1.phoneSocketId ? null : room.slot1.phoneSocketId;
          room.slot1.ready = false;
          socket.to(roomCode).emit('opponent-disconnected');
        } else if (socket.id === room.slot2.desktopSocketId || socket.id === room.slot2.phoneSocketId) {
          room.slot2.desktopSocketId = socket.id === room.slot2.desktopSocketId ? null : room.slot2.desktopSocketId;
          room.slot2.phoneSocketId = socket.id === room.slot2.phoneSocketId ? null : room.slot2.phoneSocketId;
          room.slot2.ready = false;
          socket.to(roomCode).emit('opponent-disconnected');
        }

        // Only delete the room if both desktops have disconnected/left
        if (!room.slot1.desktopSocketId && !room.slot2.desktopSocketId) {
          console.log(`[DUEL EXIT] Both slots disconnected/left. Deleting room: ${roomCode}`);
          delete rooms[roomCode];
        } else {
          broadcastRoomState(roomCode);
        }
      }
    }
  });

  // Fetch current duel status
  socket.on('duel-get-status', (clientRoomCode) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      broadcastRoomState(roomCode);
    }
  });

  // Track score & ball outcome
  socket.on('duel-ball-outcome', ({ roomCode: clientRoomCode, role, runs, wicketsCount, wicket, ballIndex, outcomeMsg, outcomeType, dismissalType, catchFielderId, catchPosition }) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let slotKey = 'slot1';
        if (socket.id === room.slot2.desktopSocketId || role === 'guest' || role === 'playerB') {
          slotKey = 'slot2';
        }
        
        const p = room[slotKey];
        if (!p) return;

        if (!room.outcomes) {
          room.outcomes = { slot1: {}, slot2: {} };
        }
        if (!room.outcomes.slot1) room.outcomes.slot1 = {};
        if (!room.outcomes.slot2) room.outcomes.slot2 = {};

        if (!room.lastBallOutcomes) {
          room.lastBallOutcomes = { slot1: null, slot2: null };
        }

        // Validation: Prevent duplicate submissions and out-of-order packets
        if (room.outcomes[slotKey][ballIndex] !== undefined || ballIndex !== p.balls) {
          console.log(`[SERVER] Ignoring duplicate or out-of-order outcome for slotKey=${slotKey}, ballIndex=${ballIndex}. Current balls=${p.balls}`);
          return;
        }

        const numericRuns = typeof runs === 'number' ? runs : 0;
        p.score += numericRuns;
        
        let newWickets = 0;
        if (wicket) {
          newWickets = 1;
        } else if (wicketsCount) {
          newWickets = wicketsCount;
        }
        
        p.wickets += newWickets;
        if (newWickets > 0) {
          p.score -= 3 * newWickets;
        }
        p.score = Math.max(0, p.score);
        p.balls = ballIndex + 1;

        room.outcomes[slotKey][ballIndex] = { runs, wicketsCount, outcomeMsg };

        room.lastBallOutcomes[slotKey] = {
          playerSlot: slotKey,
          runs,
          wicket,
          outcomeType,
          dismissalType,
          catchFielderId,
          catchPosition,
          ballIndex
        };

        const scores = {
          playerA: room.slot1.score,
          playerB: room.slot2.score,
          host: room.slot1.score,
          guest: room.slot2.score
        };
        const wickets = {
          playerA: room.slot1.wickets,
          playerB: room.slot2.wickets,
          host: room.slot1.wickets,
          guest: room.slot2.wickets
        };
        const balls = {
          playerA: room.slot1.balls,
          playerB: room.slot2.balls,
          host: room.slot1.balls,
          guest: room.slot2.balls
        };

        io.to(roomCode).emit('duel-score-update', {
          scores,
          wickets,
          balls,
          lastOutcome: { role: slotKey === 'slot1' ? 'playerA' : 'playerB', runs, outcomeMsg },
          lastBallOutcomes: room.lastBallOutcomes
        });

        const matchLimit = room.matchLength || 6;
        if (!room.matchFinished && room.slot1.balls >= matchLimit && room.slot2.balls >= matchLimit) {
          room.matchFinished = true;
          let winner = 'draw';
          if (room.slot1.score > room.slot2.score) {
            winner = 'slot1';
          } else if (room.slot2.score > room.slot1.score) {
            winner = 'slot2';
          } else {
            // Tie-breaker: whoever has more wickets should lose! (fewer wickets wins)
            if (room.slot1.wickets < room.slot2.wickets) {
              winner = 'slot1';
            } else if (room.slot2.wickets < room.slot1.wickets) {
              winner = 'slot2';
            } else {
              winner = 'draw';
            }
          }

          console.log(`[DUEL END] Match complete in room ${roomCode}. Slot1=${room.slot1.score}/${room.slot1.wickets}, Slot2=${room.slot2.score}/${room.slot2.wickets}. Winner=${winner}`);
          io.to(roomCode).emit('duel-match-finished', {
            slot1: {
              score: room.slot1.score,
              wickets: room.slot1.wickets
            },
            slot2: {
              score: room.slot2.score,
              wickets: room.slot2.wickets
            },
            winner
          });
        }

        if (!room.matchFinished && room.outcomes.slot1[ballIndex] !== undefined && room.outcomes.slot2[ballIndex] !== undefined) {
          io.to(roomCode).emit('duel-next-ball', { nextBallIndex: ballIndex + 1 });
        }
        broadcastRoomState(roomCode);
      }
    }
  });

  // Relay opponent replica state
  socket.on('bat-state-update', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      socket.to(roomCode).emit('bat-state-update', data);
    }
  });

  // Relay shot contact results
  socket.on('shot-result', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      socket.to(roomCode).emit('shot-result', data);
    }
  });

  // Desktop-to-Desktop signaling relay
  socket.on('desktop-webrtc-signal', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let targetSocketId = null;
        if (socket.id === room.slot1.desktopSocketId) {
          targetSocketId = room.slot2.desktopSocketId;
        } else if (socket.id === room.slot2.desktopSocketId) {
          targetSocketId = room.slot1.desktopSocketId;
        }
        if (targetSocketId) {
          io.to(targetSocketId).emit('desktop-webrtc-signal', data);
        }
      }
    }
  });

  // Desktop-to-Desktop fallback data channel relay
  socket.on('desktop-relay', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let targetSocketId = null;
        if (socket.id === room.slot1.desktopSocketId) {
          targetSocketId = room.slot2.desktopSocketId;
        } else if (socket.id === room.slot2.desktopSocketId) {
          targetSocketId = room.slot1.desktopSocketId;
        }
        if (targetSocketId) {
          io.to(targetSocketId).emit('desktop-relay', data);
        }
      }
    }
  });

  // Synchronized duel bowl trigger
  socket.on('duel-trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.type === 'duel') {
        console.log(`[SERVER] Ignoring duel-trigger-bowl in duel mode room ${roomCode}`);
        return;
      }
      io.to(roomCode).emit('desktop-bowl');
    }
  });

  // Rematch request
  socket.on('duel-rematch', (data) => {
    const clientRoomCode = data?.roomCode;
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = clientRoomCode || roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        room.slot1.score = 0;
        room.slot1.wickets = 0;
        room.slot1.balls = 0;
        room.slot1.ready = true; // Retain ready states
        
        room.slot2.score = 0;
        room.slot2.wickets = 0;
        room.slot2.balls = 0;
        room.slot2.ready = true; // Retain ready states

        room.currentBall = 0;
        room.matchSeed = Math.random().toString(36).substr(2, 9).toUpperCase();
        room.matchState = 'lobby';
        room.outcomes = { slot1: {}, slot2: {} };

        io.to(roomCode).emit('duel-reset', { matchSeed: room.matchSeed });
        broadcastRoomState(roomCode);
      }
    }
  });

  // Next ball ready event
  socket.on('next-ball-ready', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.slot1.desktopSocketId) mobileId = room.slot1.phoneSocketId;
        if (socket.id === room.slot2.desktopSocketId) mobileId = room.slot2.phoneSocketId;
        if (mobileId) {
          io.to(mobileId).emit('next-ball-ready', data);
        }
      }
    }
  });

  // Relay transport mode command
  socket.on('change-transport', (mode) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.slot1.desktopSocketId) mobileId = room.slot1.phoneSocketId;
        if (socket.id === room.slot2.desktopSocketId) mobileId = room.slot2.phoneSocketId;
        if (mobileId) {
          io.to(mobileId).emit('change-transport', mode);
        }
      }
    }
  });

  // Relay autobowl sync
  socket.on('sync-autobowl', (enabled) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let peerId = null;
        if (socket.id === room.slot1.desktopSocketId) peerId = room.slot1.phoneSocketId;
        else if (socket.id === room.slot1.phoneSocketId) peerId = room.slot1.desktopSocketId;
        else if (socket.id === room.slot2.desktopSocketId) peerId = room.slot2.phoneSocketId;
        else if (socket.id === room.slot2.phoneSocketId) peerId = room.slot2.desktopSocketId;
        
        if (peerId) {
          io.to(peerId).emit('sync-autobowl', enabled);
        }
      }
    }
  });

  // Relay view adjustment command
  socket.on('adjust-view', (direction) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.slot1.phoneSocketId) desktopId = room.slot1.desktopSocketId;
        if (socket.id === room.slot2.phoneSocketId) desktopId = room.slot2.desktopSocketId;
        if (desktopId) {
          io.to(desktopId).emit('desktop-adjust-view', direction);
        }
      }
    }
  });

  // Relay direct streaming command
  socket.on('change-direct-streaming', (enabled) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let mobileId = null;
        if (socket.id === room.slot1.desktopSocketId) mobileId = room.slot1.phoneSocketId;
        if (socket.id === room.slot2.desktopSocketId) mobileId = room.slot2.phoneSocketId;
        if (mobileId) {
          io.to(mobileId).emit('change-direct-streaming', enabled);
        }
      }
    }
  });

  // Relay rates report
  socket.on('rates-report', (rates) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.slot1.phoneSocketId) desktopId = room.slot1.desktopSocketId;
        if (socket.id === room.slot2.phoneSocketId) desktopId = room.slot2.desktopSocketId;
        if (desktopId) {
          io.to(desktopId).emit('desktop-rates-report', rates);
        }
      }
    }
  });

  // Relay WebRTC diagnostics
  socket.on('webrtc-diag', (msg) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        let desktopId = null;
        if (socket.id === room.slot1.phoneSocketId) desktopId = room.slot1.desktopSocketId;
        if (socket.id === room.slot2.phoneSocketId) desktopId = room.slot2.desktopSocketId;
        if (desktopId) {
          io.to(desktopId).emit('webrtc-diag', msg);
        }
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
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          const playerId = route.slot === 'slot1' ? 'playerA' : 'playerB';
          io.to(route.targetSocketId).emit('bat-motion', { ...data, playerId });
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
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          const playerId = route.slot === 'slot1' ? 'playerA' : 'playerB';
          io.to(route.targetSocketId).emit('bat-calibrate', { playerId });
        }
      }
    }
  });

  // Relay calibration request to show QR code on desktop
  socket.on('request-calibration', () => {
    if (ENABLE_VERBOSE_LOGS) {
      console.log(`[SERVER] received request-calibration from socket ${socket.id}`);
    }
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          if (ENABLE_VERBOSE_LOGS) {
            console.log(
              "[PAIR ROUTE]",
              {
                slot: route.slot,
                sourceType: route.sourceType,
                targetType: route.targetType,
                sourceSocketId: route.sourceSocketId,
                targetSocketId: route.targetSocketId
              }
            );
          }
          io.to(route.targetSocketId).emit('show-calibration-qr');
        }
      }
    }
  });

  // Relay bowl trigger from Mobile to Desktop
  socket.on('trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.type === 'duel') {
        console.log(`[SERVER] Ignoring trigger-bowl in duel mode room ${roomCode}`);
        return;
      }
      if (room && socket.id === room.slot1.phoneSocketId && room.slot1.desktopSocketId) {
        io.to(room.slot1.desktopSocketId).emit('desktop-bowl');
        socket.emit('bowl-accepted');
      }
    }
  });

  // Relay play-again trigger from Mobile to Desktop
  socket.on('mobile-play-again', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          io.to(route.targetSocketId).emit('mobile-play-again');
        }
      }
    }
  });

  // Relay bowler run-up start signal from Mobile to Desktop
  socket.on('start-runup', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.slot1.desktopSocketId) {
        io.to(room.slot1.desktopSocketId).emit('desktop-startrunup');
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
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          io.to(route.targetSocketId).emit('sensor-ping', { timestamp, mobileSocketId: socket.id });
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
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          io.to(route.targetSocketId).emit('latency-report', latency);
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
      if (room && room.slot1.phoneSocketId) {
        io.to(room.slot1.phoneSocketId).emit('haptic-trigger', data);
      }
    }
  });

  // Relay WebRTC signaling from Desktop to Mobile or vice-versa
  socket.on('webrtc-signal', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        const route = getPairedSocket(room, socket.id);
        if (route && route.targetSocketId) {
          io.to(route.targetSocketId).emit('webrtc-signal', data);
        }
      }
    }
  });

  // Relay game-over event from Desktop to Mobile
  socket.on('game-over', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.slot1.phoneSocketId) {
        io.to(room.slot1.phoneSocketId).emit('game-over', data);
      }
    }
  });

  // Relay exit-to-menu event from Desktop to Mobile (to auto disable autobowling)
  socket.on('exit-to-menu', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room) {
        if (room.slot1.phoneSocketId) {
          io.to(room.slot1.phoneSocketId).emit('exit-to-menu');
        }
        if (room.slot2.phoneSocketId) {
          io.to(room.slot2.phoneSocketId).emit('exit-to-menu');
        }
      }
    }
  });

  socket.on('disconnecting', (reason) => {
    const roomsJoined = Array.from(socket.rooms);
    roomsJoined.forEach(roomCode => {
      const room = rooms[roomCode];
      if (room) {
        if (room.type === 'duel') {
          if (socket.id === room.slot1.desktopSocketId) {
            console.log(`[SERVER DISCONNECTING] Desktop Slot 1 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            room.slot1.desktopSocketId = null;
            room.slot1.ready = false;
            if (room.slot2.desktopSocketId) {
              io.to(room.slot2.desktopSocketId).emit('opponent-disconnected');
            }
            if (room.slot1.phoneSocketId) {
              io.to(room.slot1.phoneSocketId).emit('desktop-disconnected');
            }
            if (room.slot2.phoneSocketId) {
              io.to(room.slot2.phoneSocketId).emit('desktop-disconnected');
            }
            if (!room.slot1.desktopSocketId && !room.slot2.desktopSocketId) {
              console.log(`[SERVER DISCONNECTING] Both desktops disconnected. Deleting room: ${roomCode}`);
              delete rooms[roomCode];
            } else {
              broadcastRoomState(roomCode);
            }
          } else if (socket.id === room.slot2.desktopSocketId) {
            console.log(`[SERVER DISCONNECTING] Desktop Slot 2 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            room.slot2.desktopSocketId = null;
            room.slot2.ready = false;
            if (room.slot1.desktopSocketId) {
              io.to(room.slot1.desktopSocketId).emit('opponent-disconnected');
            }
            if (room.slot1.phoneSocketId) {
              io.to(room.slot1.phoneSocketId).emit('desktop-disconnected');
            }
            if (room.slot2.phoneSocketId) {
              io.to(room.slot2.phoneSocketId).emit('desktop-disconnected');
            }
            if (!room.slot1.desktopSocketId && !room.slot2.desktopSocketId) {
              console.log(`[SERVER DISCONNECTING] Both desktops disconnected. Deleting room: ${roomCode}`);
              delete rooms[roomCode];
            } else {
              broadcastRoomState(roomCode);
            }
          } else if (socket.id === room.slot1.phoneSocketId) {
            console.log(`[SERVER DISCONNECTING] Phone Slot 1 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            if (room.slot1.desktopSocketId) {
              io.to(room.slot1.desktopSocketId).emit('controller-disconnected', { role: 'playerA' });
            }
            room.slot1.phoneSocketId = null;
            broadcastRoomState(roomCode);
          } else if (socket.id === room.slot2.phoneSocketId) {
            console.log(`[SERVER DISCONNECTING] Phone Slot 2 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            if (room.slot2.desktopSocketId) {
              io.to(room.slot2.desktopSocketId).emit('controller-disconnected', { role: 'playerB' });
            }
            room.slot2.phoneSocketId = null;
            broadcastRoomState(roomCode);
          }
        } else {
          if (socket.id === room.slot1.desktopSocketId) {
            console.log(`[SERVER DISCONNECTING] Single Desktop Slot 1 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            if (room.slot1.phoneSocketId) {
              io.to(room.slot1.phoneSocketId).emit('desktop-disconnected');
            }
            delete rooms[roomCode];
          } else if (socket.id === room.slot1.phoneSocketId) {
            console.log(`[SERVER DISCONNECTING] Single Phone Slot 1 disconnected. roomCode=${roomCode} socketId=${socket.id} reason=${reason} timestamp=${Date.now()}`);
            if (room.slot1.desktopSocketId) {
              io.to(room.slot1.desktopSocketId).emit('controller-disconnected', { role: 'playerA' });
            }
            room.slot1.phoneSocketId = null;
          }
        }
      }
    });
  });

  socket.on('disconnect', (reason) => {
    console.log(`Socket disconnected: ${socket.id} reason: ${reason} timestamp: ${Date.now()}`);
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
