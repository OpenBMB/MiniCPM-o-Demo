import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ["react", "react-dom", "lucide-react", "libopus-wasm"],
  },
  define: {
    "import.meta.env.VITE_CLIENT_TRACE_UPLOAD": JSON.stringify("0"),
    "import.meta.env.VITE_MCP_ENABLED": JSON.stringify("0"),
  },
  server: { cors: false },
});
