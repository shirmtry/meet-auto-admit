"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../core.js");
const source = fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8");
const initialNow = Date.parse("2026-12-30T09:00:00Z");
const defaults = {...core.DEFAULT_SETTINGS, enabled: true, meetingCode: "abc-defg-hij"};
const popup = {id: "test-extension", url: "chrome-extension://test-extension/popup.html"};
const tab = {id: 7, windowId: 1, url: "https://meet.google.com/abc-defg-hij"};
const sender = {id: "test-extension", tab, frameId: 0};
const copy = value => structuredClone(value);

async function harness({settings=defaults, reports={}, tabs=[tab]}={}) {
  tabs = copy(tabs);
  let now = initialNow;
  const local = {settings: copy(settings)};
  const session = {reports: copy(reports)};
  const events = {};
  const calls = {keep: [], release: 0, alarms: new Map(), queries: [], tabsCreated: [], tabsUpdated: [], windowsUpdated: [], badge: ""};
  const event = name => ({addListener: fn => { events[name] = fn; }});
  const area = store => ({
    get: async key => ({[key]: copy(store[key])}),
    set: async object => Object.assign(store, copy(object))
  });
  const chrome = {
    runtime: {id: "test-extension", getURL: p => "chrome-extension://test-extension/" + p, onMessage: event("message"), onInstalled: event("installed"), onStartup: event("startup")},
    storage: {local: area(local), session: area(session)},
    tabs: {
      query: async filter => {calls.queries.push(filter); return copy(tabs);},
      create: async object => {calls.tabsCreated.push(object); return {id: 11, ...object};},
      update: async (id, object) => {calls.tabsUpdated.push({id, ...object}); return {...tabs.find(t => t.id === id), ...object};},
      onRemoved: event("removed"), onUpdated: event("updated")
    },
    windows: {update: async (id, object) => {calls.windowsUpdated.push({id, ...object});}},
    alarms: {clear: async name => calls.alarms.delete(name), create: async (name, alarm) => calls.alarms.set(name, alarm), onAlarm: event("alarm")},
    power: {requestKeepAwake: level => calls.keep.push(level), releaseKeepAwake: () => {calls.release++;}},
    action: {setBadgeText: async ({text}) => {calls.badge = text;}, setBadgeBackgroundColor: async () => {}, setTitle: async () => {}}
  };
  class FakeDate extends Date { static now() { return now; } }
  const context = vm.createContext({chrome, MeetAutoCore: core, importScripts: () => {}, Date: FakeDate, console});
  vm.runInContext(source, context, {filename: "background.js"});
  const drain = () => vm.runInContext("pending", context);
  const send = (message, origin=popup) => new Promise(resolve => events.message(message, origin, resolve));
  await drain();
  return {local, session, events, calls, tabs, send, drain, advance: ms => {now += ms;}};
}

test("service-worker restores schedule and keeps system awake only for fresh matching in-call tab", async () => {
  const settings = {...defaults, startAt: initialNow + 60000, endAt: initialNow + 120000};
  const h = await harness({settings, reports: {7: {tabId: 7, meetingCode: defaults.meetingCode, inCall: true, updatedAt: initialNow}}});
  assert.deepEqual(h.calls.keep, ["system"]);
  assert.equal(h.calls.badge, "HẸN");
  assert.equal(h.calls.alarms.get("meet-auto-start").when, settings.startAt);
  assert.equal(h.calls.alarms.get("meet-auto-end").when, settings.endAt);
  assert.equal(h.calls.alarms.get("meet-auto-watchdog").periodInMinutes, 0.5);
  assert.ok(h.calls.queries.every(filter => filter.url === "https://meet.google.com/*"));
  h.advance(45001);
  const stale = await h.send({type: "GET_STATE"});
  assert.equal(stale.powerActive, false);
  assert.equal(stale.reports.length, 0);
  assert.ok(h.calls.release > 0);
});

test("status accepts only own top-frame matching-room sender and overwrites untrusted timestamps", async () => {
  const h = await harness();
  const message = {type: "STATUS", payload: {meetingCode: defaults.meetingCode, inCall: true, attempts: 3, updatedAt: 9999999999999}};
  for (const origin of [{...sender, id: "other-extension"}, {...sender, frameId: 2}, {...sender, tab: {...tab, url: "https://evil.test/abc-defg-hij"}}]) {
    assert.equal((await h.send(message, origin)).ok, false);
  }
  assert.equal((await h.send({...message, payload: {...message.payload, meetingCode: "xyz-uvwx-rst"}}, sender)).ok, false);
  assert.equal((await h.send(message, sender)).ok, true);
  const state = await h.send({type: "GET_STATE"});
  assert.equal(state.reports.length, 1);
  assert.equal(state.reports[0].updatedAt, initialNow);
  assert.equal(state.reports[0].attempts, 3);
  assert.equal(state.powerActive, true);
});

test("popup is the only origin authorized to change settings or open a meeting", async () => {
  const h = await harness();
  const save = {type: "SAVE_SETTINGS", settings: {...defaults, enabled: false}};
  for (const origin of [sender, {...popup, id: "other-extension"}, {...popup, url: "chrome-extension://test-extension/other.html"}, {url: popup.url}]) {
    assert.equal((await h.send(save, origin)).ok, false);
    assert.equal(h.local.settings.enabled, true);
  }
  assert.equal((await h.send(save)).ok, true);
  assert.equal(h.local.settings.enabled, false);
  assert.equal((await h.send({type: "OPEN_MEETING", meetingCode: "https://evil.test/abc-defg-hij"})).ok, false);
  assert.equal(h.calls.tabsCreated.length, 0);
});

test("expiry, disabling and tab navigation release the wake request", async () => {
  const h = await harness({settings: {...defaults, endAt: initialNow + 1000}});
  await h.send({type: "STATUS", payload: {meetingCode: defaults.meetingCode, inCall: true}}, sender);
  assert.equal((await h.send({type: "GET_STATE"})).powerActive, true);
  h.advance(1000);
  h.events.alarm({name: "meet-auto-end"});
  await h.drain();
  assert.equal((await h.send({type: "GET_STATE"})).powerActive, false);
  const h2 = await harness();
  await h2.send({type: "STATUS", payload: {meetingCode: defaults.meetingCode, inCall: true}}, sender);
  assert.equal((await h2.send({type: "SAVE_SETTINGS", settings: {...defaults, enabled: false}})).powerActive, false);
  await h2.send({type: "SAVE_SETTINGS", settings: defaults});
  h2.tabs[0].url = "https://meet.google.com/xyz-uvwx-rst";
  h2.events.updated(7, {url: h2.tabs[0].url});
  await h2.drain();
  assert.equal((await h2.send({type: "GET_STATE"})).powerActive, false);
  assert.equal(Object.keys(h2.session.reports).length, 0);
});

test("open meeting reuses only exact matching Meet code", async () => {
  const h = await harness();
  const reused = await h.send({type: "OPEN_MEETING", meetingCode: defaults.meetingCode});
  assert.equal(reused.tabId, 7);
  assert.equal(h.calls.tabsCreated.length, 0);
  assert.equal(h.calls.tabsUpdated[0].active, true);
  assert.equal(h.calls.windowsUpdated[0].focused, true);
  const opened = await h.send({type: "OPEN_MEETING", meetingCode: "xyz-uvwx-rst"});
  assert.equal(opened.tabId, 11);
  assert.equal(h.calls.tabsCreated[0].url, "https://meet.google.com/xyz-uvwx-rst");
});
