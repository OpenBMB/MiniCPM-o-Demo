import type { Case } from "../../app/catalog";
import prompt from "./prompt.txt?raw";

export default {
  version: "sales-7.1",
  input: "video",
  prompt: prompt.trim(),
  create(ctx) {
    // Keep the existing camera preview full width.
    const host = ctx.stageEl.closest<HTMLElement>(".stage-host");
    const video = host?.parentElement?.querySelector("video");
    let phase: "ready" | "intro" | "waiting" | "done" = "ready";

    // A silent reveal after the greeting may leave O5.5 listening. Compare only
    // a tiny, local preview until the next turn. No separate camera or upload.
    const sample = document.createElement("canvas");
    sample.width = 16;
    sample.height = 12;
    const pixels = sample.getContext("2d", { willReadFrequently: true });
    let initial: Uint8ClampedArray | undefined;
    function changed() {
      if (!pixels || !video || video.readyState < 2) return false;
      pixels.drawImage(video, 0, 0, sample.width, sample.height);
      const { data } = pixels.getImageData(0, 0, sample.width, sample.height);
      if (!initial) {
        initial = data;
        return false;
      }
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const diff =
          Math.abs(data[i] - initial[i]) +
          Math.abs(data[i + 1] - initial[i + 1]) +
          Math.abs(data[i + 2] - initial[i + 2]);
        if (diff > 100) count++;
      }
      return count > sample.width * sample.height * 0.08;
    }
    function finish() {
      phase = "done";
      initial = undefined;
      pixels?.clearRect(0, 0, sample.width, sample.height);
    }
    return {
      render() {
        if (host) host.hidden = true;
      },
      onReady() {
        const client = ctx.getClient();
        if (!client || phase !== "ready") return;
        phase = "intro";
        client.sendStandaloneEvent({
          eventId: "sales_connected",
          content:
            "通话已接通。镜头里没拿东西就说挑战原话。已经拿着东西，就简短自称金牌销售，再确认这一件。",
        });
      },
      onSpokenDelta(_event, text) {
        // Audio-only chunks of the greeting can arrive after turn_eos.
        if (!text) return;
        if (phase === "intro" && !initial) changed();
        if (phase === "waiting") finish();
      },
      onSpokenEnd({ reason }) {
        if (phase === "intro" && reason === "turn_eos") phase = "waiting";
        if (phase !== "waiting" || reason !== "listen" || !changed()) return;
        finish();
        ctx.getClient()?.sendStandaloneEvent({
          eventId: "sales_view_changed",
          content:
            "画面有变化。若对方正在展示第一件物品，只问一句确认就停。否则安静等待，不再自我介绍。",
        });
      },
      dispose() {
        finish();
        if (host) host.hidden = false;
      },
    };
  },
} satisfies Case;
