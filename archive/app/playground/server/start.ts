import { createServer } from 'node:http';
import { applicationHandler } from './application.ts';
import { settingsPresetsHandler } from './settings-presets.ts';
import { renderedAudioHandler } from './rendered-audio.ts';
import { clientTraceHandler } from './client-trace.ts';
import { experienceBootstrapHandler } from './experience-bootstrap.ts';
import { sessionStorageHandler } from './session-storage.ts';
import { webrtcOfferHandler } from './webrtc-offer.ts';
const host = process.env.PLAYGROUND_APP_HOST || '127.0.0.1';
const port = Number(process.env.PLAYGROUND_APP_PORT || 5187);
const handle = applicationHandler();
const presets = settingsPresetsHandler();
const renderedAudio = renderedAudioHandler();
const collectTrace = clientTraceHandler();
const bootstrapExperience = experienceBootstrapHandler();
const storeSession = sessionStorageHandler();
const webrtcOffer = webrtcOfferHandler();
createServer((req, res) => {
  void webrtcOffer(req, res)
    .then((handled) => handled || presets(req, res))
    .then((handled) => handled || bootstrapExperience(req, res))
    .then((handled) => handled || collectTrace(req, res))
    .then((handled) => handled || renderedAudio(req, res))
    .then((handled) => handled || storeSession(req, res))
    .then((handled) => handled || handle(req, res))
    .then((handled) => {
      if (!handled) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Not found' }));
      }
    })
    .catch(() => {
      res.writeHead(500);
      res.end();
    });
}).listen(port, host, () => console.log(`Playground application: http://${host}:${port}`));
