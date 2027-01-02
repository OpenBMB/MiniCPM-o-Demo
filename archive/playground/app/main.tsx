import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronLeft,
  ChevronRight,
  PhoneCall,
  Video,
  Mic,
  Copy,
  CodeXml,
  Link2,
  X,
  PanelLeft,
  Menu,
  Check,
  CircleHelp,
  LoaderCircle,
  RotateCw,
  KeyRound,
} from "lucide-react";
import { catalog, featured, loadCase, type Card, type Entry } from "./catalog";
import {
  getApiKey,
  loadModel,
  model,
  prefix,
  primeAudio,
  setApiKey,
} from "./runtime";
import { Call } from "./Call";
import { setLang, t, useLang } from "../../app/playground/shared/i18n";
import { LangSwitch } from "../../app/playground/shared/ui/LangSwitch";
import "./style.css";
import "../cases/story/gallery.css";

const selected = () =>
  catalog.find((c) => c.id === location.hash.slice(1)) ?? featured[0];
// Keep only scene options when sharing, never unrelated query parameters.
function sceneLink(id: Card["id"]) {
  const url = new URL("/#" + id, location.origin);
  const query = new URLSearchParams(location.search);
  const keys =
    id === "flight" ? ["speed", "voice", "route"] :
    id === "fruit" ? ["fruit"] :
    id === "reading" ? ["paper", "rooms"] : [];
  for (const key of keys) {
    const value = query.get(key);
    if (value) url.searchParams.set(key, value);
  }
  return url.href;
}
type Panel = "config" | "help" | "key";
function App() {
  const lang = useLang();
  const [card, setCard] = useState<Card>(selected);
  const [loaded, setLoaded] = useState<{
    id: string;
    entry: Entry;
    error?: string;
  }>();
  const entry = loaded?.id === card.id ? loaded.entry : undefined;
  const [video, setVideo] = useState(false);
  const [inCall, call] = useState(false);
  const [panel, open] = useState<Panel | null>(null);
  const [collapsed, collapse] = useState(false);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [keySaved, setKeySaved] = useState(() => Boolean(getApiKey()));
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef(0);
  const deck: readonly Card[] = featured.some((c) => c === card)
    ? featured
    : [card, ...featured];
  const index = deck.indexOf(card);
  const useVideo =
    entry?.input === "video" || (entry?.input === "either" && video);
  const url = sceneLink(card.id);
  const config = JSON.stringify(
    {
      model,
      mode: useVideo ? "omni" : "audio",
      version: entry?.version,
      system: {
        prefix: prefix(useVideo),
        prompt: entry?.prompt || "",
        narrationPrompt: entry?.narrationPrompt,
        tools: entry?.tools || [],
      },
    },
    null,
    2,
  );
  const tab = (n: number) =>
    deck[(index + n + deck.length) % deck.length];
  function go(next: Card) {
    setMenu(false);
    if (next.id === card.id) return;
    if (inCall && !confirm(t("挂断当前通话并切换场景？"))) return;
    location.hash = next.id;
  }
  useEffect(() => {
    const route = () => {
      call(false);
      open(null);
      setMenu(false);
      setCard(selected());
    };
    window.addEventListener("hashchange", route);
    return () => {
      window.removeEventListener("hashchange", route);
    };
  }, []);
  useEffect(() => {
    document.title = t(card.title) + " · O5.5 Playground";
  }, [card, lang]);
  useEffect(() => {
    let live = true;
    loadCase(card)
      .then((entry) => {
        if (live) setLoaded({ id: card.id, entry });
      })
      .catch(() => {
        if (live)
          setLoaded({
            id: card.id,
            entry: null,
            error: t("场景加载失败，请检查该场景后刷新。"),
          });
      });
    return () => {
      live = false;
    };
  }, [card, lang]);
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
      if (panel || inCall || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        go(tab(e.key === "ArrowRight" ? 1 : -1));
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  useEffect(() => {
    if (panel) dialog.current?.showModal();
    else dialog.current?.close();
  }, [panel]);
  async function copy(s: string) {
    try {
      await navigator.clipboard.writeText(s);
      setCopied(s);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      window.prompt(t("复制以下内容"), s);
    }
  }
  function saveKey(clear = false) {
    const value = clear ? "" : keyDraft.trim();
    setApiKey(value);
    setKeyDraft(value);
    setKeySaved(Boolean(value));
  }
  const names = {
    config: t("Prompt / Tools"),
    help: t("使用说明"),
    key: t("设置 API Key"),
  };
  return (
    <div
      className={
        "shell" + (collapsed ? " collapsed" : "") + (menu ? " menu" : "")
      }
    >
      {menu && (
        <button
          className="scrim"
          aria-label={t("关闭侧栏")}
          onClick={() => setMenu(false)}
        />
      )}
      <aside>
        <div className="brand">
          <img src="/brand.svg" alt="" />
          {t("面壁智能")}
        </div>
        <h2>{t("体验中心")}</h2>
        <nav>
          {featured.map(
            (c) => (
              <button
                key={c.id}
                aria-current={card.id === c.id ? "page" : undefined}
                onClick={() => go(c)}
              >
                <c.icon />
                {t(c.title)}
              </button>
            ),
          )}
        </nav>
        <div className="footnav">
          <button
            onClick={() => {
              setMenu(false);
              open("help");
            }}
          >
            <CircleHelp />
            {t("使用说明")}
          </button>
        </div>
      </aside>
      <main>
        <button
          className="fold"
          onClick={() => collapse(!collapsed)}
          aria-label={collapsed ? t("展开侧栏") : t("收起侧栏")}
        >
          {collapsed ? <PanelLeft /> : <ChevronLeft />}
        </button>
        <header>
          <div className="model">
            <button
              className="mobile"
              onClick={() => setMenu(true)}
              aria-label={t("打开侧栏")}
            >
              <Menu />
            </button>
            <img src="/brand.svg" alt="" />
            MiniCPM-o 5.5
          </div>
          <div className="tabs">
            <button
              className="active"
              onClick={() => {
                if (!inCall) go(featured[0]);
              }}
            >
              {t("场景体验")}
            </button>
          </div>
          <div className="header-actions">
            <LangSwitch
              onChange={(next) => {
                if (inCall && !confirm(t("切换语言会结束当前通话，继续吗？"))) return;
                if (inCall) call(false);
                setLang(next);
              }}
            />
            <button
              className="config key-config"
              onClick={() => {
                setKeyDraft(getApiKey());
                open("key");
              }}
            >
              <KeyRound />
              {t("API Key")}
            </button>
            <button className="config primary" onClick={() => open("config")}>
              <CodeXml />
              Prompt / Tools
            </button>
          </div>
        </header>
        {inCall && entry ? (
          <Call
            card={card}
            entry={entry}
            video={useVideo}
            finish={() => call(false)}
          />
        ) : (
          <section className="picker">
            <div className="heading" aria-live="polite">
              <h1>{t(card.headline)}</h1>
              {card.hint && <p>{t(card.hint)}</p>}
            </div>
            <div className="controls">
              <button aria-label={t("上一个场景")} onClick={() => go(tab(-1))}>
                <ChevronLeft />
              </button>
              {entry?.input === "either" && (
                <button title={t("切换语音或视频")} onClick={() => setVideo(!video)}>
                  {video ? <Video /> : <Mic />}
                  {video ? t("视频通话") : t("语音通话")}
                </button>
              )}
              <button onClick={() => copy(url)}>
                {copied === url ? <Check /> : <Link2 />}
                {copied === url ? t("已复制") : t("复制链接")}
              </button>
              <button aria-label={t("下一个场景")} onClick={() => go(tab(1))}>
                <ChevronRight />
              </button>
            </div>
            <div
              className="deck"
              onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
              onTouchEnd={(e) => {
                const dx = e.changedTouches[0].clientX - touch.current;
                if (Math.abs(dx) > 45) go(tab(dx < 0 ? 1 : -1));
              }}
            >
              {deck.map((c, i) => {
                const pos = ((i - index + deck.length + 2) % deck.length) - 2;
                return (
                  <button
                    className={"card " + c.id}
                    key={c.id}
                    aria-pressed={c === card}
                    style={{ "--pos": pos } as React.CSSProperties}
                    onClick={() => go(c)}
                  >
                    {c.id === "chat" ? (
                      <img src="/chat.png" alt="" />
                    ) : c.id === "idiom" ? (
                      <span className="idiom-cover" aria-hidden="true">
                        {(lang === "en" ? ["Y", "O", "U", "?"] : ["你", "说", "我", "?"]).map(
                          (letter) => <b key={letter}>{letter}</b>,
                        )}
                      </span>
                    ) : c.id === "fruit" || c.id === "flight" ? (
                      <c.icon className="agent-cover" aria-hidden="true" />
                    ) : (
                      <span
                        className="cover"
                        style={{ backgroundPosition: c.position }}
                      />
                    )}
                    <strong>{t(c.title)}</strong>
                  </button>
                );
              })}
            </div>
            <div className="action">
              {entry ? (
                <button
                  className="primary start"
                  onClick={() => {
                    primeAudio();
                    call(true);
                  }}
                >
                  <PhoneCall />
                  {card.id === "story" ? t("开始共创") :
                    card.id === "fruit" ? t("开始切水果") :
                    card.id === "idiom" ? t("开始猜成语") :
                    card.id === "flight" ? t("开始飞行") : t("开始通话")}
                </button>
              ) : entry === undefined ? (
                <LoaderCircle />
              ) : loaded?.error ? (
                <button onClick={() => location.reload()}>
                  <RotateCw />
                  {t(loaded.error)}
                </button>
              ) : (
                <span className="pending">{t("玩法待确认 · 暂未开放通话")}</span>
              )}
            </div>
          </section>
        )}
        <footer>
          {inCall
            ? t("通话由 MiniCPM-o 5.5 提供，内容仅供参考")
            : t("AI 生成内容仅供参考")}
        </footer>
      </main>
      <dialog
        ref={dialog}
        onCancel={() => open(null)}
        onClick={(e) => {
          if (e.target === dialog.current) open(null);
        }}
      >
        <article>
          <div className="row">
            <h2>{panel && names[panel]}</h2>
            <button aria-label={t("关闭")} onClick={() => open(null)}>
              <X />
            </button>
          </div>
          {panel === "config" && (
            <>
              <p>
                {t(card.title)} · {entry?.version || t("预览")}
              </p>
              {entry ? (
                <>
                  <p>{t("以下为公开配置。")}</p>
                  <pre>{config}</pre>
                  <button className="primary" onClick={() => copy(config)}>
                    <Copy />
                    {copied === config ? t("已复制") : t("复制配置")}
                  </button>
                </>
              ) : (
                <p>{t("尚未配置场景 Prompt 和工具。玩法确认后在这里查看。")}</p>
              )}
            </>
          )}
          {panel === "key" && (
            <>
              <p>
                {t("请输入 ModelBest API Key。Key 仅保存在当前浏览器，不会写入 URL 或页面配置。")}
              </p>
              <input
                className="key-input"
                type="password"
                autoComplete="off"
                value={keyDraft}
                placeholder={t("API Key")}
                onChange={(e) => setKeyDraft(e.target.value)}
              />
              <div className="key-actions">
                <button className="primary" onClick={() => saveKey()}>
                  {t("保存")}
                </button>
                <button onClick={() => saveKey(true)}>{t("清除")}</button>
              </div>
              <p>
                {keySaved
                  ? t("Key 已保存到当前浏览器。")
                  : t("尚未设置 API Key。")}
              </p>
            </>
          )}
          {panel === "help" && (
            <>
              <p>
                {t("首次使用前，请点击右上角 API Key 并填写密钥。Key 仅保存在当前浏览器。")}
              </p>
              <p>
                {t("点击卡片、按左右方向键或滑动切换场景。复制链接可以直达当前场景。新版本就绪后刷新页面即可。")}
              </p>
              <p>
                {t("成语大会使用摄像头和麦克风，其他四个场景向 O5.5 发送画布和麦克风输入。开始通话后连接模型服务，可能产生用量。切换场景会结束当前页的通话。")}
              </p>
            </>
          )}
        </article>
      </dialog>
    </div>
  );
}
void loadModel().finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
