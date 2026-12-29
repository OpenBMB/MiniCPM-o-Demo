import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { clientTraceHandler } from './server/client-trace';
import { applicationHandler } from './server/application';
import { experienceBootstrapHandler } from './server/experience-bootstrap';
import { attachSpeedProbeServer, handleSpeedProbeHttp } from './server/speed-probe';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { configureProxyTrace } from './server/proxy-trace';
import { settingsPresetsHandler } from './server/settings-presets';
import { webrtcOfferHandler } from './server/webrtc-offer';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const sessions = env.PLAYGROUND_SESSION_TARGET || env.PLAYGROUND_PRESET_TARGET;
  const gallery = env.PLAYGROUND_GALLERY_TARGET;
  const uicard = env.PLAYGROUND_UICARD_TARGET;
  const secure = env.PLAYGROUND_PROXY_TLS_INSECURE !== '1';
  // 模型网关只有 ws:// 时，https 页面不能直连（浏览器拦截混合内容），由本服务同源转发。
  const api = env.PLAYGROUND_API_TARGET;
  const https =
    env.PLAYGROUND_HTTPS_CERT && env.PLAYGROUND_HTTPS_KEY
      ? {
          cert: readFileSync(env.PLAYGROUND_HTTPS_CERT),
          key: readFileSync(env.PLAYGROUND_HTTPS_KEY),
        }
      : undefined;
  return {
    // Set VITE_PUBLIC_BASE_PATH when serving the app below a URL prefix.
    // Relative assets remain available for legacy root deployments.
    base: env.VITE_PUBLIC_BASE_PATH || './',
    plugins: [
      react(),
      {
        name: 'playground-application',
        configureServer(server) {
          const handle = applicationHandler(env);
          const offer = webrtcOfferHandler(env);
          server.middlewares.use((req, res, next) => {
            void offer(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          const settingsPresets = settingsPresetsHandler(env);
          server.middlewares.use((req, res, next) => {
            void settingsPresets(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          const bootstrapExperience = experienceBootstrapHandler(env);
          const collectTrace = clientTraceHandler(env);
          server.middlewares.use((req, res, next) => {
            void bootstrapExperience(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          server.middlewares.use((req, res, next) => {
            void collectTrace(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          server.middlewares.use((req, res, next) => {
            if (!handleSpeedProbeHttp(req, res)) next();
          });
          server.middlewares.use((req, res, next) => {
            void handle(req, res)
              .then((handled) => {
                if (!handled) next();
              })
              .catch(next);
          });
          if (server.httpServer) {
            const probe = attachSpeedProbeServer(server.httpServer);
            server.httpServer.once('close', probe.close);
          }
        },
        configurePreviewServer(server) {
          const handle = applicationHandler(env);
          const offer = webrtcOfferHandler(env);
          server.middlewares.use((req, res, next) => {
            void offer(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          const settingsPresets = settingsPresetsHandler(env);
          server.middlewares.use((req, res, next) => {
            void settingsPresets(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          const bootstrapExperience = experienceBootstrapHandler(env);
          const collectTrace = clientTraceHandler(env);
          server.middlewares.use((req, res, next) => {
            void bootstrapExperience(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          server.middlewares.use((req, res, next) => {
            void collectTrace(req, res).then(handled => { if (!handled) next(); }).catch(next);
          });
          server.middlewares.use((req, res, next) => {
            if (!handleSpeedProbeHttp(req, res)) next();
          });
          server.middlewares.use((req, res, next) => {
            void handle(req, res)
              .then((handled) => {
                if (!handled) next();
              })
              .catch(next);
          });
          if (server.httpServer) {
            const probe = attachSpeedProbeServer(server.httpServer);
            server.httpServer.once('close', probe.close);
          }
        },
      },
    ],
    server: {
      port: 5186,
      strictPort: true,
      fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
      https,
      // Application tool endpoints, plus the model gateway when PLAYGROUND_API_TARGET is set.
      proxy: {
        ...(api
          ? Object.fromEntries(
              ['/e/', '/v1/'].map((path) => [
                path,
                {
                  target: api,
                  changeOrigin: true,
                  secure,
                  ws: true,
                  configure: (proxy) => configureProxyTrace(proxy, env),
                },
              ]),
            )
          : {}),
        ...(uicard ? { '/api/demos/uicard': { target: uicard, changeOrigin: true, secure } } : {}),
        ...(gallery
          ? {
              '/api/demos': { target: gallery, changeOrigin: true, secure },
              '/demos': { target: gallery, changeOrigin: true, secure },
            }
          : {}),
        ...(sessions
          ? Object.fromEntries(
              ['/api/sessions', '/s/'].map((path) => [
                path,
                { target: sessions, changeOrigin: true, secure },
              ]),
            )
          : {}),
      },
    },
    preview: { port: 5186, strictPort: true, https },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url)),
          mobile: fileURLToPath(new URL('./mobile/index.html', import.meta.url)),
        },
      },
    },
  };
});
