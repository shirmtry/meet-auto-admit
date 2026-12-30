(function () {
  'use strict';

  if (globalThis.__meetAutoAdmitContentV1 || !globalThis.MeetAutoCore || !globalThis.MeetAdmission) return;
  globalThis.__meetAutoAdmitContentV1 = true;

  const core = globalThis.MeetAutoCore;
  const admission = globalThis.MeetAdmission;
  let settings = { enabled: false };
  let stopped = false;
  let pendingTick = null;
  let attempts = 0;
  let lastActionAt = null;
  let lastActionLabel = '';
  let lastClickAt = 0;
  let lastStatusAt = 0;
  let lastStatusSignature = '';
  let previousMeetingCode = core.getMeetingCode(location.href);
  const clickedAt = new WeakMap();

  function runtimeAvailable() {
    try { return Boolean(chrome.runtime && chrome.runtime.id); } catch (_) { return false; }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    clearInterval(pollTimer);
    clearTimeout(pendingTick);
    try { chrome.storage.onChanged.removeListener(onSettingsChanged); } catch (_) { /* reloaded extension */ }
    window.removeEventListener('pageshow', queueTick);
    document.removeEventListener('visibilitychange', queueTick);
  }

  function report(now, meetingCode, inCall, phase, force) {
    const signature = [meetingCode, inCall, phase, attempts, lastActionAt, lastActionLabel].join('|');
    if (!force && signature === lastStatusSignature && now - lastStatusAt < 8000) return;
    lastStatusSignature = signature;
    lastStatusAt = now;
    try {
      const result = chrome.runtime.sendMessage({
        type: 'STATUS',
        payload: { meetingCode, inCall, phase, attempts, lastActionAt, lastActionLabel, updatedAt: now }
      });
      if (result && typeof result.catch === 'function') result.catch(() => {
        if (!runtimeAvailable()) stop();
      });
    } catch (_) { if (!runtimeAvailable()) stop(); }
  }

  function clickAction(action, now) {
    if (!action || now - lastClickAt < 900) return false;
    const lastButtonClick = clickedAt.get(action.button) || 0;
    const cooldown = action.kind === 'view-requests' ? 12000 : 3500;
    if (now - lastButtonClick < cooldown) return false;
    if (!action.button.isConnected || !admission.isVisible(action.button)) return false;
    // Use DOM click in the isolated world. The extension never opens microphone/camera.
    try {
      action.button.click();
      clickedAt.set(action.button, now);
      lastClickAt = now;
      lastActionAt = now;
      lastActionLabel = action.kind === 'stay-in-call' ? 'Giữ cuộc gọi đang mở' :
        action.kind === 'view-requests' ? 'Mở danh sách yêu cầu tham gia' :
          action.kind === 'admit-all' ? 'Đã bấm cho phép tất cả' : 'Đã bấm cho phép';
      if (action.kind === 'admit' || action.kind === 'admit-all') attempts += 1;
      return true;
    } catch (_) {
      clickedAt.set(action.button, now);
      lastClickAt = now;
      return false;
    }
  }

  function tick() {
    pendingTick = null;
    if (stopped) return;
    if (!runtimeAvailable()) { stop(); return; }
    const now = Date.now();
    const meetingCode = core.getMeetingCode(location.href);
    if (meetingCode !== previousMeetingCode) {
      attempts = 0;
      lastActionAt = null;
      lastActionLabel = '';
      previousMeetingCode = meetingCode;
    }
    const phase = core.getPhase(settings, meetingCode, now);
    const inCall = admission.isInCall(document);
    let acted = false;
    if (inCall && (phase === 'active' || phase === 'scheduled')) {
      if (settings.stayInCall) {
        const stay = admission.findStayInCallAction(document, button =>
          now - (clickedAt.get(button) || 0) >= 3500);
        acted = clickAction(stay, now);
      }
      if (!acted && phase === 'active') {
        const action = admission.findAdmissionAction(document, button =>
          now - (clickedAt.get(button) || 0) >= 3500);
        acted = clickAction(action, now);
      }
    }
    report(now, meetingCode, inCall, phase, acted);
  }

  function queueTick() {
    if (!stopped && pendingTick === null) pendingTick = setTimeout(tick, 180);
  }

  function onSettingsChanged(changes, areaName) {
    if (areaName === 'local' && changes.settings) {
      settings = changes.settings.newValue || { enabled: false };
      queueTick();
    }
  }

  const observer = new MutationObserver(queueTick);
  observer.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-label', 'aria-hidden', 'aria-disabled', 'disabled', 'hidden']
  });
  const pollTimer = setInterval(tick, 1000);
  chrome.storage.onChanged.addListener(onSettingsChanged);
  window.addEventListener('pageshow', queueTick);
  document.addEventListener('visibilitychange', queueTick);
  chrome.storage.local.get('settings').then(value => {
    settings = value.settings || { enabled: false };
    tick();
  }).catch(() => { if (!runtimeAvailable()) stop(); });
})();
