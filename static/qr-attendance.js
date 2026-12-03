(() => {
  const config = window.YRCQrConfig;
  if (!config) return;

  const message = document.getElementById('scanMessage');
  const startButton = document.getElementById('scannerStart');
  const stopButton = document.getElementById('scannerStop');
  const switchButton = document.getElementById('cameraSwitch');
  const torchButton = document.getElementById('torchToggle');
  const retryButton = document.getElementById('retryScan');
  const badge = document.getElementById('sessionBadge');
  const formToken = config.csrfToken;
  const deviceKey = (() => {
    const key = `yrc-qr-device-${config.eventId}`;
    try {
      let value = localStorage.getItem(key);
      if (!value) {
        value = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
        localStorage.setItem(key, value);
      }
      return value.toLowerCase();
    } catch (_) {
      return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`.toLowerCase();
    }
  })();
  const deviceLabel = (() => {
    const ua = navigator.userAgent;
    const platform = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Macintosh|Mac OS/i.test(ua) ? 'Mac' : 'Browser';
    const browser = /Edg\//i.test(ua) ? 'Edge' : /Firefox\//i.test(ua) ? 'Firefox' : /CriOS|Chrome\//i.test(ua) ? 'Chrome' : /Safari\//i.test(ua) ? 'Safari' : 'Web';
    return `${browser} on ${platform}`;
  })();

  let scanner = null;
  let cameraList = [];
  let cameraIndex = 0;
  let scannerRunning = false;
  let requestPending = false;
  let sessionActive = true;
  let torchOn = false;
  let lastPayload = '';
  let lastPayloadAt = 0;

  function showMessage(text, type = '') {
    message.textContent = text;
    message.className = `qr-message ${type}`.trim();
  }

  async function postForm(url, fields = {}) {
    const body = new URLSearchParams({ _csrf_token: formToken, device_key: deviceKey, device_label: deviceLabel, ...fields });
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'Accept': 'application/json' }, body });
    let data;
    try { data = await response.json(); }
    catch (_) { throw new Error('The server response could not be read.'); }
    return { response, data };
  }

  function renderList(target, rows, emptyText, renderRow) {
    target.replaceChildren();
    if (!rows || !rows.length) {
      const li = document.createElement('li');
      li.className = 'qr-muted';
      li.textContent = emptyText;
      target.append(li);
      return;
    }
    rows.forEach(row => target.append(renderRow(row)));
  }

  async function refreshStatus() {
    if (!sessionActive) return;
    try {
      const response = await fetch(config.statusUrl, { credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' } });
      const data = await response.json();
      if (data.status === 'CLOSED') {
        sessionActive = false;
        badge.textContent = 'SESSION CLOSED';
        badge.className = 'badge absent';
        if (scannerRunning) await stopScanner(false);
        showMessage('ATTENDANCE SESSION CLOSED. Scanning has stopped.', 'error');
        return;
      }
      if (data.status !== 'ACTIVE') throw new Error('Session status unavailable.');
      document.getElementById('registeredCount').textContent = data.registered;
      document.getElementById('presentCount').textContent = data.present;
      document.getElementById('absentCount').textContent = data.absent;
      document.getElementById('pendingCount').textContent = data.not_yet_present;
      renderList(document.getElementById('recentList'), data.recent, 'No scans recorded in this session.', row => {
        const li = document.createElement('li');
        const left = document.createElement('span');
        const name = document.createElement('strong'); name.textContent = row.name;
        const detail = document.createElement('small'); detail.textContent = `${row.register_no} · ${row.coordinator}`;
        left.append(name, detail);
        const time = document.createElement('small'); time.textContent = row.scanned_at || '';
        li.append(left, time);
        return li;
      });
      renderList(document.getElementById('deviceList'), data.devices, 'No coordinator devices active in the last minute.', row => {
        const li = document.createElement('li');
        const left = document.createElement('span');
        const name = document.createElement('strong'); name.textContent = row.coordinator;
        const detail = document.createElement('small'); detail.textContent = row.label;
        left.append(name, detail);
        const seen = document.createElement('small'); seen.textContent = `Active · ${row.last_seen || ''}`;
        li.append(left, seen);
        return li;
      });
    } catch (_) {
      showMessage('CONNECTION ERROR. Attendance status could not be refreshed.', 'error');
    }
  }

  async function heartbeat() {
    if (!sessionActive) return;
    try { await postForm(config.presenceUrl); } catch (_) { /* The status poll will show connection loss. */ }
  }

  async function recordScan(payload) {
    const now = Date.now();
    if (!sessionActive || requestPending || (payload === lastPayload && now - lastPayloadAt < 2200)) return;
    lastPayload = payload;
    lastPayloadAt = now;
    requestPending = true;
    retryButton.classList.add('qr-hidden');
    try {
      const { data } = await postForm(config.scanUrl, { register_no: payload });
      if (data.status === 'SUCCESS') {
        showMessage(`PRESENT · ${data.name} (${data.register_no})`, 'success');
        if (navigator.vibrate) navigator.vibrate(70);
      } else if (data.status === 'DUPLICATE') {
        showMessage(`ALREADY CHECKED IN · ${data.name} (${data.register_no})`, '');
      } else if (data.status === 'NOT_FOUND') {
        showMessage('STUDENT NOT FOUND. Check the ID card and try again.', 'error');
      } else if (data.status === 'INVALID_QR') {
        showMessage('INVALID QR CODE. Scan the registration number QR on the university ID.', 'error');
      } else if (data.status === 'NOT_ELIGIBLE') {
        showMessage('This student record is inactive and cannot be checked in.', 'error');
      } else if (data.status === 'AMBIGUOUS') {
        showMessage('RECORD NEEDS REVIEW. More than one student has this registration number.', 'error');
      } else if (data.status === 'CLOSED') {
        sessionActive = false;
        showMessage('ATTENDANCE SESSION CLOSED.', 'error');
        if (scannerRunning) await stopScanner(false);
      } else {
        throw new Error('The scan could not be confirmed.');
      }
      refreshStatus();
    } catch (_) {
      lastPayload = payload;
      lastPayloadAt = 0;
      retryButton.classList.remove('qr-hidden');
      showMessage('CONNECTION ERROR. Attendance was not confirmed. Retry this scan.', 'error');
    } finally {
      requestPending = false;
    }
  }

  async function startScanner(cameraId = null) {
    if (!sessionActive || scannerRunning) return;
    if (!window.Html5Qrcode) {
      showMessage('Scanner library could not load. Check the connection and reload this page.', 'error');
      return;
    }
    scanner = scanner || new Html5Qrcode('qr-reader', { verbose: false, formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE] });
    const config = { fps: 10, qrbox: (width, height) => { const size = Math.min(width, height, 320); return { width: size, height: size }; }, aspectRatio: 1.333333 };
    try {
      await scanner.start(cameraId || { facingMode: 'environment' }, config, text => recordScan(text), () => {});
      scannerRunning = true;
      startButton.disabled = true;
      stopButton.disabled = false;
      showMessage('SCANNER READY. Hold the university ID QR in the camera view.');
      try {
        cameraList = await Html5Qrcode.getCameras();
        const activeLabel = scanner.getRunningTrackSettings().deviceId;
        cameraIndex = Math.max(0, cameraList.findIndex(camera => camera.id === activeLabel));
        switchButton.disabled = cameraList.length < 2;
      } catch (_) { switchButton.disabled = true; }
      try {
        const torch = scanner.getRunningTrackCameraCapabilities().torchFeature();
        if (torch.isSupported()) torchButton.classList.remove('qr-hidden');
      } catch (_) { torchButton.classList.add('qr-hidden'); }
    } catch (error) {
      scannerRunning = false;
      startButton.disabled = false;
      stopButton.disabled = true;
      const text = String(error || '').toLowerCase();
      showMessage(text.includes('permission') || text.includes('denied') ? 'CAMERA PERMISSION DENIED. Allow camera access in browser settings, then try again.' : 'CAMERA UNAVAILABLE. Check permissions, HTTPS, and that another app is not using the camera.', 'error');
    }
  }

  async function stopScanner(showStatus = true) {
    if (scanner && scannerRunning) {
      try { await scanner.stop(); } catch (_) { /* Camera may already have stopped. */ }
    }
    scannerRunning = false;
    torchOn = false;
    torchButton.setAttribute('aria-pressed', 'false');
    startButton.disabled = !sessionActive;
    stopButton.disabled = true;
    switchButton.disabled = true;
    if (showStatus && sessionActive) showMessage('Scanner stopped.');
  }

  startButton.addEventListener('click', () => startScanner());
  stopButton.addEventListener('click', () => stopScanner());
  switchButton.addEventListener('click', async () => {
    if (!cameraList.length || !scannerRunning) return;
    const next = (cameraIndex + 1) % cameraList.length;
    try {
      await scanner.stop();
      scannerRunning = false;
      cameraIndex = next;
      await startScanner(cameraList[cameraIndex].id);
    } catch (_) { showMessage('Could not switch cameras. Continue with the current camera or restart the scanner.', 'error'); }
  });
  torchButton.addEventListener('click', async () => {
    try {
      const torch = scanner.getRunningTrackCameraCapabilities().torchFeature();
      if (!torch.isSupported()) throw new Error('unsupported');
      await torch.apply(!torchOn);
      torchOn = !torchOn;
      torchButton.setAttribute('aria-pressed', String(torchOn));
      torchButton.textContent = torchOn ? 'Turn flashlight off' : 'Turn flashlight on';
    } catch (_) { showMessage('Flashlight control is not available on this camera.', 'error'); }
  });
  retryButton.addEventListener('click', () => recordScan(lastPayload));

  heartbeat();
  refreshStatus();
  window.setInterval(refreshStatus, 3000);
  window.setInterval(heartbeat, 15000);
  window.addEventListener('pagehide', () => { if (scanner && scannerRunning) scanner.stop().catch(() => {}); });
})();
