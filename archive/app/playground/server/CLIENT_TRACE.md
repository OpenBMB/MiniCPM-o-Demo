# Client metadata collection

This side channel does not change or acknowledge model WebSocket messages.

## Browser integration

The Playground session controller enables uploads to the same-origin `/api/diagnostics/client-trace` endpoint by default. To disable uploads, set `VITE_CLIENT_TRACE_UPLOAD=0` before building the frontend or starting Vite. Changing this build-time setting requires rebuilding an existing production bundle. In-memory trace collection and manual export remain available when uploads are disabled.

The controller passes that URL to `NetworkTrace`, which constructs `TraceUploader({url, traceId, connectionId})`. After each bounded `NetworkTrace.record()` succeeds, call `uploader.enqueue(row)`. Do not await it. The uploader makes its own monotonic `event_seq`; exported in-memory events remain independently available.

After recording session-stop/lifecycle events, call `void uploader.stop()`. Live sessions flush every 5 seconds; session stop/pagehide attempts one bounded keepalive batch. A browser crash or unload is best effort and cannot guarantee delivery. `stats()` reports attempted, queued, pending, dropped and acknowledged sequence counts.

Each batch is at most 64 events/60 KiB. The unsent queue is bounded to 512 events/1 MiB plus one in-flight batch. A failed request or wrong ACK retains that batch unchanged for retry. Only a matching batch ID and last sequence clears it. Queue overflow discards the oldest unsent records and increments the explicit drop counter. The same-origin endpoint is mandatory.

## App integration

Create `clientTraceHandler(env)` once per server and call it before generic `/api/demos` forwarding/static handlers in both Vite middleware and `production.ts`. It returns `true` when it owns the request. Set `PLAYGROUND_CLIENT_TRACE_DIR=/path/owned-by-this-deployment` when starting the server to choose the storage directory. This server-side path is required even though browser uploads default to enabled; without it the endpoint returns 404 and writes nothing.

It accepts only the closed metadata schema and rejects business payload keys. No audio/video/text, credentials or IP addresses are accepted. A persisted batch has restrictive file permissions. Duplicate batches are idempotent; a reused batch identity with different metadata returns 409. ACK follows successful disk write, not browser send completion. `writeFile()` completion is not an `fsync` durability guarantee.

Bounds: 64 KiB HTTP body, 128 events per accepted batch, 32 concurrent requests, 8 MiB per trace connection, 512 MiB total by default, 10,000 files, seven-day retention. Total-cap pruning removes oldest metadata batches on writes. There is no background retention daemon. A 507/429/503 response does not pause inference and is retained for retry within client memory bounds.

## Validation

`node playground/tests/client-trace-collection.mjs` exercises an actual temporary HTTP server: failed-send retry identity, matching ACK, duplicate storage, payload-field rejection, bounded overflow and rejection of an incorrect ACK. Runtime dependencies are Node built-ins.
