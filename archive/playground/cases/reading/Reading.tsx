import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  Check,
  Eye,
  EyeOff,
  BookOpen,
} from "lucide-react";
import { primeAudio } from "../../app/runtime";
import { pageLabels, source } from "./paper";
import { PhotoPicker, usePhoto } from "./rooms/upload";
import { rooms } from "./rooms/scene";
import { readingSession, paperMode, englishMode } from "./session";
import { t, useLang } from "../../../app/playground/shared/i18n";

function Active({
  index,
  upload,
  finish,
}: {
  index: number;
  upload: string;
  finish: () => void;
}) {
  useLang();
  const [call] = useState(() => readingSession(index, upload));
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const [showMark, setMark] = useState(true);
  const [error, fail] = useState("");
  const { c } = call;
  const view = useSyncExternalStore(c.subscribe, c.snapshot);
  const spoken = view.messages
    .filter((m) => m.role === "assistant")
    .at(-1)?.text;
  useEffect(() => {
    const close = call.close;
    // The Gallery does not know this locally mounted call is active.
    const stay = (event: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight"].includes(event.key))
        event.stopPropagation();
    };
    const navigate = (event: MouseEvent) => {
      const button =
        event.target instanceof Element &&
        event.target.closest(
          "aside nav button:not([aria-current]),header .tabs .active",
        );
      if (button && !confirm(t("挂断当前通话并切换场景？")))
        event.stopPropagation();
    };
    window.addEventListener("keydown", stay, true);
    window.addEventListener("click", navigate, true);
    window.addEventListener("pagehide", close);
    call.start(stage.current!, video.current!).catch((e) => {
      fail(e.message);
      close();
    });
    return () => {
      window.removeEventListener("keydown", stay, true);
      window.removeEventListener("click", navigate, true);
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [call]);
  useEffect(() => {
    if (caption.current)
      caption.current.scrollTop = caption.current.scrollHeight;
  }, [spoken]);
  const fault = error || view.error;
  const waiting = englishMode && view.paused;
  const status = {
    idle: t("准备通话"),
    connecting: t("正在连接"),
    listening: t("正在听"),
    speaking: t("正在讲解"),
    generating: t("思考中"),
    queued: t("排队中"),
    error: t("连接失败"),
  }[view.phase];
  return (
    <section className={paperMode ? "call" : "call room-call"}>
      {!paperMode && (
        <div className="room-bar">
          <strong>{upload ? t("我的图片") : t(rooms[index].title)}</strong>
          <span>
            {englishMode ? t("看图学英语") : t("随时开口提问")}
          </span>
          <button
            type="button"
            aria-pressed={showMark}
            onClick={() => setMark(!showMark)}
          >
            {showMark ? <Eye /> : <EyeOff />}
            {showMark
              ? t(englishMode ? "隐藏箭头" : "隐藏圈选")
              : t(englishMode ? "显示箭头" : "显示圈选")}
          </button>
        </div>
      )}
      <div className="workspace">
        <video hidden muted playsInline autoPlay ref={video} />
        <div
          ref={stage}
          className={showMark ? "stage-host" : "stage-host room-clean"}
        />
      </div>
      <p role="status">
        {fault
          ? t(fault)
          : view.muted
            ? t("麦克风已静音")
            : view.detail ||
              (waiting ? t("轮到你了，直接开口就好") : status)}
      </p>
      {!fault && (
        <div ref={caption} className="caption">
          {spoken}
        </div>
      )}
      {englishMode && !fault && (
        <div className="word-hints">
          {t("随时问「旁边那个呢？」「这个词怎么拼？」「再读慢一点」")}
        </div>
      )}
      <div className="controls">
        {!fault && (
          <button onClick={() => c.mute()}>
            {view.muted ? <MicOff /> : <Mic />}
            {view.muted ? t("取消静音") : t("静音")}
          </button>
        )}
        <button className="end" onClick={finish}>
          <PhoneOff />
          {fault
            ? paperMode
              ? t("返回选文")
              : t("返回选图")
            : t("挂断")}
        </button>
      </div>
    </section>
  );
}

export function Reading() {
  useLang();
  const [index, select] = useState(0);
  const [active, start] = useState(false);
  const photo = usePhoto();
  useLayoutEffect(() => {
    // Use the Gallery call button, but supply this case's canvas stream.
    const picker = document.querySelector(".reading-host")?.parentElement;
    function begin(e: Event) {
      if (
        active ||
        !(e.target instanceof Element) ||
        !e.target.closest(".action .start")
      )
        return;
      e.stopPropagation();
      if (photo.pending) return;
      primeAudio();
      start(true);
    }
    picker?.addEventListener("click", begin);
    return () => picker?.removeEventListener("click", begin);
  }, [active, photo.pending]);
  if (!active && !paperMode)
    return (
      <section className="room-pick">
        <h1>
          {englishMode
            ? t("选一张图片，和 O5.5 学英语")
            : t("选一张照片，和 O5.5 聊聊室内布局")}
        </h1>
        <p>
          {englishMode
            ? t("说出想学的物件，听 O5.5 示范单词和例句。跟读一遍，让它听听你的发音。")
            : t("O5.5 会边讲边圈出家具。想换个地方看，随时开口打断它。")}
        </p>
        <PhotoPicker photo={photo}>
          <div
            className="room-grid"
            role="group"
            aria-label={t("选择室内照片")}
          >
            {rooms.map((room, i) => (
              <button
                key={room.src}
                type="button"
                aria-pressed={index === i}
                onClick={() => select(i)}
              >
                <img src={room.src} alt="" />
                <span>{t(room.title)}</span>
                {index === i && <Check aria-hidden="true" />}
              </button>
            ))}
          </div>
        </PhotoPicker>
        <div className="room-links">
          <span>{t("开始通话后，O5.5 才会收到所选图片和麦克风声音")}</span>
          {!photo.src && (
            <a
              href={
                "https://www.flickr.com/photo.gne?id=" + rooms[index].source
              }
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("图片来源 ↗")}
            </a>
          )}
          {englishMode ? (
            <a href="?rooms=1#reading">{t("室内看图")}</a>
          ) : (
            <a href="./#reading">{t("看图学英语")}</a>
          )}
          <a href="?paper=1#reading">
            <BookOpen />
            {t("论文共读")}
          </a>
        </div>
      </section>
    );
  return active ? (
    <Active index={index} upload={photo.src} finish={() => start(false)} />
  ) : (
    <div className="reading-pick">
      <a href="?rooms=1#reading">{t("室内看图")}</a>
      <a href="./#reading">{t("看图学英语")}</a>
      <a href={source} target="_blank" rel="noopener noreferrer">
        Attention Is All You Need ↗
      </a>
      <select
        aria-label={t("选择起始页")}
        value={index}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => select(Number(e.target.value))}
      >
        {pageLabels.map((label, i) => (
          <option key={label} value={i}>
            {t("从第 {n} 页开始 · {label}", {
              n: i + 1,
              label: t(label),
            })}
          </option>
        ))}
      </select>
      <span>
        {t("O5.5 用中文讲论文，你来滚动，随时插话。仅共享论文画面和麦克风声音。")}
      </span>
    </div>
  );
}
