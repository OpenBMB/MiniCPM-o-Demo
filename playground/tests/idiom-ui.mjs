import assert from "node:assert/strict";

// Runs inside smoke.mjs with the existing fake media and WebSocket fixture.
export async function checkIdiom({ page, base, button, screenshot }) {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto(base + "#idiom");
  await button("开始猜成语").waitFor();
  await page
    .locator(".card.idiom")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await screenshot("idiom-card");
  await button("开始猜成语").click();
  await page.waitForFunction(
    () =>
      window.gameSocket?.log.messages.some((m) => m.event === "idiom_1") &&
      window.gameSocket.log.changes > 0,
  );
  const target = await page.locator(".ig-target").innerText();
  const quick = page.getByLabel("插话时快速停播");
  assert.equal(await quick.isChecked(), false);
  await quick.check();
  await quick.uncheck();
  const log = await page.evaluate(() => window.gameSocket.log);
  assert.equal(log.mode, "omni");
  assert.equal(log.messages.find((m) => m.type === "session.init").tools, 3);
  assert.ok(!JSON.stringify(log).includes(target));
  let unit = 0;
  async function act(name, args, id = crypto.randomUUID()) {
    return page.evaluate(
      ({ unit, name, args, id }) => {
        const s = window.gameSocket;
        const before = s.log.messages.length;
        s.receive({
          type: "response.tool_call.done",
          unit_index: unit,
          tool_call_id: id,
          call: { name, arguments: JSON.stringify(args) },
        });
        const result = s.log.messages
          .slice(before)
          .find((m) => m.type === "input.tool_result");
        if (result) return JSON.parse(result.content);
      },
      { unit: ++unit, name, args, id },
    );
  }
  const partial = {
    round: 1,
    confirmed: '""',
    word: target[0] + "___",
    clue: "第一个字的提示",
  };
  await button("静音").click();
  await button("取消静音").waitFor();
  assert.equal((await act("next_round", { round: 1 })).ok, false);
  const premature = await act("guess", { ...partial, confirmed: "1" });
  assert.equal(premature.ok, true);
  assert.equal(premature.board, "____");
  assert.match(premature.action, /忽略/);
  assert.equal((await act("guess", partial, "partial")).board, "____");
  assert.equal(await act("guess", partial, "partial"), undefined);
  assert.equal(
    (await act("confirm", { round: 1, word: partial.word, positions: "1" })).ok,
    false,
  );
  const hit = button("确认第1字" + target[0]);
  await hit.click();
  await page.locator(".ig-squares .ink").waitFor();
  await button("撤销确认").click();
  await page.locator(".ig-squares .ink").waitFor({ state: "hidden" });
  await hit.click();
  await button("取消静音").click();
  const full = {
    round: 1,
    confirmed: "",
    word: target,
    clue: "根据刚刚补充的动作和描述再猜一次",
  };
  assert.equal((await act("guess", full)).board, partial.word);
  await button("确认整句").waitFor();
  assert.equal((await act("next_round", { round: 1 })).ok, false);
  const vid = await page.locator(".workspace video").boundingBox(),
    fill = await page.locator(".idiom-fill").boundingBox(),
    paper = await page.locator(".idiom-paper").boundingBox();
  assert.ok(
    vid.x + vid.width <= paper.x &&
      vid.y + vid.height <= fill.y &&
      vid.x === fill.x,
  );
  await screenshot("idiom");
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot("idiom-mobile");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await button("静音").click();
  await button("取消静音").waitFor();
  await button("确认整句").click();
  await page.getByText("挑战成功").waitFor();
  assert.equal((await act("next_round", { round: 1 })).ok, false);
  await button("取消静音").click();
  // Chromium's virtual microphone emits a periodic tone, standing in for speech.
  async function withMic(name, args) {
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(120);
      const r = await act(name, args);
      if (r.ok) return r;
    }
    assert.fail("No simulated microphone activity for " + name);
  }
  const advanced = await withMic("next_round", { round: 1 });
  assert.equal(advanced.round, 2);
  assert.equal(advanced.board, "____");
  assert.equal(advanced.done, false);
  assert.equal((await act("next_round", { round: 1 })).ok, false);
  await page.waitForFunction(
    (t) => document.querySelector(".ig-target").textContent !== t,
    target,
  );
  assert.equal(await page.locator(".ig-squares .ink").count(), 0);
  assert.equal((await act("guess", full)).ok, false);
  const second = await page.locator(".ig-target").innerText();
  await page.evaluate((word) => {
    for (const part of [word.slice(0, 2), word.slice(2)])
      window.gameSocket.receive({
        type: "response.spoken.delta",
        unit_index: 8,
        steps: [{ kind: "text", text: part }],
      });
  }, second);
  await act("guess", {
    round: 2,
    confirmed: "",
    word: second[0] + "__" + second[3],
    clue: "听到提示",
  });
  await button("确认口头答案").waitFor();
  assert.equal(await page.locator(".ig-squares .ink").count(), 0);
  await button("确认口头答案").click();
  await page.getByText("挑战成功").waitFor();
  await button("下一题").click();
  assert.equal(await button("确认口头答案").count(), 0);
  const third = await page.locator(".ig-target").innerText();
  await act("guess", { ...full, round: 3, word: third });
  const both = await withMic("confirm", {
    round: 3,
    word: third,
    positions: "1234",
    next: true,
  });
  assert.equal(both.round, 4);
  assert.equal(both.board, "____");
  await page.getByText(/第 4 题/).waitFor();
  await button("挂断").click();
  await page.waitForFunction(
    () =>
      window.gameSocket.log.closed &&
      window.tracks.every((t) => t.readyState === "ended"),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log(
    "Idiom secret, confirmation, undo, layout, new round, stale result and release OK",
  );
}
