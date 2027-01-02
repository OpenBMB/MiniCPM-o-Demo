import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";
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
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
const errors = [];
page.on("pageerror", (e) => {
  console.log(e.message);
  errors.push(e.message);
});
page.setDefaultTimeout(8000);
const shot = async (n) => {
  if (process.env.O5_SHOTS)
    await page.screenshot({ path: process.env.O5_SHOTS + "/" + n + ".png" });
};
try {
  await page.addInitScript(() => {
    window.tracks = [];
    window.framesSent = [];
    window.replies = [];
    window.events = [];
    window.camera = false;
    const gum = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (options) => {
      if (options.video) window.camera = true;
      if (window.lessonTest) {
        const ctx = new AudioContext();
        await ctx.resume();
        const dest = ctx.createMediaStreamDestination();
        window.speak = () => {
          const source = ctx.createOscillator();
          source.connect(dest);
          source.start();
          source.stop(ctx.currentTime + 0.42);
        };
        window.tracks.push(...dest.stream.getTracks());
        return dest.stream;
      }
      const s = await gum(options);
      window.tracks.push(...s.getTracks());
      return s;
    };
    const orig = HTMLCanvasElement.prototype.captureStream;
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const s = orig.apply(this, args);
      window.tracks.push(...s.getTracks());
      return s;
    };
    const ws = window.WebSocket;
    window.WebSocket = class extends EventTarget {
      static OPEN = 1;
      constructor(url, protocol) {
        super();
        if (new URL(url).pathname === "/__dev") return new ws(url, protocol);
        window.socket = this;
        window.mode = new URL(url).searchParams.get("mode");
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.({});
          this.receive({ type: "session.queue_done" });
        }, 40);
      }
      receive(data) {
        this.onmessage?.({ data: JSON.stringify(data) });
      }
      send(raw) {
        const m = JSON.parse(raw);
        if (m.type === "session.init") {
          window.tools = m.payload.system?.tools || [];
          setTimeout(
            () => this.receive({ type: "session.created", session_id: "test" }),
            40,
          );
        }
        if (m.type === "input.append")
          window.framesSent.push(m.input.video_frames[0]);
        if (m.type === "input.standalone_event") window.events.push(m.event_id);
        if (m.type === "input.tool_result") window.replies.push(m.content);
        if (m.type === "session.close") setTimeout(() => this.close(), 5);
      }
      close() {
        this.readyState = 3;
        this.dispatchEvent(new Event("close"));
        this.onclose?.({});
      }
    };
    window.tool = (id, kind, box, text) =>
      window.socket.receive({
        type: "response.tool_call.done",
        tool_call_id: id,
        call: {
          name: "annotate",
          arguments: JSON.stringify({ kind, box, text }),
        },
      });
  });
  const base = process.env.O5_URL || "http://127.0.0.1:18805/";
  const url = base + "?paper=1";
  await page.goto(url + "#reading");
  const start = page.getByRole("button", { name: "开始通话" });
  async function checkSettledFrame() {
    // Let the final repaint reach the video track, then inspect the next
    // audio packet's actual JPEG, not a screenshot or the source canvas.
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => window.framesSent.length);
    await page.waitForFunction((n) => window.framesSent.length > n, before);
    const error = await page.evaluate(async () => {
      const frame = window.framesSent.at(-1);
      const img = await createImageBitmap(
        new Blob([Uint8Array.from(atob(frame), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
      );
      const src = document.querySelector(".sheet canvas, .room-image canvas");
      const { width, height } = src;
      if (img.width !== width || img.height !== height)
        throw Error("frame size mismatch");
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      img.close();
      const a = ctx.getImageData(0, 0, width, height).data;
      const b = src.getContext("2d").getImageData(0, 0, width, height).data;
      let sum = 0;
      for (let i = 0; i < a.length; i += 4)
        sum += Math.abs(a[i + 1] - b[i + 1]);
      return sum / (width * height);
    });
    assert.ok(
      error < 3,
      "outbound JPEG differs from source, mean error " + error,
    );
  }
  await start.waitFor();
  await page.waitForTimeout(450);
  await shot("pick");
  assert.equal(await page.evaluate(() => !!window.socket), false);
  await start.click();
  await page.waitForFunction(() => window.framesSent.length > 0);
  console.log(
    await page.evaluate(() => [
      window.mode,
      window.tools.length,
      window.events,
      window.framesSent[0].length,
    ]),
  );
  assert.deepEqual(
    await page.evaluate(() => [
      window.mode,
      window.camera,
      window.tools[0].function.name,
      window.events.length,
    ]),
    ["omni", false, "annotate", 1],
  );
  await shot("before");
  await page.evaluate(() => {
    window.tool("a", "circle", [85, 60, 550, 192]);
    window.tool("b", "underline", [120, 320, 440, 320]);
    window.tool("c", "arrow", [35, 705, 105, 705]);
    window.tool("d", "note", [600, 85], "观察队列");
  });
  await page.waitForTimeout(450);
  await shot("marked");
  await page.waitForFunction(
    () =>
      window.framesSent.length > 1 &&
      window.framesSent.at(-1) !== window.framesSent[0],
  );
  const sample = await page.evaluate(async () => {
    const countInk = async (frame) => {
      const img = await createImageBitmap(
        new Blob([Uint8Array.from(atob(frame), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(
        0,
        0,
        img.width,
        Math.round(img.height * 0.25),
      ).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (
          pixels[i + 1] > pixels[i] + 50 &&
          pixels[i + 1] > pixels[i + 2] + 18
        )
          count++;
      img.close();
      return count;
    };
    return Promise.all(
      [window.framesSent[0], window.framesSent.at(-1)].map(countInk),
    );
  });
  assert.ok(
    sample[1] > sample[0] + 500,
    "visible green ink missing from outbound JPEG",
  );
  await page.evaluate(() => {
    window.tool("e", "undo");
    window.tool("f", "note", [-5, 0], "错");
    window.socket.receive({
      type: "response.tool_call.begin",
      tool_call_id: "g",
    });
    document.querySelector(".paper-scroll").scrollTop = 330;
  });
  await page.waitForTimeout(650);
  await page.evaluate(() => {
    window.tool("g", "circle", [500, 300, 700, 450]);
    window.tool("g", "circle", [0, 0, 200, 200]);
  });
  assert.deepEqual(
    await page.evaluate(() => [
      window.replies.length,
      window.replies[6].includes("未落笔"),
      document.querySelector(".reading-guide b").textContent,
    ]),
    [7, true, "批注 3 笔"],
  );
  await shot("moved");
  const events = await page.evaluate(() => window.events);
  assert.ok(
    events.length >= 2 &&
      events.every((id) => id?.startsWith("reading_")) &&
      new Set(events).size === events.length,
  );
  const pages = page.getByLabel("跳转到论文页");
  assert.equal(await pages.locator("option").count(), 11);
  await page.evaluate(async () => {
    const el = document.querySelector(".paper-scroll");
    for (let i = 0; i < 6; i++) {
      el.scrollTop += 40;
      await new Promise(requestAnimationFrame);
    }
    window.socket.receive({
      type: "response.tool_call.begin",
      tool_call_id: "late",
    });
  });
  await checkSettledFrame();
  await page.evaluate(() => {
    window.socket.receive({
      type: "response.unit.started",
      unit_index: 0,
      standalone_events: [{ event_id: window.events.at(-2) }],
    });
    window.tool("oldview", "circle", [100, 100, 300, 300]);
    window.socket.receive({
      type: "response.unit.started",
      unit_index: 1,
      standalone_events: [{ event_id: window.events.at(-1) }],
    });
    window.tool("late", "circle", [100, 100, 300, 300]);
    window.tool("fresh", "circle", [100, 100, 300, 300]);
  });
  assert.deepEqual(
    await page.evaluate(() =>
      window.replies.slice(-3).map((r) => r.includes("未落笔")),
    ),
    [true, true, false],
  );
  const hashes = new Set();
  for (let i = 0; i < 11; i++) {
    await pages.selectOption(String(i));
    await page.waitForTimeout(90);
    assert.equal(await pages.inputValue(), String(i));
    hashes.add(
      await page.locator(".sheet canvas").evaluate((c) => c.toDataURL().length),
    );
    if ([2, 3, 10].includes(i)) await shot("page" + (i + 1));
  }
  assert.equal(hashes.size, 11);
  await pages.selectOption("3");
  await page.getByText("放大", { exact: true }).click();
  assert.ok(
    await page
      .locator(".paper-scroll")
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  );
  await page.getByText("适宽", { exact: true }).click();
  await pages.selectOption("2");
  await checkSettledFrame();
  assert.equal(await pages.inputValue(), "2");
  await page.evaluate(() =>
    window.socket.receive({
      type: "response.unit.started",
      unit_index: 2,
      standalone_events: [{ event_id: window.events.at(-1) }],
    }),
  );
  await page.evaluate(() => window.tool("h", "clear"));
  assert.equal(await page.locator(".reading-guide b").innerText(), "等待落笔");
  await page.getByText("挂断", { exact: true }).click();
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("select").selectOption("1");
  await shot("phone-pick");
  await start.click();
  await page.waitForFunction(() => window.events.length >= 3);
  await page.waitForTimeout(450);
  await shot("phone");
  assert.equal(await pages.inputValue(), "1");
  await page.getByRole("button", { name: "放大" }).click();
  await checkSettledFrame();
  await shot("mobile-zoom");
  await page.keyboard.press("ArrowLeft");
  assert.equal(page.url(), url + "#reading");
  await page.goto(url + "#chat");
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await page.goto(url + "#reading");
  await start.waitFor();
  assert.equal(await page.locator(".reading-host").count(), 1);
  await page.locator("select").selectOption("2");
  await start.click();
  await page
    .locator('canvas[aria-label*="Attention Is All You Need"]')
    .waitFor();
  await page.getByText("挂断", { exact: true }).click();
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await page.getByRole("link", { name: "室内看图" }).click();
  await page.locator(".room-grid").waitFor();
  const cards = page.locator(".room-grid button");
  assert.equal(await cards.count(), 4);
  assert.equal(await page.evaluate(() => !!window.socket), false);
  await shot("room-mobile");
  const frames = new Set();
  for (let i = 0; i < 4; i++) {
    if (i === 1) await page.setViewportSize({ width: 1280, height: 800 });
    await cards.nth(i).click();
    const title = await cards.nth(i).innerText();
    assert.equal(await cards.nth(i).getAttribute("aria-pressed"), "true");
    if (i === 1) await shot("room-desktop");
    await start.click();
    await page.waitForFunction((n) => window.events.length > n, i);
    const canvas = page.locator(".room-image canvas");
    assert.equal(await canvas.getAttribute("aria-label"), title);
    assert.deepEqual(
      await page.evaluate(() => [
        window.camera,
        window.tools[0].function.name,
        window.events.at(-1).startsWith("room_"),
      ]),
      [false, "locate", true],
    );
    await page.evaluate(() => {
      const circle = (id, args) =>
        window.socket.receive({
          type: "response.tool_call.done",
          tool_call_id: id,
          call: { name: "locate", arguments: args },
        });
      circle("one", { x1: 120, y1: 100, x2: 360, y2: 900 });
      circle("two", { x1: 400, y1: 200, x2: 800, y2: 500 });
      circle("two", { x1: 0, y1: 0, x2: 100, y2: 100 });
      circle("bad", { x1: "5,10", y1: 0, x2: 800, y2: 800 });
    });
    const ellipse = page.locator(".room-image ellipse");
    assert.equal(await ellipse.count(), 1);
    assert.equal(await ellipse.getAttribute("cx"), "600");
    assert.equal(await ellipse.getAttribute("cy"), "350");
    assert.deepEqual(
      await page.evaluate(() =>
        window.replies.slice(-3).map((t) => t.startsWith("未画圈")),
      ),
      [false, false, true],
    );
    await checkSettledFrame();
    frames.add(await page.evaluate(() => window.framesSent.at(-1).length));
    if (i === 0) await shot("room-mobile-live");
    await page.getByRole("button", { name: "隐藏圈选" }).click();
    assert.ok(await ellipse.isHidden());
    await page.getByRole("button", { name: "显示圈选" }).click();
    assert.ok(await ellipse.isVisible());
    await page.getByRole("button", { name: "挂断" }).click();
    await page.waitForFunction(() =>
      window.tracks.every((t) => t.readyState === "ended"),
    );
    await cards.nth(i).waitFor();
    assert.equal(await cards.nth(i).getAttribute("aria-pressed"), "true");
  }
  assert.equal(frames.size, 4);
  await page.getByRole("link", { name: "看图学英语" }).click();
  await page.getByRole("heading", { name: /学英语/ }).waitFor();
  await page.evaluate(() => {
    window.lessonTest = true;
  });
  await start.click();
  await page.waitForFunction(() => window.events.length > 0);
  assert.deepEqual(
    await page.evaluate(() => [
      window.camera,
      window.tools.map((t) => t.function.name),
      window.events.length,
      window.events[0].startsWith("english_"),
    ]),
    [false, ["point"], 1, true],
  );
  const mark = page.locator(".word-mark");
  assert.equal(await mark.count(), 0);
  await page.waitForFunction(() => window.framesSent.length > 0);
  await page.evaluate(() => {
    window.spoken = (unit_index, text) =>
      window.socket.receive({
        type: "response.spoken.delta",
        unit_index,
        steps: [{ kind: "text", text }],
      });
    window.endTurn = (unit_index) =>
      window.socket.receive({
        type: "response.spoken.end",
        unit_index,
        reason: "turn_eos",
      });
    window.unasked = (id) =>
      window.socket.receive({
        type: "response.tool_call.done",
        tool_call_id: id,
        call: { name: "point", arguments: { x: 100, y: 150, word: "lamp" } },
      });
    window.spoken(0, "你想学图里哪个物件的英文呀？");
    window.unasked("early");
    window.spoken(1, "我可以教你单词。");
    window.endTurn(2);
    window.spoken(3, "这盏灯是 lamp");
    window.unasked("late");
  });
  const wait = page.getByText("轮到你了，直接开口就好", { exact: true });
  await wait.waitFor();
  assert.equal(await mark.count(), 0);
  assert.ok(!(await page.locator(".call").innerText()).includes("lamp"));
  const countBefore = await page.evaluate(() => window.framesSent.length);
  await page.waitForTimeout(1250);
  assert.equal(
    await page.evaluate(() => window.framesSent.length),
    countBefore,
  );
  await page.evaluate(() => window.speak());
  await page.waitForFunction((n) => window.framesSent.length > n, countBefore);

  await page.evaluate(() => {
    const send = (id, args) =>
      window.socket.receive({
        type: "response.tool_call.done",
        tool_call_id: id,
        call: { name: "point", arguments: args },
      });
    send("first", JSON.stringify({ x: 350, y: 100, word: "picture" }));
    send("next", { x: 735, y: 650, word: "sofa" });
    send("next", { x: 120, y: 260, word: "window" });
    send("bad", { x: 550, y: 1001, word: "chair" });
  });
  assert.equal(await mark.count(), 1);
  assert.equal(await mark.innerText(), "sofa");
  assert.deepEqual(
    await page.evaluate(() =>
      window.replies.map((t) => t.startsWith("未指向")),
    ),
    [true, true, false, false, true],
  );
  await checkSettledFrame();
  await page.waitForTimeout(1600);
  await page.evaluate(() => {
    window.spoken(6, "跟我读一遍，sofa。");
    window.endTurn(6);
    window.spoken(7, "读得很好！");
    window.unasked("switch");
  });
  await wait.waitFor();
  assert.ok(!(await page.locator(".call").innerText()).includes("读得很好"));
  assert.equal(await mark.innerText(), "sofa");
  await page.evaluate(() => window.speak());
  await wait.waitFor({ state: "hidden" });
  await page.waitForTimeout(2450);
  await page.evaluate(() => {
    for (const unit_index of [8, 9])
      window.socket.receive({
        type: "response.spoken.end",
        unit_index,
        reason: "listen",
      });
  });
  assert.deepEqual(
    await page.evaluate(() => window.events.map((id) => id.split("_")[0])),
    ["english", "practice"],
  );
  await page.waitForTimeout(3400);
  await page.evaluate(() =>
    window.socket.receive({
      type: "response.spoken.end",
      unit_index: 10,
      reason: "listen",
    }),
  );
  const retry = page.getByText("还没收到回复，可以再说一遍");
  await retry.waitFor();
  await page.evaluate(() => window.speak());
  await retry.waitFor({ state: "hidden" });
  await page.evaluate(() => window.spoken(11, "这次听清了。"));
  await page.locator(".caption").getByText("这次听清了。").waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(250);
    const ok = await mark.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const label = el.querySelector("span").getBoundingClientRect();
      const tip = new DOMPoint(0, 0).matrixTransform(
        el.querySelector("svg").getScreenCTM(),
      );
      return (
        Math.abs(tip.x - r.x - r.width * 0.735) < 1 &&
        Math.abs(tip.y - r.y - r.height * 0.65) < 1 &&
        label.left >= r.left &&
        label.right <= r.right &&
        label.top >= r.top &&
        label.bottom <= r.bottom
      );
    });
    assert.ok(ok, "incorrect arrow or label position at " + width);
    await shot("english-" + width);
  }
  await page.getByRole("button", { name: "隐藏箭头" }).click();
  assert.ok(await mark.isHidden());
  await page.getByRole("button", { name: "显示箭头" }).click();
  assert.ok(await mark.isVisible());
  await page.getByRole("button", { name: "挂断" }).click();
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await shot("english-picker");

  // Exercise a local file and a dropped portrait through the actual video path.
  await page.reload();
  const upload = page.getByLabel("选择本地图片");
  const preview = page.getByAltText("我的图片预览");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /上传自己的图片/ }).click();
  await (
    await chooser
  ).setFiles(fileURLToPath(new URL("./rooms/155107.jpg", import.meta.url)));
  await preview.waitFor();
  const firstSrc = await preview.getAttribute("src");
  assert.ok(firstSrc.startsWith("data:image/png"));
  assert.equal(await page.getByText("图片来源", { exact: false }).count(), 0);
  await upload.setInputFiles({
    name: "bad.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("broken"),
  });
  await page.getByRole("alert").waitFor();
  assert.equal(await preview.getAttribute("src"), firstSrc);
  await page.locator(".photo-picker").evaluate(async (el) => {
    const c = document.createElement("canvas");
    c.width = 1536;
    c.height = 3072;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#0055ff";
    ctx.fillRect(0, 0, 1536, 1536);
    const dataTransfer = new DataTransfer();
    const blob = await new Promise((resolve) => c.toBlob(resolve));
    dataTransfer.items.add(
      new File([blob], "portrait.png", { type: "image/png" }),
    );
    el.dispatchEvent(
      new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }),
    );
  });
  await page.waitForFunction(
    () => document.querySelector(".photo-preview")?.naturalHeight === 1024,
  );
  assert.equal(await preview.evaluate((img) => img.naturalWidth), 512);
  assert.equal(await page.evaluate(() => !!window.socket), false);
  await shot("portrait-picker");
  await page.evaluate(() => {
    window.lessonTest = true;
  });
  await start.click();
  await page.waitForFunction(() => window.framesSent.length > 0);
  const custom = page.locator(".room-image canvas");
  assert.deepEqual(
    await custom.evaluate((c) => {
      const ctx = c.getContext("2d");
      return [
        c.width,
        c.height,
        ...ctx.getImageData(10, 10, 1, 1).data,
        ...ctx.getImageData(10, c.height - 10, 1, 1).data,
      ];
    }),
    [512, 1024, 0, 85, 255, 255, 255, 255, 255, 255],
  );
  await checkSettledFrame();
  await page.evaluate(() => window.speak());
  await page.waitForTimeout(500);
  await page.evaluate(() =>
    window.socket.receive({
      type: "response.tool_call.done",
      tool_call_id: "portrait",
      call: { name: "point", arguments: { x: 250, y: 300, word: "blue" } },
    }),
  );
  await mark.waitFor();
  assert.ok(
    await mark.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const t = new DOMPoint(0, 0).matrixTransform(
        el.querySelector("svg").getScreenCTM(),
      );
      return (
        Math.abs(r.height / r.width - 2) < 0.01 &&
        Math.abs(t.x - r.x - r.width * 0.25) < 1 &&
        Math.abs(t.y - r.y - r.height * 0.3) < 1
      );
    }),
  );
  await shot("portrait-live");
  await page.getByRole("button", { name: "挂断" }).click();
  await preview.waitFor();
  await page.getByRole("button", { name: "返回示例图" }).click();
  assert.equal(await cards.count(), 4);
  assert.equal(await preview.count(), 0);

  await page.getByRole("link", { name: "论文共读" }).click();
  await page.getByLabel("选择起始页").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "English, paper and room pickers, local upload, canvas input, feedback, stale calls, release and reentry OK",
  );
} catch (e) {
  console.log(await page.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
