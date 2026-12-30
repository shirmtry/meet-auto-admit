"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");
const now = Date.parse("2026-12-30T09:00:00Z");
const enabled = {...core.DEFAULT_SETTINGS, enabled: true, meetingCode: "abc-defg-hij"};

test("Meet code accepts canonical code and trusted HTTPS URLs", () => {
  for (const value of ["abc-defg-hij", " ABC-DEFG-HIJ ", "https://meet.google.com/abc-defg-hij?authuser=1#x", "https://meet.google.com/abc-defg-hij/"]) {
    assert.equal(core.getMeetingCode(value), "abc-defg-hij", value);
  }
});

test("Meet code rejects lookalike origins, credentials and unrelated paths", () => {
  for (const value of ["https://meet.google.com.evil.test/abc-defg-hij", "https://evil.test/?https://meet.google.com/abc-defg-hij", "http://meet.google.com/abc-defg-hij", "https://owner@meet.google.com/abc-defg-hij", "https://meet.google.com:8443/abc-defg-hij", "https://meet.google.com/lookup/example", "https://meet.google.com/abc-defg-hij/more", "javascript:alert(1)", ""]) {
    assert.equal(core.getMeetingCode(value), null, value);
  }
});

test("phases isolate rooms and honor start and end boundaries", () => {
  const settings = {...enabled, startAt: now + 1_000, endAt: now + 2_000};
  assert.equal(core.getPhase(settings, "abc-defg-hij", now), "scheduled");
  assert.equal(core.getPhase(settings, "abc-defg-hij", now + 1_000), "active");
  assert.equal(core.getPhase(settings, "abc-defg-hij", now + 1_999), "active");
  assert.equal(core.getPhase(settings, "abc-defg-hij", now + 2_000), "expired");
  assert.equal(core.getPhase(settings, "xyz-uvwx-rst", now + 1_000), "other-meeting");
  assert.equal(core.getPhase(settings, null, now + 1_000), "other-meeting");
  assert.equal(core.getPhase({...settings, enabled: false}, "abc-defg-hij", now + 1_000), "disabled");
});

test("validation canonicalizes input without preserving foreign fields", () => {
  const input = {...enabled, meetingCode: "https://meet.google.com/ABC-DEFG-HIJ", unknown: "discard"};
  const output = core.validateSettings(input, now);
  assert.equal(output.meetingCode, "abc-defg-hij");
  assert.equal(output.startAt, null);
  assert.equal(output.keepAwake, true);
  assert.equal(output.stayInCall, true);
  assert.equal(output.schemaVersion, 1);
  assert.ok(!Object.hasOwn(output, "unknown"));
  assert.notEqual(output, input);
});

test("validation rejects bad schedules and invalid enabled settings", () => {
  for (const value of [null, [], {}, {...enabled, meetingCode: "garbage"}, {...enabled, startAt: "tomorrow"}, {...enabled, startAt: NaN}, {...enabled, startAt: 1.5}, {...enabled, startAt: now + 2_000, endAt: now + 1_000}, {...enabled, endAt: now}, {...enabled, endAt: now - 1_000}]) {
    assert.throws(() => core.validateSettings(value, now));
  }
  assert.doesNotThrow(() => core.validateSettings({...enabled, endAt: now + 1}, now));
  assert.doesNotThrow(() => core.validateSettings({...enabled, enabled: false, endAt: now - 1_000}, now));
});

test("Vietnamese normalization retains semantic words", () => {
  assert.equal(core.normalizeText("  CHO PHÉP   TẤT CẢ "), "cho phep tat ca");
  assert.equal(core.normalizeText("Đang đợi"), "dang doi");
});
