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
        }
      }
    };

    // For backwards compatibility with older components
    rooms[roomCode].desktopSocketId = socket.id;
    rooms[roomCode].mobileSocketId = null;

    socket.join(roomCode);
    socket.emit('room-created', { roomCode, localIp: LOCAL_IP, port: PORT });
    posthog.capture({
      distinctId: socket.id,
      event: 'room_created',
      properties: { room_code: roomCode, match_length: rooms[roomCode].matchLength },
    });
    console.log(`Room created: ${roomCode} by desktop ${socket.id}`);
  });

  // Join room (Mobile)
  socket.on('join-room', (roomCode) => {
    console.log(`Join room request for: ${roomCode} from mobile ${socket.id}`);
    const room = rooms[roomCode];
    if (room) {
      room.lastActivity = Date.now();
      
      room.players.playerA.mobileSocketId = socket.id;
      room.players.playerA.phoneConnected = true;
      room.mobileSocketId = socket.id;
      
      socket.join(roomCode);

      // Resolve the matched desktop's local IP
      const desktopSocketId = room.players.playerA.socketId;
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
      socket.emit('role-changed', { role: 'playerA', roomCode, desktopIp });
      posthog.capture({
        distinctId: socket.id,
        event: 'mobile_controller_connected',
        properties: { room_code: roomCode, role: 'playerA' },
      });

      // Notify desktop
      if (room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('controller-connected', { role: 'playerA' });
      }
      console.log(`Mobile ${socket.id} joined room ${roomCode} with desktopIp ${desktopIp}`);
    } else {
      socket.emit('error-msg', 'Room not found');
      console.log(`Room not found for mobile: ${roomCode}`);
    }
  });



  // Relay motion sensor data from Mobile to Desktop
  socket.on('sensor-data', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('bat-motion', { ...data, playerId: 'playerA' });
      }
    }
  });

  // Relay calibration trigger from Mobile to Desktop
  socket.on('calibrate', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('bat-calibrate', { playerId: 'playerA' });
      }
    }
  });

  // Relay calibration request to show QR code on desktop
  socket.on('request-calibration', () => {
    console.log(`[SERVER] received request-calibration from socket ${socket.id}`);
    const roomsJoined = Array.from(socket.rooms);
    console.log(`[SERVER] socket rooms:`, roomsJoined);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    console.log(`[SERVER] identified room code:`, roomCode);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        console.log(`[SERVER] relaying show-calibration-qr to desktop socket: ${room.players.playerA.socketId}`);
        io.to(room.players.playerA.socketId).emit('show-calibration-qr');
      } else {
        console.warn(`[SERVER] room or playerA socketId not found. Room exists: ${!!room}, playerA: ${room ? !!room.players.playerA : false}`);
      }
    } else {
      console.warn(`[SERVER] no active game room found for socket ${socket.id} to request calibration`);
    }
  });

  // Relay bowl trigger from Mobile to Desktop
  socket.on('trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && socket.id === room.players.playerA.mobileSocketId && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('desktop-bowl');
        // Acknowledge the mobile client that the bowl was received
        socket.emit('bowl-accepted');
      }
    }
  });

  // Relay bowler run-up start signal from Mobile to Desktop
  socket.on('start-runup', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('desktop-startrunup');
      }
    }
  });

  // Relay end-to-end latency ping from Mobile to Desktop
  socket.on('sensor-ping', (timestamp) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('sensor-ping', { timestamp, mobileSocketId: socket.id });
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
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('latency-report', latency);
      }
    }
  });

  // Relay haptic feedback trigger from Desktop to Mobile
  socket.on('haptic-trigger', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('haptic-trigger', data);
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
        const targetSocketId = socket.id === room.players.playerA.socketId 
          ? room.players.playerA.mobileSocketId 
          : room.players.playerA.socketId;
        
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
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('next-ball-ready', data);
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
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('change-transport', mode);
      }
    }
  });

  // Relay view adjustment command from Mobile to Desktop
  socket.on('adjust-view', (direction) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('desktop-adjust-view', direction);
      }
    }
  });

  // Relay direct streaming mode change command from Desktop to Mobile
  socket.on('change-direct-streaming', (enabled) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('change-direct-streaming', enabled);
      }
    }
  });

  // Relay game-over event from Desktop to Mobile
  socket.on('game-over', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('game-over', data);
      }
    }
  });

  // Relay mobile-play-again from Mobile to Desktop
  socket.on('mobile-play-again', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('mobile-play-again');
      }
    }
  });

  // Relay exit-to-menu event from Desktop to Mobile (to auto disable autobowling)
  socket.on('exit-to-menu', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.mobileSocketId) {
        io.to(room.players.playerA.mobileSocketId).emit('exit-to-menu');
      }
    }
  });

  // Relay rates report from Mobile to Desktop
  socket.on('rates-report', (rates) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('desktop-rates-report', rates);
      }
    }
  });

  // Relay WebRTC diagnostics from Mobile to Desktop
  socket.on('webrtc-diag', (msg) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.players.playerA.socketId) {
        io.to(room.players.playerA.socketId).emit('webrtc-diag', msg);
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
          delete rooms[roomCode];
        } else if (socket.id === room.players.playerA.mobileSocketId) {
          // Player A Mobile controller disconnected
          if (room.players.playerA.socketId) {
            io.to(room.players.playerA.socketId).emit('controller-disconnected', { role: 'playerA' });
          }
          room.players.playerA.mobileSocketId = null;
          room.players.playerA.phoneConnected = false;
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
