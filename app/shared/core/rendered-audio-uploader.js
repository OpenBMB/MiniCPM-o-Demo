/**
 * Uploads rendered WebAudio MediaRecorder chunks without retaining a complete
 * recording in the browser. The upload is deliberately independent from the
 * protocol trace: a slow audio upload must never block playback or trace sends.
 */

const ID = /^[A-Za-z0-9._:-]{1,160}$/;

function safeId(value) {
    return typeof value === 'string' && ID.test(value) ? value : '';
}

export class RenderedAudioUploader {
    constructor({ url, trace, getApiSessionId = () => '' } = {}) {
        this.url = url || '';
        this.trace = trace || null;
        this.getApiSessionId = getApiSessionId;
        this.queue = [];
        this.sequence = 0;
        this.uploaded = 0;
        this.uploadedBytes = 0;
        this.failed = 0;
        this.inFlight = null;
        this.stopped = false;
        this.disabled = false;
    }

    enqueue(blob) {
        if (!this.url || !blob?.size || this.stopped || this.disabled) return;
        this.queue.push({ seq: ++this.sequence, blob });
        void this._pump();
    }

    stats() {
        return {
            queued_chunks: this.queue.length,
            uploaded_chunks: this.uploaded,
            uploaded_bytes: this.uploadedBytes,
            failed_chunks: this.failed,
            attempted_chunks: this.sequence,
        };
    }

    async _pump() {
        if (this.inFlight || !this.queue.length || this.stopped) return this.inFlight;
        this.inFlight = (async () => {
            while (this.queue.length && !this.stopped) {
                const item = this.queue[0];
                const traceId = safeId(this.trace?.traceId);
                const connectionId = safeId(this.trace?.connectionId);
                if (!traceId || !connectionId) {
                    this.failed++;
                    this.queue.shift();
                    continue;
                }
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 5000);
                try {
                    const response = await fetch(this.url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': item.blob.type || 'audio/webm',
                            'X-O5-Trace-Id': traceId,
                            'X-O5-Connection-Id': connectionId,
                            'X-O5-Api-Session-Id': safeId(this.getApiSessionId()),
                            'X-O5-Chunk-Seq': String(item.seq),
                        },
                        body: item.blob,
                        credentials: 'same-origin',
                        cache: 'no-store',
                        signal: controller.signal,
                    });
                    if (response.status === 404) {
                        // Diagnostics storage is disabled on this deployment.
                        this.disabled = true;
                        this.queue = [];
                        this.stopped = true;
                        break;
                    }
                    if (!response.ok) throw new Error(`rendered audio upload ${response.status}`);
                    this.queue.shift();
                    this.uploaded++;
                    this.uploadedBytes += item.blob.size;
                } catch {
                    this.failed++;
                    // Retain the failed head item for a later finish() retry. A
                    // later chunk must not overtake it, preserving file order.
                    break;
                } finally {
                    clearTimeout(timeout);
                }
            }
        })().finally(() => { this.inFlight = null; });
        return this.inFlight;
    }

    async finish({ timeoutMs = 5000 } = {}) {
        const deadline = performance.now() + timeoutMs;
        while (this.queue.length) {
            const remaining = deadline - performance.now();
            if (remaining <= 0) return false;
            await this._pump();
            if (!this.queue.length) break;
            await new Promise(resolve => setTimeout(resolve, Math.min(150, deadline - performance.now())));
        }
        return this.queue.length === 0;
    }

    stop() {
        this.stopped = true;
        return this.inFlight || Promise.resolve(true);
    }
}
