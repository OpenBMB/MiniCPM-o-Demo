import { checkIdiom } from "./idiom-ui.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import assert from "node:assert/strict";
const shell =
  homedir() +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell";
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const base = process.env.O5_URL || "http://127.0.0.1:18805/";
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.on("console", (e) => {
  if (e.type() === "error") console.log(e.text().slice(0, 200));
});
page.setDefaultTimeout(6500);
const button = (name) => page.getByRole("button", { name, exact: true });
const ready = () => page.waitForSelector(".start");
const screenshot = async (name) => {
  if (process.env.O5_SHOTS)
    await page.screenshot({ path: process.env.O5_SHOTS + "/" + name + ".png" });
};
try {
  await page.addInitScript(() => {
    window.tracks = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (options) => {
      const stream = await gum(options);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
    window.sessions = [];
    const OriginalSocket = window.WebSocket;
    window.WebSocket = class extends EventTarget {
      constructor(url, protocol) {
        super();
        if (new URL(url).pathname === "/__dev")
          return new OriginalSocket(url, protocol);
        this.log = {
          mode: new URL(url).searchParams.get("mode"),
          messages: [],
          closed: false,
        };
        if (this.log.mode) {
          window.sessions.push(this.log);
          window.gameSocket = this;
        }
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.({});
          this.receive({ type: "session.queue_done" });
        }, 40);
      }
      static OPEN = 1;
      receive(data) {
        this.onmessage?.({ data: JSON.stringify(data) });
      }
      send(s) {
        const msg = JSON.parse(s);
        if (msg.type === "session.init")
          this.log.prompt = msg.payload.system.segments.at(-1)?.text;
        const frame = msg.input?.video_frames?.[0];
        if (frame && this.previousFrame !== frame) {
          this.previousFrame = frame;
          this.log.changes = (this.log.changes || 0) + 1;
        }
        this.log.messages.push({
          type: msg.type,
          event: msg.event_id,
          content: msg.content,
          frames: msg.input?.video_frames?.length || 0,
          tools: msg.payload?.system?.tools?.length,
        });
        if (msg.type === "session.close") setTimeout(() => this.close(), 5);
        if (msg.type === "session.init")
          setTimeout(
            () => this.receive({ type: "session.created", session_id: "test" }),
            40,
          );
      }
      close() {
        this.log.closed = true;
        this.readyState = 3;
        this.dispatchEvent(new Event("close"));
        this.onclose?.({});
      }
    };
  });
  await page.goto(base);
  await ready();
  await page.waitForLoadState("networkidle");
  await screenshot("desktop");
  const ids = ["fruit", "story", "idiom", "flight", "reading"];
  const titles = ["切水果", "看图讲故事", "成语大会", "开飞机", "看图学英语"];
  assert.deepEqual(await page.locator("nav button").allTextContents(), titles);
  assert.deepEqual(await page.locator(".deck strong").allTextContents(), titles);
  assert.equal(await page.locator(".card[aria-pressed=true]").getAttribute("class"), "card fruit");
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot("handoff-mobile");
  await page.setViewportSize({ width: 1440, height: 900 });
  await button("Prompt / Tools").click();
  assert.ok(
    (await page.locator("pre").innerText()).includes("MiniCPM-o-5.5"),
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowRight");
  await page.waitForURL("**/#story");
  await page.locator(".pending, .start").waitFor();
  await page.keyboard.press("Escape");
  for (const [i, id] of ids.entries()) {
    await page.locator("nav button").nth(i).click();
    await page.waitForURL(base + "#" + id);
    await ready();
    await page.locator(".card." + id + "[aria-pressed=true]").waitFor({ state: "attached" });
    if (id === "reading") {
      await page.locator(".reading-host .room-pick").waitFor();
      const photos = page.locator(".room-pick .room-grid img");
      assert.equal(await photos.count(), 4);
      await photos.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
      await screenshot("handoff-english");
    }
    await button("Prompt / Tools").click();
    const config = JSON.parse(await page.locator("pre").innerText());
    assert.equal(config.version, ["fruit-3.10-speech", "story-1.3", "idiom-5.2", "flight-2.4", "reading-english-3"][i]);
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(base + "#fruit");
  await page.locator(".reading-host").waitFor({ state: "detached" });
  for (const name of ["reading", "draw", "support", "sales"]) {
    await page.goto(base + "#" + name);
    await page.locator(".pending, .start").waitFor();
    assert.equal(
      await page.locator(".card[aria-pressed=true]").getAttribute("class"),
      "card " + name,
    );
  }
  await page.goto(base + "#chat");
  await ready();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(420);
  await screenshot("mobile");
  assert.equal(await page.evaluate(() => window.sessions.length), 0);
  for (const mode of ["audio", "omni"]) {
    if (mode === "omni") await button("语音通话").click();
    await button("开始通话").click();
    await page.waitForFunction(
      () =>
        !window.sessions.at(-1)?.closed &&
        window.sessions.at(-1)?.messages.some((m) => m.type === "input.append"),
    );
    const log = await page.evaluate(() => window.sessions.at(-1));
    assert.equal(log.mode, mode);
    assert.equal(log.messages.find((m) => m.type === "session.init").tools, undefined);
    assert.equal(
      log.messages.find((m) => m.type === "input.append").frames,
      mode === "omni" ? 1 : 0,
    );
    await button("静音").click();
    await button("取消静音").click();
    if (mode === "audio") await button("挂断").click();
    else await page.goto(base + "#draw");
    await page.waitForFunction(
      () =>
        window.sessions.at(-1).closed &&
        window.tracks.every((t) => t.readyState === "ended"),
    );
    console.log(mode, "session, input and release OK");
  }
  await checkIdiom({ page, base, button, screenshot });
  assert.deepEqual(errors, []);
  console.log("Gallery, deep links, reviews and device lifecycle OK");
} catch (error) {
  console.log(
    await page.locator("body").innerText(),
    await page.evaluate(() => window.sessions),
  );
  throw error;
} finally {
  await browser.close();
}
