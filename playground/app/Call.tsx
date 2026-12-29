import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Mic, MicOff, PhoneOff } from "lucide-react";
import type { Card, Case } from "./catalog";
import { createCall } from "./runtime";
import { t, useLang } from "../../app/playground/shared/i18n";
export function Call({
  card,
  entry,
  video,
  finish,
}: {
  card: Card;
  entry: Case;
  video: boolean;
  finish: () => void;
}) {
  useLang();
  const [call] = useState(() => createCall(card, entry, video));
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const [quick, setQuick] = useState(call.quickInterruptDefault);
  const stage = useRef<HTMLDivElement>(null),
    camera = useRef<HTMLVideoElement>(null);
  const c = call.controller;
  const view = useSyncExternalStore(c.subscribe, c.snapshot);
  useEffect(() => {
    call.quickInterrupt(quick);
    return () => call.quickInterrupt(false);
  }, [call, quick]);
  useEffect(() => {
    const close = () => call.close();
    window.addEventListener("pagehide", close);
    call.connect(stage.current!, camera.current!, () => setEnded(true)).catch((err) => {
      setError(err.message);
      close();
    });
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [call]);
  const status = {
    idle: t("准备通话"),
    connecting: t("正在连接"),
    listening: t("正在听"),
    speaking: t("正在说话"),
    generating: t("思考中"),
    queued: t("排队中"),
    error: t("连接失败"),
  }[view.phase];
  const fault = error || view.error;
  return (
    <section className="call">
      <h1>{t(card.title)}</h1>
      <div className="workspace">
        <video muted autoPlay playsInline hidden={!video || entry.videoSource === "canvas"} ref={camera} />
        <div ref={stage} hidden={!entry.create} className="stage-host" />
        {!video && !entry.create && (
          <img className="avatar" src="/chat.png" alt="" />
        )}
      </div>
      <p role="status">
        {fault ||
          view.sceneNotice ||
          (ended ? t("通话已结束") : view.muted ? t("麦克风已静音") : view.detail || status)}
      </p>
      {!fault && !ended && !["fruit", "story", "flight"].includes(card.id) && !view.muted && view.metrics.micWarning && (
        <small>{t("还没有检测到说话声，请检查麦克风输入。")}</small>
      )}
      {!fault && !ended && (
        <div className="caption">
          {view.messages.filter((m) => m.role === "assistant").at(-1)?.text}
        </div>
      )}
      <div className="controls">
        {!fault && !ended && (
          <button onClick={() => c.mute()}>
            {view.muted ? <MicOff /> : <Mic />}
            {view.muted ? t("取消静音") : t("静音")}
          </button>
        )}
        <button className="end" onClick={() => {
          // Release live devices while keeping the drawing available for binding.
          if (card.id === "story" && !ended && !fault && ["listening", "speaking", "generating"].includes(view.phase)) {
            call.hangUp();
            setEnded(true);
          } else finish();
        }}>
          {card.id === "story" && (fault || ended) ? <ArrowLeft /> : <PhoneOff />}
          {fault || ended ? t("返回场景") : t("挂断")}
        </button>
      </div>
      {call.supportsQuickInterrupt && !fault && !ended && (
        <label
          className="quick"
          title={t("插话时先在本机停播，O5.5 继续收听。关闭后可体验原生双工。")}
        >
          <input
            type="checkbox"
            checked={quick}
            onChange={(e) => setQuick(e.target.checked)}
          />
          {t("插话时快速停播")}
        </label>
      )}
    </section>
  );
}
