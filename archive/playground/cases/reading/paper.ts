// The 2017 proceedings edition. Only blank margins have been trimmed.
import { t } from "../../../app/playground/shared/i18n";

export const source =
  "https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf";
export const pageLabels = [
  "标题与摘要",
  "模型架构",
  "Transformer 架构图",
  "注意力机制与公式",
  "多头注意力",
  "计算复杂度",
  "训练方法",
  "翻译结果",
  "模型变体与结论",
  "参考文献 I",
  "参考文献 II",
];
const files = import.meta.glob<string>("./pages/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});
export function loadPages() {
  return Promise.all(
    pageLabels.map(
      (_, i) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () =>
            reject(
              Error(
                t("第 {n} 页加载失败，请刷新后重试。", { n: i + 1 }),
              ),
            );
          image.src =
            files["./pages/p-" + String(i + 1).padStart(2, "0") + ".png"];
        }),
    ),
  );
}

// Draw only the visible part. A full-height canvas can exceed mobile browser limits.
export const width = 800;
export function paperView(
  root: HTMLElement,
  frame: HTMLCanvasElement,
  pages: HTMLImageElement[],
  index: number,
) {
  const height = (width * pages[0].naturalHeight) / pages[0].naturalWidth;
  const step = height + 14;
  const total = pages.length * step - 14;
  const scroll = root.querySelector<HTMLElement>(".paper-scroll")!;
  const sheet = scroll.firstElementChild as HTMLElement;
  const select = root.querySelector("select")!;
  const zoom = root.querySelector("button")!;
  const output = frame.getContext("2d", { alpha: false })!;
  for (const [i, label] of pageLabels.entries()) {
    const option = new Option(
      t("第 {n} 页 · {label}", { n: i + 1, label: t(label) }),
      String(i),
    );
    select.add(option);
  }
  frame.setAttribute(
    "aria-label",
    t("Attention Is All You Need 论文原文与批注"),
  );
  frame.setAttribute("role", "img");
  sheet.append(frame);
  let factor = 1;
  function layout() {
    const pageWidth = scroll.clientWidth * factor;
    sheet.style.width = pageWidth + "px";
    sheet.style.height = (pageWidth * total) / width + "px";
    frame.style.width = scroll.clientWidth + "px";
    frame.style.height = scroll.clientHeight + "px";
    const ratio = Math.min(
      2,
      1440 / Math.max(scroll.clientWidth, scroll.clientHeight),
    );
    const w = Math.max(2, 2 * Math.round((scroll.clientWidth * ratio) / 2)),
      h = Math.max(2, 2 * Math.round((scroll.clientHeight * ratio) / 2));
    if (frame.width !== w) frame.width = w;
    if (frame.height !== h) frame.height = h;
  }
  function view() {
    const ratio = width / (Math.max(scroll.clientWidth, 1) * factor);
    return {
      width: width / factor,
      height: scroll.clientHeight * ratio,
      left: Math.max(0, scroll.scrollLeft * ratio),
      top: Math.max(0, scroll.scrollTop * ratio),
    };
  }
  function jump(i: number) {
    scroll.scrollTop = Math.ceil(
      (i * step * scroll.clientWidth * factor) / width,
    );
    scroll.scrollLeft = 0;
  }
  select.onchange = () => jump(Number(select.value));
  zoom.onclick = () => {
    const before = view();
    factor = factor === 1 ? (scroll.clientWidth < 550 ? 2 : 1.5) : 1;
    zoom.textContent = factor === 1 ? t("放大") : t("适宽");
    layout();
    const scale = (scroll.clientWidth * factor) / width;
    scroll.scrollTop = before.top * scale;
    scroll.scrollLeft =
      (before.left + before.width / 2) * scale - scroll.clientWidth / 2;
  };
  layout();
  jump(index);
  function draw() {
    const v = view();
    if (!v.height) return;
    output.setTransform(
      frame.width / v.width,
      0,
      0,
      frame.height / v.height,
      0,
      0,
    );
    output.fillStyle = "#e6ebee";
    output.fillRect(0, 0, v.width, v.height);
    output.translate(-v.left, -v.top);
    const current = Math.min(
      pages.length - 1,
      Math.floor((v.top + v.height * 0.28) / step),
    );
    if (select.selectedIndex !== current) select.selectedIndex = current;
    for (
      let i = Math.floor(v.top / step);
      i < pages.length && i * step < v.top + v.height;
      i++
    ) {
      output.drawImage(pages[i], 0, i * step, width, height);
    }
    return output;
  }
  return { scroll, zoom, layout, view, draw, total };
}
