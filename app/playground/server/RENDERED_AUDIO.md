# WebAudio rendered-output capture

The playground automatically captures the actual `AudioPlayer` WebAudio output
for every FC and ordinary session. There is no UI switch and no browser
download. `MediaRecorder` emits one `audio/webm` chunk per second; the browser
uploads each chunk asynchronously to `/api/diagnostics/rendered-audio`.

The server stores chunks under `PLAYGROUND_RENDERED_AUDIO_DIR`. If that variable
is unset, it uses `<PLAYGROUND_CLIENT_TRACE_DIR>/rendered-audio`:

```text
<trace_id>__<connection_id>/
├── manifest.json
├── chunk-00000001.webm
└── chunk-00000002.webm
```

The connection directory is created before `session.created`, so failed or
queued connections are still diagnosable. `manifest.json` starts with a null
`api_session_id` and is updated when later chunks carry the session ID. The
trace and rendered-audio upload queues are independent; a slow recording upload
does not block WebSocket traffic or playback. At session stop, the client only
flushes the upload queue and closes the recorder.
