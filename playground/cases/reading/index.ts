import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Reading } from "./Reading";
import { entry } from "./session";

// Local Gallery adapter until the picker exposes a custom pre-call slot.
// The host is our own node. Do not replace any of the Gallery's React nodes.
let root: Root | undefined;
const host = document.createElement("div");
host.className = "reading-host";
let pending = 0;
function route() {
  cancelAnimationFrame(pending);
  if (location.hash !== "#reading") {
    root?.unmount();
    root = undefined;
    host.remove();
    return;
  }
  if (root) return;
  const picker = document.querySelector(
    '.picker:has(.reading[aria-pressed="true"])',
  );
  if (!picker) {
    pending = requestAnimationFrame(route);
    return;
  }
  picker.append(host);
  root = createRoot(host);
  root.render(createElement(Reading));
}
window.addEventListener("hashchange", route);
route();
export default entry;
