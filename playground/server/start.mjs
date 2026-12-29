import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createServer as createVite } from "vite";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.O5_PORT || 18805);
const host = "127.0.0.1:" + port;
const origin = "http://" + host;
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const model = "MiniCPM-o-5.5";
const loopbackHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
const loopbackOrigins = new Set(
  [...loopbackHosts].map((value) => "http://" + value),
);

// The browser connects directly to the realtime API. This server only serves
// the local page, fixed model metadata, and development assets.
function connectSources() {
  const sources = new Set([
    "'self'",
    `ws://127.0.0.1:${port}`,
    `ws://localhost:${port}`,
    "https://api.modelbest.cn",
    "wss://api.modelbest.cn",
    "https://api.modelbest.ai",
    "wss://api.modelbest.ai",
  ]);
  const configured = process.env.VITE_PLAYGROUND_DEFAULT_API?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "http:" || url.protocol === "https:") {
        sources.add(url.origin);
        const socket = new URL(url.origin);
        socket.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        sources.add(socket.origin);
      }
    } catch {
      // Let Vite report invalid API base values at runtime.
    }
  }
  return [...sources].join(" ");
}
const connectSrc = connectSources();

const server = createServer((req, res) => {
  if (
    !req.headers.host ||
    !loopbackHosts.has(req.headers.host) ||
    (req.headers.origin && !loopbackOrigins.has(req.headers.origin))
  ) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self)");
  res.setHeader(
    "Content-Security-Policy",
    `connect-src ${connectSrc}; frame-ancestors 'none'; object-src 'none'`,
  );
  if (req.url === "/health") return res.end("minicpm-o-playground-local-v1");
  // Local model list exposed to the browser.
  if (req.url === "/v1/models") {
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify({
        object: "list",
        data: [{ id: model, object: "model" }],
      }),
    );
  }
  vite.middlewares(req, res);
});
const vite = await createVite({
  server: {
    middlewareMode: true,
    hmr: { server, path: "/__dev", overlay: false },
    fs: { strict: true, allow: [repoRoot] },
  },
  plugins: [
    {
      name: "manual-case-refresh",
      handleHotUpdate(ctx) {
        // Keep live calls on their loaded version, including when another case changes.
        for (const mod of ctx.modules)
          ctx.server.moduleGraph.invalidateModule(mod);
        return [];
      },
    },
  ],
});
server.listen(port, "127.0.0.1", () => console.log("O5.5 Playground  " + origin));
