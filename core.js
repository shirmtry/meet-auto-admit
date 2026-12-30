(function (root) {
  'use strict';
  const DEFAULT_SETTINGS = Object.freeze({
    schemaVersion: 1, enabled: false, meetingCode: '', startAt: null, endAt: null,
    keepAwake: true, stayInCall: true
  });
  function normalizeText(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function getMeetingCode(value) {
    const text = String(value ?? '').trim().toLowerCase();
    if (/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(text)) return text;
    try {
      const url = new URL(text);
      if (url.protocol !== 'https:' || url.hostname !== 'meet.google.com' || url.port || url.username || url.password) return null;
      const match = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/.exec(url.pathname);
      return match ? match[1] : null;
    } catch { return null; }
  }
  function getPhase(settings, meetingCode, now = Date.now()) {
    if (!settings?.enabled) return 'disabled';
    if (!meetingCode || settings.meetingCode !== meetingCode) return 'other-meeting';
    if (settings.endAt !== null && settings.endAt <= now) return 'expired';
    if (settings.startAt !== null && settings.startAt > now) return 'scheduled';
    return 'active';
  }
  function validateSettings(input, now = Date.now()) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Cấu hình không hợp lệ.');
    if (typeof input.enabled !== 'boolean') throw new Error('Trạng thái bật/tắt không hợp lệ.');
    const meetingCode = getMeetingCode(input.meetingCode) || '';
    if (input.enabled && !meetingCode) throw new Error('Nhập link Google Meet hoặc mã phòng dạng abc-defg-hij.');
    const time = (value, label) => {
      if (value == null || value === '') return null;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > 8640000000000000) {
        throw new Error(label + ' không hợp lệ.');
      }
      return value;
    };
    const startAt = time(input.startAt, 'Giờ bắt đầu');
    const endAt = time(input.endAt, 'Giờ kết thúc');
    if (startAt !== null && endAt !== null && endAt <= startAt) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
    if (input.enabled && endAt !== null && endAt <= now) throw new Error('Giờ kết thúc đã qua. Chọn lại ngày và giờ.');
    return {schemaVersion: 1, enabled: input.enabled, meetingCode, startAt, endAt,
      keepAwake: input.keepAwake !== false, stayInCall: input.stayInCall !== false};
  }
  const api = Object.freeze({DEFAULT_SETTINGS, normalizeText, getMeetingCode, getPhase, validateSettings});
  root.MeetAutoCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
