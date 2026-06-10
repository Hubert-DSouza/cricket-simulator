const express = require('express');
const https = require('https');
const socketIo = require('socket.io');
const cors = require('cors');
const os = require('os');
const selfsigned = require('selfsigned');
const path = require('path');

const app = express();
app.use(cors());

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3001;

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

const LOCAL_IP = getLocalIP();
const io = socketIo(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Rooms dictionary to track connections
// roomCode -> { desktopSocketId, mobileSocketId }
const rooms = {};

io.on('connection', (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Create room (Desktop)
  socket.on('create-room', () => {
    let roomCode;
    do {
      roomCode = Math.floor(1000 + Math.random() * 9000).toString();
    } while (rooms[roomCode]);

    rooms[roomCode] = {
      desktopSocketId: socket.id,
      mobileSocketId: null
    };

    socket.join(roomCode);
    socket.emit('room-created', { roomCode, localIp: LOCAL_IP, port: PORT });
    console.log(`Room created: ${roomCode} by desktop ${socket.id}`);
  });

  // Join room (Mobile)
  socket.on('join-room', (roomCode) => {
    console.log(`Join room request for: ${roomCode} from mobile ${socket.id}`);
    const room = rooms[roomCode];
    if (room) {
      room.mobileSocketId = socket.id;
      socket.join(roomCode);
      socket.emit('joined-successfully');
      
      // Notify desktop
      io.to(room.desktopSocketId).emit('controller-connected');
      console.log(`Mobile ${socket.id} joined room ${roomCode}`);
    } else {
      socket.emit('error-msg', 'Room not found');
      console.log(`Room not found: ${roomCode}`);
    }
  });

  // Relay motion sensor data from Mobile to Desktop
  socket.on('sensor-data', (data) => {
    // Find room the socket is in
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        // Broadcast directly to desktop to minimize latency
        io.to(room.desktopSocketId).emit('bat-motion', data);
      }
    }
  });

  // Relay calibration trigger from Mobile to Desktop
  socket.on('calibrate', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('bat-calibrate');
      }
    }
  });

  // Relay bowl trigger from Mobile to Desktop
  socket.on('trigger-bowl', () => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('desktop-bowl');
      }
    }
  });

  // Relay end-to-end latency ping from Mobile to Desktop
  socket.on('sensor-ping', (timestamp) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('sensor-ping', { timestamp, mobileSocketId: socket.id });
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
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('latency-report', latency);
      }
    }
  });

  // Relay haptic feedback trigger from Desktop to Mobile
  socket.on('haptic-trigger', (data) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.mobileSocketId) {
        io.to(room.mobileSocketId).emit('haptic-trigger', data);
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
        const isDesktop = socket.id === room.desktopSocketId;
        const targetSocketId = isDesktop ? room.mobileSocketId : room.desktopSocketId;
        console.log(`  Sender is ${isDesktop ? 'desktop' : 'mobile'}. Target: ${targetSocketId}`);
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

  // Relay transport mode change command from Desktop to Mobile
  socket.on('change-transport', (mode) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    console.log(`Server change-transport from ${socket.id} to ${mode} in room ${roomCode || 'unknown'}`);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.mobileSocketId) {
        io.to(room.mobileSocketId).emit('change-transport', mode);
      }
    }
  });

  // Relay view adjustment command from Mobile to Desktop
  socket.on('adjust-view', (direction) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('desktop-adjust-view', direction);
      }
    }
  });

  // Relay direct streaming mode change command from Desktop to Mobile
  socket.on('change-direct-streaming', (enabled) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.mobileSocketId) {
        io.to(room.mobileSocketId).emit('change-direct-streaming', enabled);
      }
    }
  });

  // Relay rates report from Mobile to Desktop
  socket.on('rates-report', (rates) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('desktop-rates-report', rates);
      }
    }
  });

  // Relay WebRTC diagnostics from Mobile to Desktop
  socket.on('webrtc-diag', (msg) => {
    const roomsJoined = Array.from(socket.rooms);
    const roomCode = roomsJoined.find(r => r !== socket.id && rooms[r]);
    if (roomCode) {
      const room = rooms[roomCode];
      if (room && room.desktopSocketId) {
        io.to(room.desktopSocketId).emit('webrtc-diag', msg);
      }
    }
  });

  socket.on('disconnecting', () => {
    // Notify corresponding client of disconnect
    const roomsJoined = Array.from(socket.rooms);
    roomsJoined.forEach(roomCode => {
      const room = rooms[roomCode];
      if (room) {
        if (socket.id === room.desktopSocketId) {
          if (room.mobileSocketId) {
            io.to(room.mobileSocketId).emit('desktop-disconnected');
          }
          delete rooms[roomCode];
        } else if (socket.id === room.mobileSocketId) {
          if (room.desktopSocketId) {
            io.to(room.desktopSocketId).emit('controller-disconnected');
          }
          room.mobileSocketId = null;
        }
      }
    });
  });

  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

app.get('/health', (req, res) => {
  res.send({ status: 'OK', ip: LOCAL_IP });
});

// Serve React client app static build files in production
if (isProd) {
  app.use(express.static(path.join(__dirname, '../client/dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`-----------------------------------------------------`);
  console.log(`HTTPS Socket.IO server running at https://${LOCAL_IP}:${PORT}`);
  console.log(`Health check: https://${LOCAL_IP}:${PORT}/health`);
  console.log(`-----------------------------------------------------`);
});
