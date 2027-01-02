import { useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Dices, EyeOff, Swords, FileSearch, Lightbulb } from "lucide-react";
import { challenges, drawIndex } from "./challenges";
import { t, useLang } from "../../../app/playground/shared/i18n";
import "./deck.css";

// Selection survives the Gallery unmount. A call captures one card for its lifetime.
let selected = drawIndex();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function selectedIndex() {
  return selected;
}
function select(i: number) {
  selected = i;
  listeners.forEach((fn) => fn());
}
function shuffle() {
  let next = drawIndex(selected);
  if (next === selected) next = drawIndex(selected);
  select(next);
}

export function Deck({ card }: { card?: number }) {
  useLang();
  const choice = useSyncExternalStore(subscribe, selectedIndex);
  const id = card ?? choice;
  const preview = card === undefined;
  const { icon: Icon, title, goal, incident, evidence, hint } = challenges[id];
  const step = "0" + (id + 1);
  return (
    <section
      className={"sc-ticket" + (preview ? " sc-mini" : "")}
      data-color={id % 4}
      data-card={id}
      aria-label={t("客诉挑战卡")}
    >
      <div className="sc-ticket-head">
        <span>
          <Swords /> {t("客诉挑战")} <b>{step} / 05</b>
        </span>
        {preview ? (
          <button className="sc-shuffle" onClick={shuffle}>
            <Dices />
            {t("随机抽取")}
          </button>
        ) : (
          <span className="sc-only">
            <EyeOff />
            {t("证据和提示仅你可见")}
          </span>
        )}
      </div>
      <div className="sc-content" aria-live="polite" key={id}>
        <div className="sc-title">
          <div className="sc-illustration">
            <Icon />
          </div>
          <div>
            <h3>{t(title)}</h3>
            <div>{t(goal)}</div>
          </div>
        </div>
        <div className="sc-line">{t(incident)}</div>
        {!preview && (
          <div className="sc-facts">
            <div>
              <b>
                <FileSearch />
                {t("证据")}
              </b>
              <span>{t(evidence)}</span>
            </div>
            <div>
              <b>
                <Lightbulb />
                {t("思路")}
              </b>
              <span>{t(hint)}</span>
            </div>
          </div>
        )}
      </div>
      {preview ? (
        <div className="sc-choices">
          {challenges.map(({ icon: Glyph, title: cardTitle }, i) => {
            const label = t(cardTitle);
            const short = t(["鸡腿饭", "海景房", "退耳机", "误机", "健身卡"][i]);
            return (
              <button
                key={i}
                aria-label={label}
                title={label}
                aria-pressed={id === i}
                onClick={() => select(i)}
              >
                <Glyph />
                {short}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="sc-rule">{t("谈成诉求或让客服破防三次就赢")}</div>
      )}
    </section>
  );
}

// The shared picker has no case slot. Mount an owned sibling only while
// support is selected; never replace the Gallery controls or start a call.
export function installPicker() {
  const main = document.querySelector("main");
  if (!main) return;
  const host = document.createElement("div");
  host.className = "sc-card-host";
  let root: Root | undefined;
  function sync() {
    const picker =
      location.hash === "#support"
        ? main?.querySelector('.picker:has(.card.support[aria-pressed="true"])')
        : null;
    if (root && host.parentElement === picker) return;
    root?.unmount();
    root = undefined;
    host.remove();
    if (!picker) return;
    picker.insertBefore(host, picker.querySelector(".action"));
    root = createRoot(host);
    root.render(<Deck />);
  }
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          c.target === main ||
          (c.target as HTMLElement).classList?.contains("support"),
      )
    )
      sync();
  });
  observer.observe(main, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-pressed"],
  });
  sync();
}
