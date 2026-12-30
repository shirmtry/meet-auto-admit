(() => {
  'use strict';
  const core = globalThis.MeetAutoCore;
  const $ = (id) => document.getElementById(id);
  const els = Object.fromEntries(['settings-form','meeting','use-current','start-at','start-fields','schedule-description','end-enabled','end-at','end-fields','keep-awake','stay-in-call','feedback','save','stop','open-meeting','status-title','status-detail','status-dot','attempt-count','local-clock','power-badge'].map((id) => [id, $(id)]));
  let savedSettings = null;
  let busy = false;
  let initialized = false;
  let feedbackTimer;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dateFormat = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  function toLocalInput(time) {
    const date = new Date(time);
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function startMode() { return document.querySelector('input[name="start-mode"]:checked').value; }

  function updateMode() {
    const scheduled = startMode() === 'scheduled';
    els['start-fields'].hidden = !scheduled;
    els['start-at'].required = scheduled;
    els['end-fields'].hidden = !els['end-enabled'].checked;
    els['end-at'].required = els['end-enabled'].checked;
    els.save.textContent = scheduled ? 'Bật theo lịch' : 'Bật tự duyệt';
    const time = new Date(els['start-at'].value).getTime();
    els['schedule-description'].textContent = Number.isFinite(time)
      ? `${dateFormat.format(time)} · ${zone}. Kiểm tra đúng ngày và giờ.`
      : `Giờ trên máy: ${zone}.`;
  }

  function feedback(message, error = false) {
    clearTimeout(feedbackTimer);
    els.feedback.textContent = message;
    els.feedback.classList.toggle('error', error);
    els.feedback.hidden = false;
    if (!error) feedbackTimer = setTimeout(() => { els.feedback.hidden = true; }, 7000);
  }

  function setBusy(value) {
    busy = value;
    for (const id of ['save','stop','use-current','open-meeting']) els[id].disabled = value;
    if (!value) els.stop.disabled = !savedSettings?.enabled;
  }

  async function request(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || 'Không kết nối được extension. Thử mở lại cửa sổ này.');
    return response;
  }

  async function currentCode() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return core.getMeetingCode(tab?.url || '');
  }

  function initialValues(settings) {
    let suggestion = new Date();
    suggestion.setHours(16, 25, 0, 0);
    if (suggestion.getTime() <= Date.now()) {
      suggestion = new Date(Date.now() + 5 * 60_000);
      suggestion.setSeconds(0, 0);
    }
    els.meeting.value = settings.meetingCode || '';
    const startAt = settings.startAt || suggestion.getTime();
    els['start-at'].value = toLocalInput(startAt);
    const selectedMode = settings.meetingCode && !settings.startAt ? 'now' : 'scheduled';
    document.querySelector(`input[name="start-mode"][value="${selectedMode}"]`).checked = true;
    els['end-enabled'].checked = Boolean(settings.endAt);
    els['end-at'].value = toLocalInput(settings.endAt || Math.max(startAt, Date.now()) + 2 * 60 * 60_000);
    els['keep-awake'].checked = settings.keepAwake !== false;
    els['stay-in-call'].checked = settings.stayInCall !== false;
    updateMode();
  }

  function renderStatus(state) {
    const settings = state.settings;
    const phase = core.getPhase(settings, settings.meetingCode, Date.now());
    const reports = (state.reports || []).filter((report) => report.meetingCode === settings.meetingCode);
    const fresh = reports.filter((report) => Date.now() - report.updatedAt < 30_000);
    const report = fresh.find((item) => item.inCall) || fresh.sort((a,b) => b.updatedAt - a.updatedAt)[0];
    let title = 'Đã tắt tự duyệt';
    let detail = 'Chọn phòng và bật tự duyệt trước khi rời máy.';
    let dot = '';
    if (phase === 'expired') {
      title = 'Đã hết giờ nhận khách';
      detail = 'Sửa lịch và bật lại nếu bạn muốn tiếp tục.';
    } else if (settings.enabled) {
      if (phase === 'scheduled') {
        title = 'Đã hẹn giờ';
        detail = `Bắt đầu ${dateFormat.format(settings.startAt)}. `;
        dot = 'scheduled';
      } else {
        title = 'Đang bật tự duyệt';
        detail = '';
        dot = 'active';
      }
      if (!report) {
        title = phase === 'scheduled' ? 'Đã hẹn giờ · cần mở Meet' : 'Chưa nhận tín hiệu từ Meet';
        detail += 'Mở đúng phòng, vào cuộc họp bằng tài khoản chủ phòng, và tải lại tab nếu vừa cài extension.';
        dot = 'warning';
      } else if (!report.inCall) {
        title = phase === 'scheduled' ? 'Đã hẹn giờ · chưa vào phòng' : 'Cần tham gia cuộc họp';
        detail += 'Tab Meet đang mở. Hãy bấm tham gia và dùng tài khoản có quyền nhận khách.';
        dot = 'warning';
      } else {
        detail += phase === 'scheduled' ? 'Tab đang ở trong cuộc họp; để tab mở và máy có mạng.' : 'Đang ở trong cuộc họp. Extension tìm nút nhận khách khi có yêu cầu.';
      }
    }
    els['status-title'].textContent = title;
    els['status-detail'].textContent = detail;
    els['status-dot'].className = `dot ${dot}`;
    const attempts = reports.reduce((total, item) => total + (Number(item.attempts) || 0), 0);
    els['attempt-count'].textContent = `${attempts} lần bấm nhận khách`;
    els['power-badge'].hidden = !state.powerActive;
    els['local-clock'].textContent = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(Date.now());
    if (!busy) els.stop.disabled = !settings.enabled;
  }

  async function refresh() {
    try {
      const state = await request({ type: 'GET_STATE' });
      savedSettings = state.settings;
      if (!initialized) {
        initialValues(savedSettings);
        initialized = true;
        if (!savedSettings.meetingCode) {
          const code = await currentCode();
          if (code && !els.meeting.value) els.meeting.value = code;
        }
      }
      renderStatus(state);
    } catch (error) {
      els['status-title'].textContent = 'Chưa kết nối được extension';
      els['status-detail'].textContent = error.message;
      els['status-dot'].className = 'dot warning';
    }
  }

  function readDraft() {
    const meetingCode = core.getMeetingCode(els.meeting.value.trim());
    if (!meetingCode) throw new Error('Nhập link Meet hoặc mã phòng dạng abc-defg-hij.');
    const scheduled = startMode() === 'scheduled';
    const startAt = scheduled ? new Date(els['start-at'].value).getTime() : null;
    const endAt = els['end-enabled'].checked ? new Date(els['end-at'].value).getTime() : null;
    const unchangedRunningStart = savedSettings?.enabled && savedSettings.startAt && toLocalInput(savedSettings.startAt) === els['start-at'].value;
    if (scheduled && (!Number.isFinite(startAt) || (startAt <= Date.now() && !unchangedRunningStart))) throw new Error('Giờ bắt đầu phải ở trong tương lai. Chọn “Ngay bây giờ” để bật ngay.');
    if (els['end-enabled'].checked && (!Number.isFinite(endAt) || endAt <= Math.max(startAt || 0, Date.now()))) throw new Error('Giờ tự dừng phải sau giờ bắt đầu và sau thời điểm hiện tại.');
    return { schemaVersion: 1, enabled: true, meetingCode, startAt, endAt, keepAwake: els['keep-awake'].checked, stayInCall: els['stay-in-call'].checked };
  }

  els['settings-form'].addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    try {
      const settings = readDraft();
      setBusy(true);
      const state = await request({ type: 'SAVE_SETTINGS', settings });
      savedSettings = state.settings;
      els.meeting.value = savedSettings.meetingCode;
      renderStatus(state);
      feedback(settings.startAt ? `Đã hẹn nhận khách lúc ${dateFormat.format(settings.startAt)}. Nhớ vào phòng trước khi đi.` : 'Đã bật tự duyệt. Giữ tab chủ phòng mở và máy có mạng.');
    } catch (error) { feedback(error.message, true); }
    finally { setBusy(false); }
  });

  els.stop.addEventListener('click', async () => {
    if (busy || !savedSettings) return;
    try {
      setBusy(true);
      const state = await request({ type: 'SAVE_SETTINGS', settings: { ...savedSettings, enabled: false } });
      savedSettings = state.settings;
      renderStatus(state);
      feedback('Đã tắt tự duyệt.');
    } catch (error) { feedback(error.message, true); }
    finally { setBusy(false); }
  });

  els['use-current'].addEventListener('click', async () => {
    try {
      const code = await currentCode();
      if (!code) throw new Error('Tab hiện tại chưa phải phòng Meet. Mở tab cuộc họp rồi thử lại, hoặc dán link vào ô bên trên.');
      els.meeting.value = code;
      feedback('Đã lấy mã phòng. Bấm bật để lưu thay đổi.');
    } catch (error) { feedback(error.message, true); }
  });

  els['open-meeting'].addEventListener('click', async () => {
    try {
      const meetingCode = core.getMeetingCode(els.meeting.value.trim());
      if (!meetingCode) throw new Error('Nhập link hoặc mã phòng Meet trước.');
      await request({ type: 'OPEN_MEETING', meetingCode });
    } catch (error) { feedback(error.message, true); }
  });
  document.querySelectorAll('input[name="start-mode"]').forEach((input) => input.addEventListener('change', updateMode));
  els['end-enabled'].addEventListener('change', updateMode);
  els['start-at'].addEventListener('change', updateMode);
  void refresh();
  const refreshInterval = setInterval(() => { if (!busy) void refresh(); }, 2500);
  window.addEventListener('pagehide', () => { clearInterval(refreshInterval); clearTimeout(feedbackTimer); });
})();
