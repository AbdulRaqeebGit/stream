(() => {
  const els = {
    hostStatusPill: document.getElementById('hostStatusPill'),
    hostStatusText: document.getElementById('hostStatusText'),
    viewerCountText: document.getElementById('viewerCountText'),
    viewerCountTile: document.getElementById('viewerCountTile'),
    hostDetailText: document.getElementById('hostDetailText'),
    streamStateText: document.getElementById('streamStateText'),
    errorAlert: document.getElementById('errorAlert'),
    errorAlertText: document.getElementById('errorAlertText'),
    errorAlertClose: document.getElementById('errorAlertClose'),
    playerContainer: document.getElementById('playerContainer'),
    remoteVideo: document.getElementById('remoteVideo'),
    stagePlaceholder: document.getElementById('stagePlaceholder'),
    placeholderTitle: document.getElementById('placeholderTitle'),
    placeholderMessage: document.getElementById('placeholderMessage'),
    autoplayPrompt: document.getElementById('autoplayPrompt'),
    tapToPlayBtn: document.getElementById('tapToPlayBtn'),
    liveBadge: document.getElementById('liveBadge'),
    streamResolutionChip: document.getElementById('streamResolutionChip'),
    muteToggleBtn: document.getElementById('muteToggleBtn'),
    reconnectBtn: document.getElementById('reconnectBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    fullscreenLabel: document.getElementById('fullscreenLabel'),
  };

  let peerConnection = null;
  let pendingCandidates = [];
  let activeStream = null;
  let iceServers = [];
  let lastRoomState = {
    isBroadcasting: false,
    viewerCount: 0,
    hostConnected: false,
  };

  const socket = io({
    auth: { role: 'viewer' },
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  function showError(message) {
    els.errorAlertText.textContent = message;
    els.errorAlert.classList.add('is-visible');
  }

  function clearError() {
    els.errorAlert.classList.remove('is-visible');
    els.errorAlertText.textContent = '';
  }

  els.errorAlertClose.addEventListener('click', clearError);

  function updateHostPill(mode, text) {
    els.hostStatusPill.className = 'status-pill';
    if (mode === 'live') els.hostStatusPill.classList.add('status-pill--live');
    else if (mode === 'connecting') els.hostStatusPill.classList.add('status-pill--connecting');
    else if (mode === 'offline') els.hostStatusPill.classList.add('status-pill--danger');
    els.hostStatusText.textContent = text;
  }

  function applyRoomState(snapshot) {
    if (!snapshot) return;
    lastRoomState = snapshot;

    const count = String(snapshot.viewerCount ?? 0);
    els.viewerCountText.textContent = count;
    els.viewerCountTile.textContent = count;

    if (!socket.connected) {
      updateHostPill('offline', 'Server Disconnected');
      els.hostDetailText.textContent = 'Disconnected from server';
      return;
    }

    if (snapshot.isBroadcasting) {
      updateHostPill('live', 'Host Streaming');
      els.hostDetailText.textContent = 'Online & Broadcasting';
    } else if (snapshot.hostConnected) {
      updateHostPill('connecting', 'Host Standby');
      els.hostDetailText.textContent = 'Online (Not Sharing Yet)';
      els.placeholderTitle.textContent = 'Waiting for Host to Share';
      els.placeholderMessage.textContent =
        'The host is connected and ready. Video will start automatically once broadcasting begins.';
    } else {
      updateHostPill('offline', 'Host Offline');
      els.hostDetailText.textContent = 'Offline';
      els.placeholderTitle.textContent = 'Host Not Connected';
      els.placeholderMessage.textContent =
        'Waiting for the host to open the Host Dashboard and start screen sharing.';
    }
  }

  function resetPlayerUI(reasonText = '') {
    if (peerConnection) {
      try {
        peerConnection.onicecandidate = null;
        peerConnection.ontrack = null;
        peerConnection.onconnectionstatechange = null;
        peerConnection.close();
      } catch {
        // Ignore cleanup errors
      }
      peerConnection = null;
    }

    pendingCandidates = [];
    activeStream = null;
    els.remoteVideo.srcObject = null;
    els.stagePlaceholder.classList.remove('is-hidden');
    els.autoplayPrompt.classList.remove('is-visible');
    els.liveBadge.style.display = 'none';
    els.streamResolutionChip.style.display = 'none';
    els.muteToggleBtn.style.display = 'none';
    els.reconnectBtn.style.display = 'none';
    els.streamStateText.textContent = 'Standby';

    if (reasonText) {
      els.placeholderTitle.textContent = 'Broadcast Ended';
      els.placeholderMessage.textContent = reasonText;
    }
  }

  async function tryStartPlayback() {
    try {
      await els.remoteVideo.play();
      els.autoplayPrompt.classList.remove('is-visible');
    } catch {
      els.autoplayPrompt.classList.add('is-visible');
    }
  }

  els.tapToPlayBtn.addEventListener('click', () => {
    tryStartPlayback();
  });

  els.muteToggleBtn.addEventListener('click', () => {
    els.remoteVideo.muted = !els.remoteVideo.muted;
    els.muteToggleBtn.textContent = els.remoteVideo.muted ? 'Unmute Audio' : 'Mute Audio';
  });

  els.reconnectBtn.addEventListener('click', () => {
    clearError();
    els.streamStateText.textContent = 'Reconnecting...';
    socket.emit('viewer:request-offer');
  });

  function updateResolutionBadge() {
    const w = els.remoteVideo.videoWidth;
    const h = els.remoteVideo.videoHeight;
    if (w > 0 && h > 0) {
      els.streamResolutionChip.textContent = `${w}×${h}`;
      els.streamResolutionChip.style.display = 'inline-flex';
    }
  }

  els.remoteVideo.addEventListener('loadedmetadata', updateResolutionBadge);
  els.remoteVideo.addEventListener('resize', updateResolutionBadge);

  async function handleOffer(sdp) {
    resetPlayerUI();
    clearError();
    els.streamStateText.textContent = 'Connecting WebRTC...';

    const pc = new RTCPeerConnection({
      iceServers,
    });
    peerConnection = pc;
    pendingCandidates = [];

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc:ice-candidate', {
          candidate: event.candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        activeStream = event.streams[0];
      } else {
        if (!activeStream) activeStream = new MediaStream();
        activeStream.addTrack(event.track);
      }

      els.remoteVideo.srcObject = activeStream;
      els.stagePlaceholder.classList.add('is-hidden');
      els.liveBadge.style.display = 'inline-flex';

      const hasAudio = activeStream.getAudioTracks().length > 0 || event.track.kind === 'audio';
      if (hasAudio) {
        els.muteToggleBtn.style.display = 'inline-flex';
        els.muteToggleBtn.textContent = els.remoteVideo.muted ? 'Unmute Audio' : 'Mute Audio';
      }

      tryStartPlayback();
    };

    pc.onconnectionstatechange = () => {
      if (pc !== peerConnection) return;

      switch (pc.connectionState) {
        case 'connected':
          els.streamStateText.textContent = 'Live (WebRTC)';
          els.reconnectBtn.style.display = 'none';
          clearError();
          break;
        case 'disconnected':
          els.streamStateText.textContent = 'Interrupted';
          els.reconnectBtn.style.display = 'inline-flex';
          break;
        case 'failed':
          els.streamStateText.textContent = 'Connection Failed';
          els.reconnectBtn.style.display = 'inline-flex';
          showError('WebRTC video stream failed to connect. Check Wi-Fi connection or click Reconnect Stream.');
          break;
        default:
          break;
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      while (pendingCandidates.length > 0) {
        const candidate = pendingCandidates.shift();
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('webrtc:answer', {
        sdp: pc.localDescription,
      });
    } catch (err) {
      els.streamStateText.textContent = 'Connection Failed';
      els.reconnectBtn.style.display = 'inline-flex';
      showError(`Could not initialize video playback: ${err.message}`);
    }
  }

  // Fullscreen support across desktop & mobile browsers
  function isFullscreenActive() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function updateFullscreenLabel() {
    els.fullscreenLabel.textContent = isFullscreenActive() ? 'Exit Fullscreen' : 'Fullscreen';
  }

  els.fullscreenBtn.addEventListener('click', async () => {
    try {
      if (isFullscreenActive()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (els.playerContainer.requestFullscreen) {
        await els.playerContainer.requestFullscreen();
      } else if (els.playerContainer.webkitRequestFullscreen) {
        els.playerContainer.webkitRequestFullscreen();
      } else if (typeof els.remoteVideo.webkitEnterFullscreen === 'function') {
        // iOS Safari video fullscreen fallback
        els.remoteVideo.webkitEnterFullscreen();
      }
    } catch {
      showError('Fullscreen mode is blocked by this browser.');
    }
  });

  document.addEventListener('fullscreenchange', updateFullscreenLabel);
  document.addEventListener('webkitfullscreenchange', updateFullscreenLabel);

  // Socket.IO signaling events
  socket.on('connect', () => {
    clearError();
    applyRoomState(lastRoomState);
  });

  socket.on('disconnect', () => {
    updateHostPill('offline', 'Reconnecting...');
    els.hostDetailText.textContent = 'Connection lost — retrying';
    showError('Lost connection to the local Wi-Fi server. Attempting to reconnect...');
  });

  socket.on('connect_error', () => {
    updateHostPill('offline', 'Server Unreachable');
    els.hostDetailText.textContent = 'Server unreachable';
    showError('Unable to connect to the host server. Ensure both devices are on the same Wi-Fi network.');
  });

  socket.on('viewer:registered', (snapshot) => {
    if (snapshot && Array.isArray(snapshot.iceServers)) {
      iceServers = snapshot.iceServers;
    }
    applyRoomState(snapshot);
  });

  socket.on('room:state', (snapshot) => {
    applyRoomState(snapshot);
  });

  socket.on('webrtc:offer', ({ sdp }) => {
    if (!sdp) return;
    handleOffer(sdp);
  });

  socket.on('webrtc:ice-candidate', async ({ candidate }) => {
    if (!peerConnection || !candidate) return;
    try {
      if (peerConnection.remoteDescription) {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        pendingCandidates.push(candidate);
      }
    } catch {
      // Ignore stale ICE candidates
    }
  });

  socket.on('broadcast:ended', ({ reason } = {}) => {
    resetPlayerUI(reason || 'The host ended the screen broadcast.');
    applyRoomState({
      ...lastRoomState,
      isBroadcasting: false,
    });
  });

  window.addEventListener('beforeunload', () => {
    resetPlayerUI();
  });
})();
