import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright";

const shell =
  homedir() +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell";
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(5500);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const events = [],
  replies = [],
  frames = [];
let send, lastReplyAt, session;
try {
  await page.addInitScript(() => {
    const gum = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    window.tracks = [];
    const capture = HTMLCanvasElement.prototype.captureStream;
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const stream = capture.apply(this, args);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts.video) throw Error("Unexpected camera");
      const s = await gum(opts);
      window.tracks.push(...s.getTracks());
      return s;
    };
  });
  await page.routeWebSocket(/\/v1\/realtime/, (ws) => {
    send = (data) => ws.send(JSON.stringify(data));
    ws.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "session.init") {
        session = msg.payload.system;
        assert.deepEqual(
          msg.payload.system.tools.map((t) => t.function.name),
          ["run"],
        );
        send({ type: "session.created", session_id: "fake" });
      }
      if (msg.type === "input.standalone_event") events.push(msg.event_id);
      if (msg.type === "input.tool_result") {
        lastReplyAt = performance.now();
        replies.push(msg.content);
      }
      if (msg.type === "input.append" && msg.input.video_frames?.length)
        frames.push(msg.input.video_frames[0]);
      if (msg.type === "session.close") ws.close();
    });
    send({ type: "session.queue_done" });
  });
  const base = process.env.O5_URL || "http://127.0.0.1:18805/";
  await page.goto(base + "?fruit=text#fruit");
  const tool = (id, command) =>
    send({
      type: "response.tool_call.done",
      unit_index: 0,
      tool_call_id: id,
      call: { name: "run", arguments: JSON.stringify({ command }) },
    });
  for (let i = 1; i <= 2; i++) {
    await page.locator(".start").click();
    await page.waitForFunction(() =>
      window.tracks.some((t) => t.readyState === "live"),
    );
    const field = page.locator("canvas.fruit-field");
    await field.waitFor();
    assert.equal((await field.boundingBox()).width, 390);
    assert.equal(await page.locator(".fruit-panel").count(), 0);
    const toggle = page.getByRole("button", { name: "命令记录" });
    await toggle.click();
    assert.equal(await page.locator(".fruit-entry").count(), 0);
    tool("read", "game inspect");
    await page.locator(".fruit-entry").first().waitFor();
    const id = replies.at(-1).match(/(\d+)号黄色香蕉/)[1];
    tool("cut", "game slice " + id);
    tool("cut", "game slice " + id);
    await page.locator(".fruit-entry").nth(1).waitFor();
    await page.waitForTimeout(170);
    assert.equal(await page.locator(".fruit-entry").count(), 2);
    assert.equal(
      await page.locator(".fruit-score span").first().textContent(),
      "15 分",
    );
    assert.deepEqual(events, Array(i).fill("fruit_start"));
    assert.equal(replies.length, 3 * i - 1);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await toggle.click();
    const sound = page.getByRole("button", { name: "关闭切割音效" });
    await sound.click();
    await page.getByRole("button", { name: "开启切割音效" }).click();
    if (process.env.O5_SHOTS) await page.waitForTimeout(1850);
    {
      tool(
        "batch",
        "game slice " +
          [...replies.at(-1).matchAll(/(\d+)号/g)]
            .slice(0, 3)
            .map((m) => m[1])
            .join(" "),
      );
      await toggle.click();
      await page.locator(".fruit-entry").nth(2).waitFor();
      assert.match(replies.at(-1), /^无效命令/);
      assert.equal(
        await page.locator(".fruit-score span").textContent(),
        "15 分",
      );
      await toggle.click();
      await page.waitForTimeout(145);
      if (process.env.O5_SHOTS)
        await page.screenshot({
          path: process.env.O5_SHOTS + "/fruit-mobile.png",
        });
      assert.equal(replies.length, 3 * i);
    }
    await page.locator(".end").click();
    await page.waitForFunction(() =>
      window.tracks.every((t) => t.readyState === "ended"),
    );
  }
  assert.equal(frames.length, 0);
  await page.goto(base + "?fruit=multi#fruit");
  await page.locator(".start").click();
  await page.locator("canvas.fruit-field").waitFor();
  for (let i = 0; i < 60 && new Set(frames).size < 2; i++)
    await page.waitForTimeout(100);
  assert.ok(new Set(frames).size >= 2);
  assert.ok(frames.every((f) => f.startsWith("/9j/")));
  const preview = page.locator(".fruit-view img");
  await preview.waitFor();
  const jpeg = (await preview.getAttribute("src")).split(",")[1];
  assert.ok(frames.includes(jpeg));
  assert.equal(await page.locator(".call video").isVisible(), false);
  assert.deepEqual(events, Array(3).fill("fruit_start"));
  const toggle = page.getByRole("button", { name: "命令记录" });
  await toggle.click();
  tool("read", "game inspect");
  await page.locator(".fruit-entry").first().waitFor();
  assert.equal(replies.at(-1), "无效命令");
  // Only the local audit panel gets the full state.
  const state = await page.locator(".fruit-entry").first().textContent();
  const ids = [...state.matchAll(/(\d+)号/g)].slice(0, 2).map((m) => m[1]);
  assert.equal(ids.length, 2);
  tool("invalid", "game slice " + ids[0] + " " + ids[0]);
  await page.locator(".fruit-entry").nth(1).waitFor();
  assert.equal(replies.at(-1), "无效命令");
  assert.equal(await page.locator(".fruit-score span").textContent(), "0 分");
  send({
    type: "response.unit.started",
    unit_index: 0,
    input_id: "input_000000",
  });
  const id = state.match(/(\d+)号黄色香蕉/)[1];
  tool("cut", "game slice " + id);
  await page.locator(".fruit-entry").nth(2).waitFor();
  await page.waitForFunction(
    () => document.querySelector(".fruit-action b")?.textContent === "命中",
  );
  assert.equal(replies.at(-1), "命中");
  assert.equal(await page.locator(".fruit-score span").textContent(), "15 分");
  await toggle.click();
  await page.locator(".fruit-replay").click();
  const recalled = page.locator(".fruit-entry[open] img");
  await recalled.waitFor();
  assert.equal((await recalled.getAttribute("src")).split(",")[1], frames[0]);
  await toggle.click();
  if (process.env.O5_SHOTS)
    await page.screenshot({
      path: process.env.O5_SHOTS + "/fruit-visual-mobile.png",
    });
  const targets = [...state.matchAll(/(\d+)号[^分]+?(\d+)分/g)]
    .filter((m) => m[1] !== id)
    .slice(0, 4);
  assert.equal(targets.length, 4);
  const command = "game slice " + targets.map((m) => m[1]).join(" ");
  const beforeBatch = replies.length;
  const sentAt = performance.now();
  tool("instant", command);
  tool("instant", command);
  const total = 15 + targets.reduce((sum, m) => sum + Number(m[2]), 0);
  await page.waitForFunction(
    (score) =>
      document.querySelector(".fruit-score span")?.textContent === score,
    total + " 分",
  );
  assert.equal(replies.length, beforeBatch + 1);
  assert.equal(replies.at(-1), "命中");
  console.log(
    "Four-target mock round trip (ms)",
    (lastReplyAt - sentAt).toFixed(1),
  );
  if (process.env.O5_SHOTS)
    await page.screenshot({ path: process.env.O5_SHOTS + "/instant.png" });
  const cover = page.locator(".fruit-cover");
  const isBlack = async () =>
    preview.evaluate(async (img) => {
      await img.decode();
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 1, 1);
      return ctx
        .getImageData(0, 0, 1, 1)
        .data.slice(0, 3)
        .every((v) => v < 4);
    });
  assert.equal(await isBlack(), false);
  await cover.click();
  for (let i = 0; i < 40 && !(await isBlack()); i++)
    await page.waitForTimeout(100);
  assert.equal(await isBlack(), true);
  assert.ok(frames.includes((await preview.getAttribute("src")).split(",")[1]));
  const field = await page.locator(".fruit-field").boundingBox();
  // Random throws no longer guarantee a fruit in the center column.
  await page.mouse.move(field.x + 2, field.y + field.height * 0.16);
  await page.mouse.down();
  for (let i = 0; i < 10; i++) {
    await page.mouse.move(
      field.x + (i % 2 ? 2 : field.width - 2),
      field.y + field.height * (0.16 + i * 0.09),
    );
  }
  await page.mouse.up();
  await page.waitForFunction(() =>
    document.querySelector(".fruit-player b")?.textContent.includes("1 个"),
  );
  assert.equal(
    await page.locator(".fruit-score span").textContent(),
    total + " 分",
  );
  assert.equal(replies.length, 10);
  assert.deepEqual(events, Array(3).fill("fruit_start"));
  await cover.click();
  for (let i = 0; i < 40 && (await isBlack()); i++)
    await page.waitForTimeout(100);
  assert.equal(await isBlack(), false);
  await page.locator(".end").click();
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  for (const query of ["", "?fruit=speech", "?fruit=sequence"]) {
    await page.goto(base + query + "#fruit");
    await page.locator(".start").click();
    await preview.waitFor();
    const system = JSON.stringify(session);
    assert.match(system, /game slice 后只写一个画面编号/);
    assert.doesNotMatch(system, /game inspect/);
    assert.match(
      system,
      query === "?fruit=sequence"
        ? /多数时候保持静默/
        : /工具命令始终写完整的 game slice 加编号/,
    );
    await page.locator(".end").click();
    await page.waitForFunction(() =>
      window.tracks.every((t) => t.readyState === "ended"),
    );
  }
  for (const [mode, command] of [
    ["point", "pyautogui.click(x=5, y=5)"],
    ["still", "pyautogui.click(x=5, y=5)"],
    ["box", "0 0 10 10"],
  ]) {
    await page.goto(base + "?fruit=" + mode + "#fruit");
    await page.locator(".start").click();
    await preview.waitFor();
    if (mode === "still") {
      const canvas = page.locator(".fruit-field");
      const picture = await canvas.evaluate((c) => c.toDataURL());
      await page.waitForTimeout(350);
      assert.ok(picture === (await canvas.evaluate((c) => c.toDataURL())));
    }
    await toggle.click();
    tool("reject-id", "game slice 1");
    await page.locator(".fruit-entry").first().waitFor();
    assert.equal(replies.at(-1), "无效命令");
    send({
      type: "response.unit.started",
      unit_index: 0,
      input_id: "input_000000",
    });
    tool("corner", command);
    const row = page.locator(".fruit-entry").nth(1);
    await row.locator("summary").click();
    await row.locator("svg path").waitFor();
    assert.equal(await row.locator("svg rect").count(), mode === "box" ? 1 : 0);
    assert.equal(replies.at(-1), "未命中");
    assert.equal(await page.locator(".fruit-score span").textContent(), "0 分");
    await toggle.click();
    await page.locator(".end").click();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Fruit UI mock OK: game video, no webcam, limited feedback, text mode, deduplication, mobile, hangup and reentry",
  );
} finally {
  await browser.close();
}
