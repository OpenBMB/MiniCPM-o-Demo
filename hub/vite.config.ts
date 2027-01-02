import { defineConfig } from 'vite';
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/gcjArea.json')) return 'coordinates';
          if (id.includes('/node_modules/')) return 'vendor';
        },
      },
    },
  },
});
