// Browser regression. All realtime sockets are intercepted. No MAP usage.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { existsSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
const shell =
  homedir() +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell";
const dir = mkdtempSync(tmpdir() + "/o5-story-test-");
const b = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const p = await b.newPage({
  viewport: { width: 1366, height: 768 },
  acceptDownloads: true,
});
p.setDefaultTimeout(7000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const btn = (name) => p.getByRole("button", { name, exact: true });
const shot = async (label) =>
  p.screenshot({ path: dir + "/" + label + ".png", fullPage: true });
const tone = Buffer.from(
  Float32Array.from({ length: 9000 }, (_, i) => 0.2 * Math.sin(i / 12)).buffer,
).toString("base64");
const sessions = [];
let live;
const logs = [];
let unit = 0;
const send = (ws, data) => ws.send(JSON.stringify(data));
const tool = (name, args, id = String(++unit)) =>
  send(live, {
    type: "response.tool_call.done",
    unit_index: unit,
    tool_call_id: id,
    call: { name, arguments: JSON.stringify(args) },
  });
const ends = async () =>
  p.waitForFunction(
    () =>
      window.tracks.length &&
      window.tracks.every((t) => t.readyState === "ended"),
  );
await p.addInitScript(() => {
  window.tracks = [];
  const capture = HTMLCanvasElement.prototype.captureStream;
  HTMLCanvasElement.prototype.captureStream = function (...args) {
    const stream = capture.apply(this, args);
    window.tracks.push(...stream.getTracks());
    return stream;
  };
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (o) => {
    if (o.video) throw Error("unexpected webcam");
    const s = await gum(o);
    window.tracks.push(...s.getTracks());
    return s;
  };
});
await p.routeWebSocket(/\/v1\/realtime/, (ws) => {
  const session = { frames: [], events: [], closed: false };
  sessions.push(session);
  const idx = sessions.length;
  let pageNumber = 0;
  const event = (type, data = {}) => send(ws, { type, ...data });
  ws.onMessage((payload) => {
    const m = JSON.parse(payload);
    if (m.type === "session.init") {
      session.tools = m.payload.system?.tools || [];
      if (session.tools.length) live = ws;
      event("session.created", { session_id: "sim" });
    }
    if (m.type === "input.standalone_event") {
      session.events.push(m);
      if (m.event_id.startsWith("page_"))
        pageNumber = Number(m.event_id.slice(5));
    }
    if (m.type === "input.tool_result")
      logs.push({ id: m.tool_call_id, ...JSON.parse(m.content) });
    if (m.type === "input.append") {
      session.frames.push(m.input.video_frames[0]);
      if (!session.tools.length) {
        if (idx === 3) {
          event("response.spoken.end", { reason: "listen" });
          event("response.unit.committed");
          event("response.unit.metrics");
          return;
        }
        if (idx === 2 && pageNumber === 2) {
          event("session.failed", { error: { message: "模拟断线" } });
          return;
        }
        event("response.spoken.delta", {
          steps: [{ kind: "text", text: "定稿第" + pageNumber + "页。" }],
        });
        event("response.spoken.end", { reason: "turn_eos" });
        event("response.unit.committed");
        event("response.spoken.delta", { audio: tone, sample_rate: 24000 });
        event("response.unit.metrics");
      }
    }
    if (m.type === "session.close") {
      session.closed = true;
      ws.close();
    }
  });
  setTimeout(() => event("session.queue_done"), 80);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await sleep(60);
  }
  throw Error("timeout waiting for " + fn);
}
try {
  console.log(dir);
  await p.goto((process.env.O5_URL || "http://127.0.0.1:18805/") + "#story");
  await btn("开始共创").click();
  await p.waitForSelector(".story-kit:enabled");
  const canvas = p.locator("canvas[aria-label=自由画板]");
  const snapshot = () => canvas.evaluate((c) => c.toDataURL());
  const blank = await snapshot();
  const mark = async () => {
    await canvas.hover({ position: { x: 40, y: 40 } });
    await p.mouse.down();
    await canvas.hover({ position: { x: 120, y: 100 } });
    await p.mouse.up();
  };
  await until(() => sessions[0].frames.length > 0);
  await btn("海蓝").click();
  await mark();
  const art = await snapshot();
  assert.notEqual(art, blank);
  await btn("橡皮擦").click();
  await mark();
  assert.notEqual(await snapshot(), art);
  await btn("撤销").click();
  assert.ok((await snapshot()) === art);
  await btn("重做").click();
  assert.notEqual(await snapshot(), art);
  await btn("撤销").click();
  await btn("画笔").click();
  await until(() => new Set(sessions[0].frames).size > 1);
  assert.deepEqual(
    sessions[0].events.map((e) => e.event_id),
    ["story_open"],
  );
  assert.equal(sessions[0].tools.length, 3);
  tool("update_story", { memory: "旧设定" }, "once");
  tool("update_story", { memory: "重复" }, "once");
  tool("update_story", { memory: "改过的设定" });
  tool("save_page", { text: "第一张原画" });
  tool("finish_story", { title: "漏字段" });
  await until(() => logs.length === 4);
  assert.equal(logs[1].memory, "改过的设定");
  assert.equal(logs[2].pages, 1);
  assert.equal(logs[3].ok, false);
  await shot("desktop");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await btn("换纸").click();
  assert.ok((await snapshot()) === blank);
  await btn("珊瑚红").click();
  await mark();
  await btn("结束创作").click();
  await until(() => sessions[0].events.length === 2);
  tool("finish_story", { title: "星星</script><b>", memory: "只讲最终设定" });
  await btn("继续配音").waitFor();
  await ends();
  assert.equal(sessions[0].closed, true);
  assert.equal(sessions[1].tools.length, 0);
  assert.ok(!JSON.stringify(sessions[1].events).includes("旧设定"));
  await btn("继续配音").click();
  await btn("保存绘本").waitFor();
  assert.deepEqual(
    sessions[2].events.map((e) => e.event_id),
    ["page_2"],
  );
  assert.equal(sessions[2].closed, true);
  assert.deepEqual(
    sessions[3].events.map((e) => e.event_id),
    ["page_2"],
  );
  await shot("reader");
  await btn("从头播放").click();
  await p.waitForFunction(
    () =>
      document.querySelector(".story-copy").innerText.includes("定稿第2页") &&
      document.querySelector("audio").ended,
  );
  await btn("上一页").click();
  await btn("下一页").click();
  const d = p.waitForEvent("download");
  await btn("保存绘本").click();
  const path = dir + "/offline.html";
  await (await d).saveAs(path);
  await btn("返回场景").click();
  await btn("开始共创").click();
  await p.waitForSelector(".story-kit:enabled");
  await mark();
  await btn("挂断").click();
  await ends();
  assert.equal(await btn("按现有记录成书").isEnabled(), true);
  assert.ok((await snapshot()) !== blank);
  await btn("返回场景").click();
  await p.goto(pathToFileURL(path).toString());
  assert.equal(await p.locator("h1").innerText(), "星星</script><b>");
  await btn("从头播放").click();
  await p.waitForFunction(
    () =>
      document.querySelector("#words").innerText === "定稿第2页。" &&
      document.querySelector("audio").ended,
  );
  assert.deepEqual(errors, []);
  console.log(
    "OK: canvas video, tools, offline book, retry, page audio, release, mobile",
  );
} finally {
  await shot("last");
  await b.close();
}
