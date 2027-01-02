import { chromium } from "playwright";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

const shell =
  process.env.HOME +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell";
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const p = await browser.newPage({ viewport: { width: 1280, height: 790 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(5000);
const shot = async (name) => {
  if (process.env.O5_SHOTS)
    await p.screenshot({ path: process.env.O5_SHOTS + "/" + name + ".png" });
};
try {
  await p.addInitScript(() => {
    window.tracks = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await gum(...args);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await p.routeWebSocket(/\/v1\/realtime/, (ws) => {
    const send = (e) => ws.send(JSON.stringify(e));
    ws.onMessage((raw) => {
      const e = JSON.parse(raw);
      if (e.type === "session.init") {
        assert.deepEqual(
          e.payload.system.tools.map((t) => t.function.name),
          ["concede", "settle", "set_expression", "lose_life"],
        );
        assert.ok(!JSON.stringify(e.payload).includes(cardTitle));
        assert.doesNotMatch(
          JSON.stringify(e.payload.system),
          /用歪理|歪理挑衅|柜号|看潮起潮落/,
        );
        send({ type: "session.created", session_id: "mock" });
      }
      if (
        e.type === "input.standalone_event" &&
        e.event_id === "incoming_call"
      ) {
        assert.match(e.content, state.ready < 5 ? /终身卡/ : /海景房/);
        assert.match(e.content, /判断依据：/);
        assert.doesNotMatch(
          e.content,
          /看潮起潮落|百元钞票|柜子|柜号|欠的 30 元|歪理|挑衅/,
        );
        state.ready++;
      }
      if (e.type === "input.tool_result")
        (e.tool_call_id.startsWith("face") ? state.faces : state.results).push(
          JSON.parse(e.content),
        );
      if (e.type === "session.close") {
        state.closed++;
        ws.close();
      }
    });
    state.send = send;
    send({ type: "session.queue_done" });
  });
  const state = { ready: 0, closed: 0, faces: [], results: [] };
  const start = async (n) => {
    await p.locator(".start").click();
    await p.locator(".sc-live").waitFor();
    await p.waitForFunction(() =>
      window.tracks.some((t) => t.readyState === "live"),
    );
    assert.equal(state.ready, n);
    await lives(3);
  };
  const lives = (n) => p.locator('[data-lives="' + n + '"]').waitFor();
  const loss = (id, i, reaction = "激动反问", quote = "这也能怪我吗") =>
    state.send({
      type: "response.tool_call.done",
      tool_call_id: id,
      unit_index: i,
      call: {
        name: "lose_life",
        arguments: JSON.stringify({ reaction, quote }),
      },
    });
  await p.goto((process.env.O5_URL || "http://127.0.0.1:18805/") + "#support");
  await p.locator(".start").waitFor();
  const ticket = p.locator(".sc-ticket");
  const currentCard = () => ticket.getAttribute("data-card");
  const handsFree = async () => {
    await ticket.locator(".sc-facts").waitFor();
    assert.equal(await p.locator(".sc-play button").count(), 0);
    assert.equal(await p.locator(".sc-certificate").count(), 0);
  };
  await ticket.waitFor();
  await p.waitForTimeout(350);
  await shot("picker");
  const drawn = [];
  for (let i = 0; i < 5; i++) {
    drawn.push(await currentCard());
    await p.locator(".sc-shuffle").click();
  }
  assert.equal(new Set(drawn).size, 5);
  assert.notEqual(await currentCard(), drawn.at(-1));
  const originalCases = [
    ["一刀变双腿", "切成了两半"],
    ["这片海不会退潮", "墙上贴了一张大海的照片"],
    ["理由填了就不退", "不喜欢"],
    ["您迟到了负二十分钟", "飞机已经飞了"],
    ["终身卡活了三天", "原址重新开张"],
  ];
  for (const [i, [title, fact]] of originalCases.entries()) {
    await p.locator(".sc-choices button").nth(i).click();
    assert.equal(await currentCard(), String(i));
    assert.equal(await ticket.locator("h3").innerText(), title);
    assert.ok((await ticket.locator(".sc-line").innerText()).includes(fact));
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(320);
  await shot("picker-mobile");
  await p.setViewportSize({ width: 1280, height: 790 });
  const cardTitle = await ticket.locator("h3").innerText();
  await start(1);
  assert.equal(await currentCard(), "4");
  assert.equal(await p.locator(".sc-choices").count(), 0);
  await handsFree();
  assert.match(await ticket.locator(".sc-facts").innerText(), /柜号/);
  assert.match(await ticket.locator(".sc-facts").innerText(), /一起问/);
  const expression = (face, id = face) =>
    state.send({
      type: "response.tool_call.done",
      unit_index: 0,
      tool_call_id: "face-" + id,
      call: { name: "set_expression", arguments: { expression: face } },
    });
  const appear = (face, n = 3) =>
    p
      .locator('.sc-board[data-face="' + face + '"][data-lives="' + n + '"]')
      .waitFor();
  for (const face of [
    "心虚",
    "得意",
    "疑惑",
    "震惊",
    "无语",
    "憋笑",
    "微笑",
    "强撑",
  ]) {
    expression(face);
    await appear(face);
    if (face === "震惊") {
      await p.waitForTimeout(350);
      await shot("live");
    }
  }
  expression("破防");
  expression("微笑", "强撑");
  await p.waitForTimeout(150);
  await appear("强撑");
  assert.deepEqual(
    state.faces.map((x) => x.ok),
    [true, true, true, true, true, true, true, true, false],
  );
  await handsFree();
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("call-mobile");
  await p.setViewportSize({ width: 360, height: 667 });
  await handsFree();
  await p.waitForTimeout(300);
  await shot("small");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    360,
  );
  await handsFree();
  await p.setViewportSize({ width: 1280, height: 790 });
  const speak = (unit, text) =>
    state.send({
      type: "response.spoken.delta",
      unit_index: unit,
      steps: [{ kind: "text", text }],
    });
  const voice = (unit) =>
    state.send({
      type: "response.spoken.delta",
      unit_index: unit,
      audio: Buffer.alloc(24000).toString("base64"),
    });
  const end = (unit) =>
    state.send({
      type: "response.spoken.end",
      unit_index: unit,
      reason: "turn_eos",
    });
  const begin = (id, unit) =>
    state.send({
      type: "response.tool_call.begin",
      tool_call_id: id,
      unit_index: unit,
    });
  loss("bad", 1, " ");
  speak(0, "您好！");
  voice(0);
  end(0);
  speak(1, "先退钱不可能，得先确认商品状态。");
  voice(1);
  end(1);
  loss("fabricated", 1, "气急发火", "这也能怪我吗");
  await p.waitForTimeout(1050);
  assert.equal(state.results.at(-1).ok, false);
  await lives(3);
  begin("early", 1);
  speak(1, "这也能");
  begin("a", 1);
  speak(2, "怪我吗？");
  loss("early", 2);
  loss("wrong", 2, "我真的生气了");

  loss("a", 2);
  loss("a", 2);
  await p.waitForTimeout(200);
  await lives(3);
  voice(1);
  await p.waitForTimeout(600);
  await lives(3);
  end(2);
  voice(2);
  await p.waitForTimeout(250);
  await lives(3);
  await lives(2);
  await appear("破防", 2);
  await p.getByText("「这也能怪我吗？」", { exact: false }).waitFor();
  assert.equal(state.results.at(-1).ok, true);
  loss("dup", 3);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(200);
  await shot("mobile");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  speak(3, "时光机");
  speak(4, "又不管相亲！");
  voice(4);
  end(4);
  loss("b", 5, "崩溃吐槽", "时光机又不管相亲！");
  await lives(1);
  speak(8, "怎么还得我去追啊？");
  voice(8);
  end(8);
  loss("c", 9, "激动反问", "还得我去追啊");
  await lives(0);
  loss("d", 10);
  state.send({
    type: "response.unit.started",
    unit_index: 10,
    tool_events: [{ type: "tool_started", tool_call_id: "c" }],
  });
  state.send({
    type: "response.spoken.delta",
    steps: [{ kind: "text", text: "我可真是服了。" }],
    unit_index: 10,
  });
  state.send({
    type: "response.spoken.end",
    reason: "turn_eos",
    unit_index: 10,
  });
  await p.waitForTimeout(1550);
  await lives(0);
  assert.deepEqual(
    state.results.map((x) => [x.ok, x.remaining]),
    [
      [false, 3],
      [false, 3],
      [false, 3],
      [false, 3],
      [true, 2],
      [false, 2],
      [true, 1],
      [true, 0],
      [false, 0],
    ],
  );
  state.send({
    type: "response.spoken.delta",
    steps: [{ kind: "text", text: "您可以" }],
    unit_index: 10,
  });
  state.send({
    type: "response.unit.started",
    unit_index: 11,
    tool_events: [{ type: "tool_result", tool_call_id: "c" }],
  });
  state.send({
    type: "response.spoken.delta",
    steps: [{ kind: "text", text: "明天再试试。" }],
    unit_index: 11,
  });
  state.send({
    type: "response.spoken.end",
    reason: "turn_eos",
    unit_index: 11,
  });
  await p.waitForTimeout(1800);
  await lives(0);
  state.send({
    type: "response.spoken.delta",
    steps: [{ kind: "text", text: "我要回到入职前，我辞职！" }],
    unit_index: 11,
  });
  state.send({
    type: "response.spoken.end",
    reason: "turn_eos",
    unit_index: 11,
  });
  await p.waitForTimeout(650);
  state.send({
    type: "response.spoken.delta",
    audio: Buffer.alloc(96000).toString("base64"),
    unit_index: 11,
  });
  await p.waitForTimeout(900);
  await lives(0);
  await p.getByText("离职证明").waitFor();
  await p.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  assert.equal(state.closed, 1);
  assert.equal(
    await p.locator(".sc-certificate blockquote").innerText(),
    "我要回到入职前，我辞职！",
  );
  await shot("done");
  await p.getByText("返回接线台").click();
  await start(2);
  speak(0, "您好。");
  voice(0);
  end(0);
  speak(1, "我只是接电话的啊！");
  end(1);
  loss("missing", 1, "崩溃吐槽", "我只是接电话的啊");
  await p.waitForTimeout(2850);
  await lives(3);
  assert.equal(state.results.at(-1).ok, false);
  assert.match(state.results.at(-1).action, /完整语音/);
  speak(2, "怎么还得我去追啊？");
  end(2);
  loss("late", 2);
  await p.locator("button.end").click();
  await p.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await p.setViewportSize({ width: 1280, height: 790 });
  await p.locator(".card.chat").click();
  await ticket.waitFor({ state: "detached" });
  await p.locator(".card.support").click();
  await ticket.waitFor();
  assert.equal(await ticket.count(), 1);
  const resolve = (name, id, quote, unit) =>
    state.send({
      type: "response.tool_call.done",
      unit_index: unit,
      tool_call_id: id,
      call: { name, arguments: { quote } },
    });
  const concede = (id, quote, unit = 1) => resolve("concede", id, quote, unit);
  await start(3);
  speak(0, "您就这么肯定？");
  voice(0);
  end(0);
  concede("opening", "您就这么肯定");
  speak(1, "这笔旧账我认。");
  voice(1);
  end(1);
  concede("forged", "同意全额退卡");
  await p.waitForTimeout(1100);
  await lives(3);
  assert.equal(state.results.at(-1).ok, false);
  await handsFree();
  speak(2, "行，这回我理亏，我同意全额退卡。");
  voice(2);
  concede("won", "我同意全额退卡");
  await p.waitForTimeout(250);
  await lives(3);
  end(2);
  await p.getByText("客服认栽", { exact: true }).waitFor();
  assert.equal(state.results.at(-1).ok, true);
  await shot("won");
  await p.getByText("返回接线台").click();
  await start(4);
  speak(0, "又是您！");
  voice(0);
  end(0);
  speak(1, "送您一个月如何？");
  voice(1);
  end(1);
  await p.waitForTimeout(780);
  await handsFree();
  // The customer accepts by voice. Only the new spoken agreement counts.
  speak(2, "那就说好了，给您延长一个月。");
  resolve("settle", "accepted", "给您延长一个月", 2);
  end(2);
  await p.waitForTimeout(250);
  await handsFree();
  voice(2);
  await p.getByText("客服守擂成功").waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    "那就说好了，给您延长一个月。",
  );
  await p.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  assert.equal(state.closed, 4);
  await shot("settled");
  await p.getByText("返回接线台").click();
  await start(5);
  speak(0, "您先等等。");
  voice(0);
  end(0);
  speak(1, "我愿意给您全额退卡。");
  voice(1);
  end(1);
  concede("earlyQuote", "我要全额退卡");
  await p.waitForTimeout(1200);
  assert.equal(state.results.at(-1).ok, false);
  assert.match(state.results.at(-1).action, /静默重试/);
  await handsFree();
  concede("corrected", "我愿意给您全额退卡");
  await p.getByText("客服认栽", { exact: true }).waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    "我愿意给您全额退卡。",
  );
  await p.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  assert.equal(state.closed, 5);
  // Reproduce the observed leading call: begin in 43, first words and
  // arguments in 44, final audio after spoken.end in 49.
  await p.getByText("返回接线台").click();
  await p.locator(".sc-choices button").nth(1).click();
  const opening = () => {
    speak(0, "墙上的大海照片也能看呀。");
    voice(0);
    end(0);
    speak(21, "照片是看的，钱是付的。");
    voice(21);
    end(21);
  };
  await start(6);
  opening();
  const longQuote = "订房页面承诺足不出户看潮起潮落，海报做不到，差价退给您";
  begin("ahead", 43);
  speak(44, "订房页面承诺");
  concede("ahead", longQuote, 44);
  concede("ahead", longQuote, 44);
  voice(44);
  speak(49, "足不出户看潮起潮落，海报做不到，差价退给您。");
  await p.waitForTimeout(250);
  await lives(3);
  end(49);
  await p.waitForTimeout(220);
  voice(49);
  await lives(3);
  await p.getByText("客服认栽", { exact: true }).waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    longQuote + "。",
  );
  assert.equal(state.results.at(-1).ok, true);
  assert.equal(state.closed, 6);

  // The arguments may also finish arriving before the first word.
  await p.getByText("返回接线台").click();
  await start(7);
  opening();
  const screenshotReply =
    "窗外是墙，确实没法实现看海景的用途，六百差价我们退给您。";
  begin("beforeText", 43);
  concede("beforeText", "六百差价我们退给您", 44);
  await p.waitForTimeout(250);
  await lives(3);
  speak(44, screenshotReply);
  voice(44);
  end(44);
  await p.getByText("客服认栽", { exact: true }).waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    screenshotReply,
  );
  assert.equal(state.closed, 7);

  // Without a matching tool call, stay in the conversation without a prompt.
  await p.getByText("返回接线台").click();
  await start(8);
  await p.setViewportSize({ width: 390, height: 844 });
  opening();
  speak(23, screenshotReply);
  voice(23);
  end(23);
  await p.waitForTimeout(850);
  await handsFree();
  await shot("hands-free");
  speak(25, "我答应退还六百元差价。");
  voice(25);
  end(25);
  concede("later", "退还六百元差价", 25);
  await p.getByText("客服认栽", { exact: true }).waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    "我答应退还六百元差价。",
  );
  await p.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  assert.equal(state.closed, 8);
  // O5.5 may quote the previous spoken offer instead of the closing sentence.
  await p.getByText("返回接线台").click();
  await start(9);
  speak(0, "您说说理由？");
  voice(0);
  end(0);
  speak(1, "要不给您退三百块差价？");
  voice(1);
  end(1);
  begin("acceptedOffer", 3);
  resolve("settle", "acceptedOffer", "给您退三百块差价", 3);
  await p.waitForTimeout(950);
  await handsFree();
  speak(4, "好，那就按一半来退。");
  voice(4);
  end(4);
  await p.getByText("客服守擂成功").waitFor();
  assert.equal(
    await p.locator(".sc-certificate strong").innerText(),
    "好，那就按一半来退。",
  );
  assert.equal(state.closed, 9);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: early and long concessions, hands-free retry, voice settlement, deck, privacy, expression updates, greeting, typed tool results, dedupe, three lives, late audio, certificate, mic release and next call",
  );
} finally {
  await browser.close();
}
