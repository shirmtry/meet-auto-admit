/* global chrome, importScripts, MeetAutoCore */
'use strict';
importScripts('core.js');

const {DEFAULT_SETTINGS, validateSettings, getMeetingCode, getPhase} = MeetAutoCore;
const HEARTBEAT_MAX_AGE = 45000;
const WATCHDOG = 'meet-auto-watchdog';
const START = 'meet-auto-start';
const END = 'meet-auto-end';
let powerActive = false;
let pending = Promise.resolve();

function serialize(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

async function readSettings() {
  const stored = (await chrome.storage.local.get('settings')).settings;
  if (!stored) return {...DEFAULT_SETTINGS};
  try { return validateSettings(stored, 0); }
  catch { return {...DEFAULT_SETTINGS}; }
}

async function readReports() {
  return (await chrome.storage.session.get('reports')).reports || {};
}

async function refresh() {
  const settings = await readSettings();
  const reports = await readReports();
  const tabs = await chrome.tabs.query({url: 'https://meet.google.com/*'});
  const liveTabs = new Map(tabs.map(tab => [String(tab.id), tab]));
  const now = Date.now();
  const valid = Object.create(null);
  for (const [id, report] of Object.entries(reports)) {
    const tab = liveTabs.get(id);
    if (!tab || getMeetingCode(tab.url) !== report.meetingCode) continue;
    if (!Number.isFinite(report.updatedAt) || now - report.updatedAt > HEARTBEAT_MAX_AGE) continue;
    valid[id] = {...report, phase: getPhase(settings, report.meetingCode, now)};
  }
  await chrome.storage.session.set({reports: valid});
  const matching = Object.values(valid).filter(report => report.meetingCode === settings.meetingCode);
  const phase = getPhase(settings, settings.meetingCode, now);
  const shouldKeepAwake = settings.enabled && settings.keepAwake &&
    (phase === 'active' || phase === 'scheduled') && matching.some(report => report.inCall);
  // Reassert after service-worker restart: Chrome owns the request independently.
  if (shouldKeepAwake) chrome.power.requestKeepAwake('system');
  else chrome.power.releaseKeepAwake();
  powerActive = Boolean(shouldKeepAwake);
  const inCall = matching.some(report => report.inCall);
  const badge = !settings.enabled ? '' : phase === 'expired' ? 'HẾT' :
    !inCall ? '!' : phase === 'scheduled' ? 'HẸN' : 'ON';
  const color = badge === 'ON' ? '#087f5b' : badge === 'HẸN' ? '#2563eb' : '#b45309';
  await Promise.all([
    chrome.action.setBadgeText({text: badge}),
    chrome.action.setBadgeBackgroundColor({color}),
    chrome.action.setTitle({title: !settings.enabled ? 'Meet Tự Duyệt · Đã tắt' :
      phase === 'expired' ? 'Meet Tự Duyệt · Đã hết giờ' :
      !inCall ? 'Meet Tự Duyệt · Cần vào phòng bằng tài khoản chủ trì' :
      phase === 'scheduled' ? 'Meet Tự Duyệt · Đang chờ giờ bắt đầu' :
      'Meet Tự Duyệt · Đang tự bấm nhận khách'})
  ]);
  return {ok: true, settings, reports: Object.values(valid), powerActive};
}

async function setAlarms(settings) {
  await Promise.all([chrome.alarms.clear(START), chrome.alarms.clear(END)]);
  const now = Date.now();
  if (settings.enabled && settings.startAt > now) await chrome.alarms.create(START, {when: settings.startAt});
  if (settings.enabled && settings.endAt > now) await chrome.alarms.create(END, {when: settings.endAt});
  await chrome.alarms.create(WATCHDOG, {periodInMinutes: 0.5});
}

function isOwnPopup(sender) {
  return sender.id === chrome.runtime.id &&
    sender.url === chrome.runtime.getURL('popup.html');
}

async function handleMessage(message, sender) {
  if (message?.type === 'STATUS') {
    const meetingCode = getMeetingCode(sender.tab?.url);
    if (sender.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id) ||
        (sender.frameId !== undefined && sender.frameId !== 0) || !meetingCode ||
        message.payload?.meetingCode !== meetingCode) {
      return {ok: false, error: 'Nguồn trạng thái phòng không hợp lệ.'};
    }
    const payload = message.payload;
    const reports = await readReports();
    reports[String(sender.tab.id)] = {
      tabId: sender.tab.id, url: sender.tab.url, meetingCode,
      inCall: payload.inCall === true,
      attempts: Number.isSafeInteger(payload.attempts) && payload.attempts >= 0 ? payload.attempts : 0,
      lastActionAt: Number.isFinite(payload.lastActionAt) ? payload.lastActionAt : null,
      lastActionLabel: String(payload.lastActionLabel || '').slice(0, 160),
      updatedAt: Date.now()
    };
    await chrome.storage.session.set({reports});
    const state = await refresh();
    return {ok: true, powerActive: state.powerActive};
  }
  if (!isOwnPopup(sender)) return {ok: false, error: 'Chỉ bảng điều khiển của tiện ích được đổi cấu hình.'};
  switch (message?.type) {
    case 'GET_STATE': return refresh();
    case 'SAVE_SETTINGS': {
      const settings = validateSettings(message.settings);
      await chrome.storage.local.set({settings});
      await setAlarms(settings);
      return refresh();
    }
    case 'OPEN_MEETING': {
      const meetingCode = getMeetingCode(message.meetingCode);
      if (!meetingCode) throw new Error('Link Google Meet hoặc mã phòng không hợp lệ.');
      const tabs = await chrome.tabs.query({url: 'https://meet.google.com/*'});
      const existing = tabs.find(tab => getMeetingCode(tab.url) === meetingCode);
      const tab = existing ? await chrome.tabs.update(existing.id, {active: true}) :
        await chrome.tabs.create({url: 'https://meet.google.com/' + meetingCode});
      if (existing && Number.isInteger(existing.windowId)) await chrome.windows.update(existing.windowId, {focused: true});
      return {ok: true, tabId: tab.id};
    }
    default: return {ok: false, error: 'Yêu cầu không được hỗ trợ.'};
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  serialize(() => handleMessage(message, sender)).then(sendResponse,
    error => sendResponse({ok: false, error: error?.message || 'Không thể cập nhật tiện ích.'}));
  return true;
});

chrome.alarms.onAlarm.addListener(alarm => {
  if ([WATCHDOG, START, END].includes(alarm.name)) serialize(refresh);
});
chrome.tabs.onRemoved.addListener(tabId => {
  serialize(async () => {
    const reports = await readReports();
    delete reports[String(tabId)];
    await chrome.storage.session.set({reports});
    await refresh();
  });
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url && changeInfo.status !== 'loading') return;
  serialize(async () => {
    const reports = await readReports();
    if (!reports[String(tabId)]) return;
    delete reports[String(tabId)];
    await chrome.storage.session.set({reports});
    await refresh();
  });
});

async function initialize() {
  const settings = await readSettings();
  await setAlarms(settings);
  await refresh();
}
chrome.runtime.onInstalled.addListener(() => { serialize(initialize); });
chrome.runtime.onStartup.addListener(() => { serialize(initialize); });
serialize(initialize);
