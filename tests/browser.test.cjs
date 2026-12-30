"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {chromium} = require("playwright");
const root = path.resolve(__dirname, "..");
const defaults = {schemaVersion: 1, enabled: false, meetingCode: "abc-defg-hij", startAt: null, endAt: null, keepAwake: true, stayInCall: true};
function documentWith(body) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Meet fixture</title></head><body>' + body + '<script>window.fixtureClicks=[];document.addEventListener("click",function(e){const b=e.target.closest("button");if(b){window.fixtureClicks.push(b.id);if(b.dataset.remove==="yes")b.remove();}});</script></body></html>';
}
const leave = '<button id="leave" aria-label="Leave call">Leave</button>';

test("headless Chromium loads unpacked extension and exercises Meet fixtures", {timeout: 120000}, async (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "meet-admit-test-"));
  let context;
  try {
    let executablePath = chromium.executablePath();
    if (!fs.existsSync(executablePath)) {
      const cache = path.join(process.env.LOCALAPPDATA, "ms-playwright");
      const candidate = fs.readdirSync(cache).filter(n => /^chromium-\d+$/.test(n)).sort().reverse().map(n => path.join(cache, n, "chrome-win64", "chrome.exe")).find(p => fs.existsSync(p));
      if (!candidate) throw new Error("Chromium missing; run npx playwright install chromium");
      executablePath = candidate;
    }
    context = await chromium.launchPersistentContext(profile, {
      executablePath, headless: true, viewport: {width: 1100, height: 900},
      args: ["--disable-extensions-except=" + root, "--load-extension=" + root, "--no-first-run"]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).host;
    const page = await context.newPage();
    let fixture = documentWith(leave);
    await context.route("https://meet.google.com/**", route => route.fulfill({contentType: "text/html", body: fixture}));
    const setSettings = settings => worker.evaluate(settings => chrome.storage.local.set({settings}), {...defaults, ...settings});
    const load = async (body, code="abc-defg-hij") => {
      await setSettings({enabled: false});
      fixture = documentWith(body);
      await page.goto("https://meet.google.com/" + code);
      await page.waitForFunction(() => Array.isArray(window.fixtureClicks));
    };
    const clicks = () => page.evaluate(() => window.fixtureClicks);
    const waitClick = id => page.waitForFunction(id => window.fixtureClicks.includes(id), id, {timeout: 7000});

    await t.test("English request admits and never presses Deny", async () => {
      await load(leave + '<section><p>Alice wants to join this call</p><button id="deny">Deny entry</button><button id="admit" data-remove="yes">Admit</button></section>');
      await setSettings({enabled: true});
      await waitClick("admit");
      assert.deepEqual(await clicks(), ["admit"]);
    });

    await t.test("Vietnamese request and admit-all confirmation", async () => {
      await load('<button aria-label="Rời khỏi cuộc gọi">Thoát</button><section><p>An muốn tham gia cuộc họp</p><button id="admit-all" data-remove="yes">Cho phép tất cả</button></section>');
      await setSettings({enabled: true});
      await waitClick("admit-all");
      await page.evaluate(() => {
        document.querySelector("section").innerHTML = '<div role="dialog"><p>Admit everyone?</p><button id="confirm" data-remove="yes">Admit all</button></div>';
      });
      await waitClick("confirm");
      assert.deepEqual(await clicks(), ["admit-all", "confirm"]);
    });

    await t.test("current waiting-room labels and decorative icons are recognized", async () => {
      await load(leave + '<section id="waiting"><h2>Trong phòng chờ</h2><button id="waiting-one" data-remove="yes"><span aria-hidden="true">check</span>Cho phép tham gia</button></section>');
      await setSettings({enabled: true});
      await waitClick("waiting-one");
      await page.evaluate(() => { document.querySelector("#waiting").innerHTML = '<h2>Trong phòng chờ</h2><button id="waiting-all" data-remove="yes">Chấp nhận cho mọi người tham gia</button>'; });
      await waitClick("waiting-all");
      await page.evaluate(() => { document.querySelector("#waiting").innerHTML = '<h2>Waiting room</h2><button id="bring-one" data-remove="yes">Bring in</button>'; });
      await waitClick("bring-one");
      await page.evaluate(() => { document.querySelector("#waiting").innerHTML = '<h2>Waiting room</h2><button id="bring-all" data-remove="yes">Bring everyone in</button>'; });
      await waitClick("bring-all");
      assert.deepEqual(await clicks(), ["waiting-one", "waiting-all", "bring-one", "bring-all"]);
    });

    await t.test("wrong room, prejoin and disabled never admit", async () => {
      await load(leave + '<section><p>Alice wants to join</p><button id="admit">Admit</button></section>', "xyz-uvwx-rst");
      await setSettings({enabled: true});
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), []);
      await load('<section><p>Alice wants to join</p><button id="admit">Admit</button></section>');
      await setSettings({enabled: true});
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), []);
      await load(leave + '<section><p>Alice wants to join</p><button id="admit">Admit</button></section>');
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), []);
    });

    await t.test("unrelated Allow cannot borrow sibling request text", async () => {
      await load(leave + '<main><section><p>Chat message: Alice wants to join next week</p></section><section aria-label="Settings"><p>Allow external resources?</p><button id="unrelated">Allow</button></section></main>');
      await setSettings({enabled: true});
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), []);
    });

    await t.test("hidden and disabled buttons never click", async () => {
      await load(leave + '<section><p>Alice wants to join</p><button id="hidden" style="display:none">Admit</button><button id="disabled" disabled>Admit</button><button id="aria-disabled" aria-disabled="true">Admit all</button></section>');
      await setSettings({enabled: true});
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), []);
    });

    await t.test("schedule start and expiry without reload", async () => {
      await load(leave + '<section id="requests"><p>Alice wants to join</p><button id="early" data-remove="yes">Admit</button></section>');
      await setSettings({enabled: true, startAt: Date.now() + 1300, endAt: Date.now() + 4000});
      await page.waitForTimeout(500);
      assert.deepEqual(await clicks(), []);
      await waitClick("early");
      await page.waitForTimeout(3100);
      await page.evaluate(() => document.querySelector("#requests").insertAdjacentHTML("beforeend", '<button id="late">Admit</button>'));
      await page.waitForTimeout(1200);
      assert.deepEqual(await clicks(), ["early"]);
    });

    await t.test("stay-in-call works before scheduled start", async () => {
      await load(leave + '<div role="dialog"><p>Are you still there?</p><button id="stay" data-remove="yes">Stay in call</button><button id="exit">Leave call</button></div><section><p>Alice wants to join</p><button id="admit">Admit</button></section>');
      await setSettings({enabled: true, startAt: Date.now() + 60000});
      await waitClick("stay");
      assert.deepEqual(await clicks(), ["stay"]);
    });

    await t.test("idle modal works while call toolbar is inert", async () => {
      await load('<div inert aria-hidden="true">' + leave + '</div><div role="dialog"><p>Are you still there?</p><button id="stay-modal" data-remove="yes">Stay in call</button><button>Leave call</button></div>');
      await setSettings({enabled: true, startAt: Date.now() + 60000});
      await waitClick("stay-modal");
      assert.deepEqual(await clicks(), ["stay-modal"]);
    });

    await t.test("new request after DOM mutation is admitted", async () => {
      await load(leave);
      await setSettings({enabled: true});
      await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<section><p>Bob is asking to join</p><button id="new-request" data-remove="yes">Admit</button></section>'));
      await waitClick("new-request");
      assert.deepEqual(await clicks(), ["new-request"]);
    });

    await t.test("popup starts and stops via real extension service worker", async () => {
      const popup = await context.newPage();
      const errors = [];
      popup.on("pageerror", error => errors.push(error.message));
      await popup.goto("chrome-extension://" + extensionId + "/popup.html");
      await popup.locator("#meeting").fill("abc-defg-hij");
      await popup.locator('input[name="start-mode"][value="now"]').check();
      await popup.locator("#save").click();
      await popup.waitForFunction(() => document.querySelector("#feedback").textContent.includes("Đã bật"));
      const stored = await worker.evaluate(async () => (await chrome.storage.local.get("settings")).settings);
      assert.equal(stored.enabled, true);
      assert.equal(stored.startAt, null);
      fs.mkdirSync(path.join(root, "test-results"), {recursive: true});
      await popup.screenshot({path: path.join(root, "test-results", "popup.png"), fullPage: true});
      await popup.locator("#stop").click();
      await popup.waitForFunction(() => document.querySelector("#feedback").textContent.includes("Đã tắt"));
      assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("settings")).settings.enabled), false);
      assert.deepEqual(errors, []);
      await popup.close();
    });
  } finally {
    if (context) await context.close();
    const resolvedProfile = path.resolve(profile);
    const resolvedTemp = path.resolve(os.tmpdir());
    assert.equal(path.dirname(resolvedProfile).toLowerCase(), resolvedTemp.toLowerCase());
    assert.match(path.basename(resolvedProfile), /^meet-admit-test-/);
    fs.rmSync(profile, {recursive: true, force: true});
  }
});
