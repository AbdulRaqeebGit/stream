(() => {
  const QUALITY_PRESETS = {
    '1080p60': { width: 1920, height: 1080, frameRate: 60, maxBitrate: 5_000_000 },
    '1080p30': { width: 1920, height: 1080, frameRate: 30, maxBitrate: 3_000_000 },
    '720p30': { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_800_000 },
  };

  const SURFACE_LABELS = {
    monitor: 'Entire Screen',
    window: 'Application Window',
    browser: 'Browser Tab',
  };

  const els = {
    serverStatusPill: document.getElementById('serverStatusPill'),
    serverStatusText: document.getElementById('serverStatusText'),
    broadcastStatusPill: document.getElementById('broadcastStatusPill'),
    broadcastStatusText: document.getElementById('broadcastStatusText'),
    errorAlert: document.getElementById('errorAlert'),
    errorAlertText: document.getElementById('errorAlertText'),
    errorAlertClose: document.getElementById('errorAlertClose'),
    previewVideo: document.getElementById('previewVideo'),
    previewPlaceholder: document.getElementById('previewPlaceholder'),
    liveChip: document.getElementById('liveChip'),
    streamMetaBadge: document.getElementById('streamMetaBadge'),
    surfaceSelect: document.getElementById('surfaceSelect'),
    qualitySelect: document.getElementById('qualitySelect'),
    audioToggle: document.getElementById('audioToggle'),
    startBtn: document.getElementById('startBtn'),
    stopBtn: document.getElementById('stopBtn'),
    viewerCountValue: document.getElementById('viewerCountValue'),
    peerCountValue: document.getElementById('peerCountValue'),
    qrImage: document.getElementById('qrImage'),
    adapterField: document.getElementById('adapterField'),
    adapterSelect: document.getElementById('adapterSelect'),
    lanUrlText: document.getElementById('lanUrlText'),
    copyUrlBtn: document.getElementById('copyUrlBtn'),
    openViewerLink: document.getElementById('openViewerLink'),
    pinAuthCard: document.getElementById('pinAuthCard'),
    pinAuthForm: document.getElementById('pinAuthForm'),
    pinInput: document.getElementById('pinInput'),
  };

  let localStream = null;
  let isHostAuthorized = false;
  let currentViewerUrl = '';
  let iceServers = [];
  let hostPin = sessionStorage.getItem('lancast_host_pin') || '';
  const peers = new Map(); // viewerId -> { pc, pendingCandidates }

  const socket = io({
    auth: { role: 'host', hostPin },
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

  function setServerStatus(state, label) {
    els.serverStatusPill.className = 'status-pill';
    if (state === 'connected') els.serverStatusPill.classList.add('status-pill--live');
    else if (state === 'connecting') els.serverStatusPill.classList.add('status-pill--connecting');
    else if (state === 'error') els.serverStatusPill.classList.add('status-pill--danger');
    els.serverStatusText.textContent = label;
  }

  function setBroadcastStatus(isLive) {
    els.broadcastStatusPill.className = 'status-pill';
    if (isLive) {
      els.broadcastStatusPill.classList.add('status-pill--live');
      els.broadcastStatusText.textContent = 'Broadcasting Live';
    } else {
      els.broadcastStatusText.textContent = 'Idle';
    }
  }

  function updatePeerMetrics() {
    let activeCount = 0;
    for (const { pc } of peers.values()) {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        activeCount += 1;
      }
    }
    els.peerCountValue.textContent = String(activeCount);
  }

  function checkSecureScreenSupport() {
    if (!window.isSecureContext || !navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      const portPart = window.location.port ? `:${window.location.port}` : '';
      const localhostUrl = `http://localhost${portPart}/host`;
      showError(
        `Screen capture requires a secure browser context. Open the Host Dashboard at ${localhostUrl} on this computer.`
      );
      els.startBtn.disabled = true;
      return false;
    }
    return true;
  }

  async function loadNetworkInfo(selectedIp = '') {
    try {
      const query = selectedIp ? `?ip=${encodeURIComponent(selectedIp)}` : '';
      const response = await fetch(`/api/network-info${query}`);
      if (!response.ok) throw new Error('Network info request failed');
      const data = await response.json();

      currentViewerUrl = data.viewerUrl;
      if (Array.isArray(data.iceServers)) {
        iceServers = data.iceServers;
      }
      els.lanUrlText.textContent = data.viewerUrl;
      els.qrImage.src = data.qrDataUrl;
      els.openViewerLink.href = data.viewerUrl;

      if (Array.isArray(data.addresses) && data.addresses.length > 1) {
        els.adapterField.style.display = 'flex';
        if (els.adapterSelect.options.length !== data.addresses.length) {
          els.adapterSelect.innerHTML = '';
          for (const adapter of data.addresses) {
            const option = document.createElement('option');
            option.value = adapter.address;
            option.textContent = `${adapter.address} (${adapter.name})`;
            els.adapterSelect.appendChild(option);
          }
        }
        els.adapterSelect.value = data.primaryIp;
      } else {
        els.adapterField.style.display = 'none';
      }
    } catch (err) {
      showError('Unable to retrieve local Wi-Fi IP address and QR code from server.');
    }
  }

  els.adapterSelect.addEventListener('change', () => {
    loadNetworkInfo(els.adapterSelect.value);
  });

  els.copyUrlBtn.addEventListener('click', async () => {
    if (!currentViewerUrl) return;
    try {
      await navigator.clipboard.writeText(currentViewerUrl);
      const original = els.copyUrlBtn.textContent;
      els.copyUrlBtn.textContent = 'Copied!';
      setTimeout(() => {
        els.copyUrlBtn.textContent = original;
      }, 1600);
    } catch {
      showError('Clipboard permission denied. Copy the LAN URL manually.');
    }
  });

  function buildDisplayConstraints() {
    const preset = QUALITY_PRESETS[els.qualitySelect.value] || QUALITY_PRESETS['1080p30'];
    const preferredSurface = els.surfaceSelect.value;
    const includeAudio = els.audioToggle.checked;

    const videoConstraints = {
      width: { ideal: preset.width },
      height: { ideal: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    };

    if (preferredSurface !== 'any') {
      videoConstraints.displaySurface = preferredSurface;
    }

    return {
      video: videoConstraints,
      audio: includeAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          }
        : false,
    };
  }

  function getStreamMetadata(stream) {
    const videoTrack = stream.getVideoTracks()[0];
    const audioTracks = stream.getAudioTracks();
    const settings = videoTrack ? videoTrack.getSettings() : {};
    const resolution =
      settings.width && settings.height ? `${settings.width}×${settings.height}` : null;
    const displaySurface = settings.displaySurface || null;

    return {
      hasAudio: audioTracks.length > 0,
      displaySurface,
      resolution,
    };
  }

  function updatePreviewUI(active, meta = null) {
    if (active) {
      els.previewPlaceholder.classList.add('is-hidden');
      els.liveChip.style.display = 'inline-flex';
      els.startBtn.disabled = true;
      els.stopBtn.disabled = false;
      els.surfaceSelect.disabled = true;
      els.qualitySelect.disabled = true;
      els.audioToggle.disabled = true;

      const surfaceLabel = (meta?.displaySurface && SURFACE_LABELS[meta.displaySurface]) || 'Screen';
      const parts = [surfaceLabel];
      if (meta?.resolution) parts.push(meta.resolution);
      if (meta?.hasAudio) parts.push('Audio On');
      els.streamMetaBadge.textContent = parts.join(' · ');
    } else {
      els.previewPlaceholder.classList.remove('is-hidden');
      els.liveChip.style.display = 'none';
      els.startBtn.disabled = !isHostAuthorized;
      els.stopBtn.disabled = true;
      els.surfaceSelect.disabled = false;
      els.qualitySelect.disabled = false;
      els.audioToggle.disabled = false;
      els.streamMetaBadge.textContent = 'No active capture';
    }
  }

  function closePeer(viewerId) {
    const entry = peers.get(viewerId);
    if (!entry) return;
    try {
      entry.pc.onicecandidate = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // Ignore cleanup errors
    }
    peers.delete(viewerId);
    updatePeerMetrics();
  }

  function closeAllPeers() {
    for (const viewerId of Array.from(peers.keys())) {
      closePeer(viewerId);
    }
  }

  async function applySenderBitrate(pc) {
    const preset = QUALITY_PRESETS[els.qualitySelect.value] || QUALITY_PRESETS['1080p30'];
    const videoSender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
    if (!videoSender || typeof videoSender.getParameters !== 'function') return;

    try {
      const params = videoSender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = preset.maxBitrate;
      await videoSender.setParameters(params);
    } catch {
      // Some browsers restrict bitrate parameters on screen tracks; safe to ignore
    }
  }

  async function createAndSendOffer(viewerId) {
    if (!localStream || !viewerId) return;

    // Replace existing peer connection if viewer requests a fresh offer
    if (peers.has(viewerId)) {
      closePeer(viewerId);
    }

    const pc = new RTCPeerConnection({
      iceServers,
    });

    const peerEntry = {
      pc,
      pendingCandidates: [],
    };
    peers.set(viewerId, peerEntry);

    for (const track of localStream.getTracks()) {
      pc.addTrack(track, localStream);
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc:ice-candidate', {
          targetId: viewerId,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      updatePeerMetrics();
      if (pc.connectionState === 'failed') {
        closePeer(viewerId);
      }
    };

    pc.oniceconnectionstatechange = () => {
      updatePeerMetrics();
    };

    try {
      await applySenderBitrate(pc);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('webrtc:offer', {
        targetId: viewerId,
        sdp: pc.localDescription,
      });
    } catch (err) {
      closePeer(viewerId);
      showError(`Failed to establish stream with a viewer: ${err.message}`);
    }
  }

  async function startSharing() {
    if (!checkSecureScreenSupport()) return;
    clearError();

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia(buildDisplayConstraints());
      } catch (constraintErr) {
        if (constraintErr.name === 'OverconstrainedError' || constraintErr.name === 'TypeError') {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: els.audioToggle.checked,
          });
        } else {
          throw constraintErr;
        }
      }

      localStream = stream;
      const [videoTrack] = localStream.getVideoTracks();
      if (videoTrack && 'contentHint' in videoTrack) {
        videoTrack.contentHint = 'detail';
      }

      if (videoTrack) {
        videoTrack.addEventListener('ended', () => {
          stopSharing();
        });
      }

      els.previewVideo.srcObject = localStream;
      await els.previewVideo.play().catch(() => {});

      const meta = getStreamMetadata(localStream);
      updatePreviewUI(true, meta);
      setBroadcastStatus(true);
      socket.emit('host:start', meta);
    } catch (err) {
      if (err.name === 'NotAllowedError') {
        showError('Screen sharing permission was canceled or denied.');
      } else if (err.name === 'NotFoundError') {
        showError('No screen or window capture source was found.');
      } else {
        showError(`Could not start screen sharing: ${err.message || err.name}`);
      }
      stopSharing(false);
    }
  }

  function stopSharing(notifyServer = true) {
    closeAllPeers();

    if (localStream) {
      for (const track of localStream.getTracks()) {
        track.stop();
      }
      localStream = null;
    }

    els.previewVideo.srcObject = null;
    updatePreviewUI(false);
    setBroadcastStatus(false);

    if (notifyServer && socket.connected) {
      socket.emit('host:stop');
    }
  }

  els.startBtn.addEventListener('click', startSharing);
  els.stopBtn.addEventListener('click', () => stopSharing(true));

  els.pinAuthForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const enteredPin = els.pinInput.value.trim();
    if (!enteredPin) return;
    hostPin = enteredPin;
    sessionStorage.setItem('lancast_host_pin', hostPin);
    clearError();
    socket.auth = { role: 'host', hostPin };
    socket.disconnect();
    socket.connect();
  });

  // Socket.IO lifecycle & signaling
  socket.on('connect', () => {
    setServerStatus('connected', 'Server Connected');
  });

  socket.on('disconnect', (reason) => {
    isHostAuthorized = false;
    setServerStatus('connecting', 'Reconnecting...');
    if (reason === 'io server disconnect' && els.pinAuthCard.style.display === 'none') {
      showError('Disconnected by server.');
    }
  });

  socket.on('connect_error', () => {
    setServerStatus('error', 'Server Offline');
    showError('Cannot reach the signaling server. Ensure the backend is running.');
  });

  socket.on('host:auth-required', ({ message }) => {
    isHostAuthorized = false;
    els.startBtn.disabled = true;
    els.pinAuthCard.style.display = 'block';
    setServerStatus('connecting', 'PIN Required');
    if (message) clearError();
  });

  socket.on('host:error', ({ code, message }) => {
    isHostAuthorized = false;
    els.startBtn.disabled = true;
    if (code === 'INVALID_PIN') {
      sessionStorage.removeItem('lancast_host_pin');
      hostPin = '';
      els.pinAuthCard.style.display = 'block';
      setServerStatus('error', 'Invalid PIN');
    } else {
      setServerStatus('error', 'Host Blocked');
    }
    showError(message || 'Host authorization failed.');
  });

  socket.on('host:registered', ({ viewerIds, iceServers: serverIce }) => {
    isHostAuthorized = true;
    if (Array.isArray(serverIce)) {
      iceServers = serverIce;
    }
    els.pinAuthCard.style.display = 'none';
    clearError();
    if (!localStream && checkSecureScreenSupport()) {
      els.startBtn.disabled = false;
    }
    if (localStream) {
      // Re-sync broadcast state after a temporary socket reconnect
      const meta = getStreamMetadata(localStream);
      socket.emit('host:start', meta);
      if (Array.isArray(viewerIds)) {
        viewerIds.forEach((id) => createAndSendOffer(id));
      }
    }
  });

  socket.on('host:viewer-list', ({ viewerIds }) => {
    if (!localStream || !Array.isArray(viewerIds)) return;
    viewerIds.forEach((viewerId) => {
      createAndSendOffer(viewerId);
    });
  });

  socket.on('host:viewer-joined', ({ viewerId }) => {
    if (!localStream || !viewerId) return;
    createAndSendOffer(viewerId);
  });

  socket.on('host:viewer-left', ({ viewerId }) => {
    closePeer(viewerId);
  });

  socket.on('webrtc:answer', async ({ senderId, sdp }) => {
    const entry = peers.get(senderId);
    if (!entry || !sdp) return;

    try {
      await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      while (entry.pendingCandidates.length > 0) {
        const candidate = entry.pendingCandidates.shift();
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    } catch (err) {
      showError(`WebRTC handshake error with viewer: ${err.message}`);
    }
  });

  socket.on('webrtc:ice-candidate', async ({ senderId, candidate }) => {
    const entry = peers.get(senderId);
    if (!entry || !candidate) return;

    try {
      if (entry.pc.remoteDescription) {
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        entry.pendingCandidates.push(candidate);
      }
    } catch {
      // Ignore stale ICE candidates
    }
  });

  socket.on('room:state', (snapshot) => {
    if (!snapshot) return;
    els.viewerCountValue.textContent = String(snapshot.viewerCount ?? 0);
    setBroadcastStatus(Boolean(snapshot.isBroadcasting));
  });

  window.addEventListener('beforeunload', () => {
    stopSharing(true);
  });

  checkSecureScreenSupport();
  loadNetworkInfo();
})();
