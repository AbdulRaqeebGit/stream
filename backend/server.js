const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { getLanIPv4Addresses, isLocalHostAddress } = require('./network');

const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 8000,
});

// Active broadcast & room state
const state = {
  hostSocketId: null,
  isBroadcasting: false,
  broadcastMeta: {
    startedAt: null,
    hasAudio: false,
    displaySurface: null,
    resolution: null,
  },
  viewers: new Map(), // socketId -> { id, joinedAt }
};

function getRoomStateSnapshot() {
  return {
    isBroadcasting: state.isBroadcasting,
    viewerCount: state.viewers.size,
    hostConnected: Boolean(state.hostSocketId),
    broadcastMeta: state.isBroadcasting ? { ...state.broadcastMeta } : null,
  };
}

function broadcastRoomState() {
  io.emit('room:state', getRoomStateSnapshot());
}

// Serve static assets (CSS, client JS, icons)
app.use(express.static(FRONTEND_DIR, { index: false }));

// Viewer Dashboard (default entry point for LAN devices & QR code scans)
app.get(['/', '/viewer'], (_req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// Host Dashboard (restricted to the host computer)
app.get('/host', (req, res) => {
  const remoteIp = req.socket.remoteAddress;
  if (!isLocalHostAddress(remoteIp)) {
    return res.status(403).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Host Access Restricted — LANCast</title>
  <link rel="stylesheet" href="/css/styles.css" />
</head>
<body class="page-body">
  <main class="restricted-shell">
    <div class="card restricted-card">
      <div class="status-pill status-pill--danger">Host Only</div>
      <h1>Host Dashboard Restricted</h1>
      <p class="muted">
        Only the host computer running the server can start or stop screen broadcasting.
      </p>
      <a href="/" class="btn btn-primary">Open Viewer Dashboard</a>
    </div>
  </main>
</body>
</html>`);
  }
  return res.sendFile(path.join(FRONTEND_DIR, 'host.html'));
});

// Network discovery & QR code endpoint
app.get('/api/network-info', async (req, res) => {
  try {
    const { primaryIp, addresses } = getLanIPv4Addresses();
    const requestedIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : '';
    const validRequestedIp = addresses.some((item) => item.address === requestedIp);
    const selectedIp = validRequestedIp ? requestedIp : primaryIp;

    const viewerUrl = `http://${selectedIp}:${PORT}`;
    const hostUrl = `http://localhost:${PORT}/host`;

    const qrDataUrl = await QRCode.toDataURL(viewerUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    });

    res.json({
      primaryIp: selectedIp,
      port: PORT,
      viewerUrl,
      hostUrl,
      addresses,
      qrDataUrl,
      ...getRoomStateSnapshot(),
    });
  } catch (err) {
    console.error('Failed to generate network info:', err);
    res.status(500).json({ error: 'Unable to determine local network details.' });
  }
});

// Socket.IO signaling & viewer lifecycle
io.on('connection', (socket) => {
  const requestedRole = socket.handshake.auth?.role === 'host' ? 'host' : 'viewer';

  if (requestedRole === 'host') {
    const remoteIp = socket.handshake.address;
    if (!isLocalHostAddress(remoteIp)) {
      socket.emit('host:error', {
        code: 'UNAUTHORIZED',
        message: 'Only the host computer is permitted to broadcast.',
      });
      socket.disconnect(true);
      return;
    }

    if (state.hostSocketId && state.hostSocketId !== socket.id) {
      const existingHost = io.sockets.sockets.get(state.hostSocketId);
      if (existingHost && existingHost.connected) {
        socket.emit('host:error', {
          code: 'HOST_EXISTS',
          message: 'Another Host Dashboard tab is already active. Close it first to take over broadcasting.',
        });
        socket.disconnect(true);
        return;
      }
    }

    state.hostSocketId = socket.id;
    socket.join('host');
    socket.emit('host:registered', {
      hostId: socket.id,
      viewerIds: Array.from(state.viewers.keys()),
    });
    broadcastRoomState();

    socket.on('host:start', (meta = {}) => {
      if (socket.id !== state.hostSocketId) return;
      state.isBroadcasting = true;
      state.broadcastMeta = {
        startedAt: Date.now(),
        hasAudio: Boolean(meta.hasAudio),
        displaySurface: typeof meta.displaySurface === 'string' ? meta.displaySurface : null,
        resolution: typeof meta.resolution === 'string' ? meta.resolution : null,
      };
      broadcastRoomState();
      // Instruct host to send WebRTC offers to all currently connected viewers
      socket.emit('host:viewer-list', {
        viewerIds: Array.from(state.viewers.keys()),
      });
    });

    socket.on('host:update-meta', (meta = {}) => {
      if (socket.id !== state.hostSocketId || !state.isBroadcasting) return;
      state.broadcastMeta = {
        ...state.broadcastMeta,
        hasAudio: typeof meta.hasAudio === 'boolean' ? meta.hasAudio : state.broadcastMeta.hasAudio,
        displaySurface:
          typeof meta.displaySurface === 'string' ? meta.displaySurface : state.broadcastMeta.displaySurface,
        resolution: typeof meta.resolution === 'string' ? meta.resolution : state.broadcastMeta.resolution,
      };
      broadcastRoomState();
    });

    socket.on('host:stop', () => {
      if (socket.id !== state.hostSocketId) return;
      if (!state.isBroadcasting) return;
      state.isBroadcasting = false;
      state.broadcastMeta = {
        startedAt: null,
        hasAudio: false,
        displaySurface: null,
        resolution: null,
      };
      io.to('viewers').emit('broadcast:ended', { reason: 'Host stopped sharing the screen.' });
      broadcastRoomState();
    });

    socket.on('webrtc:offer', ({ targetId, sdp } = {}) => {
      if (socket.id !== state.hostSocketId) return;
      if (!targetId || !sdp || !state.viewers.has(targetId)) return;
      io.to(targetId).emit('webrtc:offer', {
        senderId: socket.id,
        sdp,
      });
    });

    socket.on('webrtc:ice-candidate', ({ targetId, candidate } = {}) => {
      if (socket.id !== state.hostSocketId) return;
      if (!targetId || !candidate || !state.viewers.has(targetId)) return;
      io.to(targetId).emit('webrtc:ice-candidate', {
        senderId: socket.id,
        candidate,
      });
    });

    socket.on('disconnect', () => {
      if (socket.id !== state.hostSocketId) return;
      const wasBroadcasting = state.isBroadcasting;
      state.hostSocketId = null;
      state.isBroadcasting = false;
      state.broadcastMeta = {
        startedAt: null,
        hasAudio: false,
        displaySurface: null,
        resolution: null,
      };
      if (wasBroadcasting) {
        io.to('viewers').emit('broadcast:ended', { reason: 'Host disconnected from the session.' });
      }
      broadcastRoomState();
    });
  } else {
    // Viewer connection
    state.viewers.set(socket.id, {
      id: socket.id,
      joinedAt: Date.now(),
    });
    socket.join('viewers');
    socket.emit('viewer:registered', {
      viewerId: socket.id,
      ...getRoomStateSnapshot(),
    });
    broadcastRoomState();

    // If a broadcast is already live, ask host to send an offer to this new viewer
    if (state.hostSocketId && state.isBroadcasting) {
      io.to(state.hostSocketId).emit('host:viewer-joined', {
        viewerId: socket.id,
      });
    }

    socket.on('webrtc:answer', ({ sdp } = {}) => {
      if (!state.viewers.has(socket.id) || !state.hostSocketId || !sdp) return;
      io.to(state.hostSocketId).emit('webrtc:answer', {
        senderId: socket.id,
        sdp,
      });
    });

    socket.on('webrtc:ice-candidate', ({ candidate } = {}) => {
      if (!state.viewers.has(socket.id) || !state.hostSocketId || !candidate) return;
      io.to(state.hostSocketId).emit('webrtc:ice-candidate', {
        senderId: socket.id,
        candidate,
      });
    });

    socket.on('viewer:request-offer', () => {
      if (!state.viewers.has(socket.id)) return;
      if (state.hostSocketId && state.isBroadcasting) {
        io.to(state.hostSocketId).emit('host:viewer-joined', {
          viewerId: socket.id,
        });
      }
    });

    socket.on('disconnect', () => {
      if (!state.viewers.has(socket.id)) return;
      state.viewers.delete(socket.id);
      if (state.hostSocketId) {
        io.to(state.hostSocketId).emit('host:viewer-left', {
          viewerId: socket.id,
        });
      }
      broadcastRoomState();
    });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const { primaryIp, addresses } = getLanIPv4Addresses();
  console.log('\n==================================================');
  console.log('  LANCast — Real-Time LAN Screen Sharing Server');
  console.log('==================================================');
  console.log(`  Host Dashboard : http://localhost:${PORT}/host`);
  console.log(`  Viewer URL     : http://${primaryIp}:${PORT}`);
  if (addresses.length > 1) {
    console.log('  Other Adapters :');
    addresses.slice(1).forEach((item) => {
      console.log(`                   http://${item.address}:${PORT} (${item.name})`);
    });
  }
  console.log('==================================================\n');
});

function shutdown() {
  io.close(() => {
    server.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
