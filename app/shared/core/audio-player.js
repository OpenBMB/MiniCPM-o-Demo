/**
 * lib/audio-player.js — AudioBufferSourceNode pre-scheduled audio player (zero DOM dependency)
 *
 * Reports playback metrics via the onMetrics callback instead of writing to DOM directly.
 * The consumer (UI layer / page) wires onMetrics to update the display.
 *
 * @import { resampleAudio } from './duplex-utils.js'
 */

import { resampleAudio } from './duplex-utils.js';
import { RenderedAudioUploader } from './rendered-audio-uploader.js';

export class AudioPlayer {
    /**
     * @param {object} [options]
     * @param {number} [options.outputSampleRate] - Expected output sample rate (e.g. 24000)
     * @param {function} [options.getPlaybackDelayMs] - Returns playback delay in ms (default: () => 200)
     * @param {boolean} [options.reportGaps] - Report playback gaps to metrics and onGap (default: true)
     */
    constructor(options = {}) {
        this._outputSR_expected = options.outputSampleRate || 24000;
        this._getDelayMs = options.getPlaybackDelayMs || (() => 200);
        this._reportGaps = options.reportGaps !== false;
        this._trace = options.trace || null;
        this._renderedAudioUploadUrl = options.renderedAudioUploadUrl || '';
        this._renderedAudioUploader = null;

        this._ctx = null;
        this._contextId = '';
        this._outputSR = 0;
        this._turnActive = false;
        this._turnIdx = 0;
        this._enqueueCount = 0;
        this._nextTime = 0;
        this._playing = false;
        this._sources = [];
        this._delayTimer = null;
        this._pendingChunks = [];  // {resampled: Float32Array, raw: Float32Array}[]

        // Monitoring metrics
        this._firstChunkTime = 0;
        this._playbackStartTime = 0;
        this._playbackStartCtxTime = 0;
        this._gapCount = 0;
        this._totalShiftMs = 0;
        this._lastAheadMs = 0;
        this._lastArrivalTime = 0;
        this._aheadInterval = null;

        /**
         * Metrics callback: (data) => void
         * data shape: { ahead, gapCount, totalShift, turn, pdelay? }
         * Called inside requestAnimationFrame for batched UI updates.
         */
        this.onMetrics = null;

        /**
         * Gap callback: (gapInfo) => void
         * gapInfo shape: { gap_idx, gap_ms, total_shift_ms, chunk_idx, turn }
         */
        this.onGap = null;

        /**
         * Raw audio callback for session recording.
         * Fires from _scheduleChunk with decoded PCM and the actual scheduled
         * playback time (performance.now()-based), NOT the arrival time.
         * (samples: Float32Array, sampleRate: number, playbackTimestamp: number) => void
         */
        this.onRawAudio = null;
    }

    async startRenderedRecording() {
        if (!this._ctx || this._renderRecorder) return;
        if (typeof MediaRecorder === 'undefined' || typeof MediaStream === 'undefined') {
            this._trace?.record('rendered_recording_unavailable', { audio_context_id: this._contextId, reason: 'media_recorder_unsupported' });
            return;
        }
        this._renderDestination = this._ctx.createMediaStreamDestination();
        // Keep the MediaStream clock running through graph silence. Without a
        // continuously connected zero source Chromium can omit silent spans.
        this._renderSilence = this._ctx.createConstantSource();
        this._renderSilence.offset.value = 0;
        this._renderSilence.connect(this._renderDestination);
        this._renderSilence.start();
        const mime = 'audio/webm;codecs=opus';
        this._renderChunks = [];
        this._renderedAudioUploader = this._renderedAudioUploadUrl
            ? new RenderedAudioUploader({
                url: this._renderedAudioUploadUrl,
                trace: this._trace,
                getApiSessionId: () => this._trace?.apiSessionId || '',
            })
            : null;
        let recorder;
        try {
            recorder = new MediaRecorder(this._renderDestination.stream,
                MediaRecorder.isTypeSupported?.(mime) ? { mimeType: mime } : {});
        } catch (error) {
            this._renderSilence?.stop();
            this._renderSilence?.disconnect();
            this._renderSilence = null;
            this._renderDestination?.disconnect();
            this._renderDestination = null;
            this._trace?.record('rendered_recording_unavailable', {
                audio_context_id: this._contextId, reason: 'media_recorder_init_failed',
            });
            console.warn('[AudioPlayer] rendered recording unavailable', error);
            return;
        }
        this._renderRecorder = recorder;
        this._renderDone = new Promise(resolve => {
            recorder.ondataavailable = event => {
                if (!event.data.size) return;
                this._trace?.record('rendered_recording_chunk', {
                    audio_context_id: this._contextId, bytes: event.data.size,
                });
                this._renderedAudioUploader?.enqueue(event.data);
                // Keep no complete recording in browser memory. The fallback
                // array is only used when streaming was not configured.
                if (!this._renderedAudioUploader) this._renderChunks.push(event.data);
            };
            recorder.onstop = () => {
                resolve(this._renderedAudioUploader ? null : new Blob(this._renderChunks, { type: recorder.mimeType }));
            };
        });
        recorder.start(1000);
        this._trace?.record('rendered_recording_started', { audio_context_id: this._contextId, ctx_s: this._ctx.currentTime });
    }

    attachRemoteAudio(stream) {
        const source = this._ctx.createMediaStreamSource(stream);
        source.connect(this._ctx.destination);
        if (this._renderDestination) source.connect(this._renderDestination);
        this._trace?.record('rtc_remote_audio_attached', { audio_context_id: this._contextId });
    }

    async stopRenderedRecording() {
        if (!this._renderRecorder) return null;
        if (this._renderRecorder.state !== 'inactive') this._renderRecorder.stop();
        const blob = await this._renderDone;
        const uploaded = this._renderedAudioUploader
            ? await this._renderedAudioUploader.finish({ timeoutMs: 5000 })
            : true;
        const stats = this._renderedAudioUploader?.stats();
        this._trace?.record('rendered_recording_stopped', {
            audio_context_id: this._contextId,
            bytes: stats?.uploaded_bytes || blob?.size || 0,
            uploaded_chunks: stats?.uploaded_chunks || 0,
            upload_complete: uploaded,
        });
        this._renderSilence?.stop();
        this._renderSilence?.disconnect();
        this._renderSilence = null;
        this._renderDestination?.disconnect();
        this._renderDestination = null;
        this._renderRecorder = null;
        this._renderedAudioUploader = null;
        return blob;
    }

    // Public read-only accessors
    get turnActive() { return this._turnActive; }
    get playing() { return this._playing; }
    get ctx() { return this._ctx; }
    get nextTime() { return this._nextTime; }
    get gapCount() { return this._gapCount; }
    get totalShiftMs() { return this._totalShiftMs; }
    get lastAheadMs() { return this._lastAheadMs; }
    get turnIdx() { return this._turnIdx; }

    /** @param {AudioContext} [unlocked] 页面在用户点按时预先解锁好的 AudioContext（手机浏览器只允许点按时启动声音）。 */
    init(unlocked = null) {
        if (!this._ctx || this._ctx.state === 'closed') {
            this._ctx = unlocked && unlocked.state !== 'closed' ? unlocked : new AudioContext();
            this._outputSR = this._ctx.sampleRate;
            this._contextId = crypto.randomUUID();
            const context = this._ctx;
            const contextId = this._contextId;
            const state = (event) => this._trace?.record(event, {
                audio_context_id: contextId, state: context.state,
                ctx_s: context.currentTime, sample_rate: context.sampleRate,
            });
            state('audio_context_created');
            context.addEventListener?.('statechange', () => state('audio_context_state'));
            console.log(`[AudioPlayer] init: outputSR=${this._outputSR}`);
        }
        this._stopAllSources();
        this._turnActive = false;
        this._turnIdx = 0;
        this._enqueueCount = 0;
        this._nextTime = 0;
        this._playing = false;
        this._pendingChunks = [];
        if (this._delayTimer) { clearTimeout(this._delayTimer); this._delayTimer = null; }
    }

    /**
     * Start a new SPEAK turn.
     *
     * A turn boundary does NOT discard audio. The model produces speech a little
     * faster than realtime, so ~1.5s is normally scheduled ahead of the speaker;
     * when it starts a second sentence right after the first, flushing here would
     * swallow the tail of the first one. When the previous turn is still draining
     * we append to that timeline instead — seamless, and no second jitter buffer.
     * Dropping audio is barge-in only: see interrupt().
     */
    beginTurn() {
        if (this._turnActive) return;
        this._turnActive = true;
        this._turnIdx++;
        // Metrics are per-turn. The playback timeline is not.
        this._firstChunkTime = 0;
        this._gapCount = 0;
        this._totalShiftMs = 0;
        this._lastArrivalTime = 0;

        const draining = this._playing && this._ctx && this._nextTime > this._ctx.currentTime;
        if (draining) {
            this._startAheadMonitor();  // endTurn stopped it
        } else {
            this._playing = false;
            this._pendingChunks = [];
            this._nextTime = 0;
            this._playbackStartTime = 0;
            this._lastAheadMs = 0;
            if (this._delayTimer) { clearTimeout(this._delayTimer); this._delayTimer = null; }
        }
        console.log(`[AudioPlayer] === turn #${this._turnIdx} begin ===${draining ? ' (continuing playback)' : ''}`);
    }

    /**
     * Enqueue a SPEAK audio chunk for playback.
     * @param {string} base64Data - Base64-encoded Float32 audio at outputSampleRate
     * @param {number} [arrivalTime] - performance.now() timestamp of arrival
     * @param {object} [traceFrame] - metadata-only trace association
     */
    playChunk(base64Data, arrivalTime, traceFrame = {}) {
        if (!base64Data || !this._ctx) return;
        const t0 = performance.now();

        const binary = atob(base64Data);
        const len = binary.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i += 1024) {
            const end = Math.min(i + 1024, len);
            for (let j = i; j < end; j++) bytes[j] = binary.charCodeAt(j);
        }
        const samples = new Float32Array(bytes.buffer);
        if (samples.length === 0) return;

        const trace = this._trace;
        if (trace) trace.record('audio_decode_done', {
            direction: 'down', local_frame_seq: traceFrame.localFrameSeq,
            related_frame_id: traceFrame.relatedFrameId, frame_type: traceFrame.frameType,
            bytes: len, audio_samples: samples.length, sample_rate: this._outputSR_expected,
            duration_ns: Math.round((performance.now() - t0) * 1e6),
        });

        const resampled = resampleAudio(samples, this._outputSR_expected, this._outputSR);
        const raw = this.onRawAudio ? samples : null;
        this._enqueueCount++;

        if (!this._firstChunkTime) {
            this._firstChunkTime = arrivalTime || t0;
        }
        this._lastArrivalTime = arrivalTime || t0;

        if (this._playing) {
            this._scheduleChunk(resampled, raw, traceFrame);
            this._lastAheadMs = (this._nextTime - this._ctx.currentTime) * 1000;
            this._emitMetrics();
        } else {
            this._pendingChunks.push({ resampled, raw, traceFrame });
            const delayMs = this._getDelayMs();
            if (!this._delayTimer) {
                if (delayMs <= 0) {
                    this._startPlayback();
                } else {
                    this._delayTimer = setTimeout(() => {
                        this._delayTimer = null;
                        if (this._pendingChunks.length > 0) {
                            this._startPlayback();
                        }
                    }, delayMs);
                }
            }
        }
    }

    /**
     * Start buffered playback immediately, bypassing the initial jitter delay.
     *
     * Local TTS clips are synthesized on this machine and do not need the
     * network jitter buffer, so the first phrase can start as soon as it is
     * decoded. No-op while already playing or when no chunk is pending.
     * @returns {boolean} true when playback was started
     */
    startPending() {
        if (this._playing || !this._ctx || this._pendingChunks.length === 0) return false;
        if (this._delayTimer) { clearTimeout(this._delayTimer); this._delayTimer = null; }
        this._startPlayback();
        return true;
    }

    /** Current SPEAK turn ended */
    endTurn() {
        if (!this._turnActive) return;
        if (!this._playing && this._pendingChunks.length > 0) {
            if (this._delayTimer) { clearTimeout(this._delayTimer); this._delayTimer = null; }
            this._startPlayback();
        }
        this._turnActive = false;
        this._stopAheadMonitor();
        const ahead = this._playing
            ? ((this._nextTime - this._ctx.currentTime) * 1000).toFixed(0)
            : '0';
        console.log(`[AudioPlayer] === turn #${this._turnIdx} end (remaining=${ahead}ms) ===`);
    }

    _startPlayback() {
        if (this._playing) return;
        this._playing = true;
        this._playbackStartTime = performance.now();
        this._playbackStartCtxTime = this._ctx.currentTime;
        if (this._ctx.state === 'suspended') this._ctx.resume();

        this._nextTime = this._ctx.currentTime;
        for (const chunk of this._pendingChunks) {
            this._scheduleChunk(chunk.resampled, chunk.raw, chunk.traceFrame);
        }
        this._pendingChunks = [];

        const pdelay = this._firstChunkTime ? (this._playbackStartTime - this._firstChunkTime) : 0;
        this._lastAheadMs = (this._nextTime - this._ctx.currentTime) * 1000;
        this._emitMetrics({ pdelay });
        this._startAheadMonitor();

        console.log(`[AudioPlayer] playback started (buffered=${this._lastAheadMs.toFixed(0)}ms, pdelay=${pdelay.toFixed(0)}ms)`);
    }

    _scheduleChunk(samples, rawSamples, traceFrame = {}) {
        const buffer = this._ctx.createBuffer(1, samples.length, this._outputSR);
        buffer.getChannelData(0).set(samples);
        const source = this._ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this._ctx.destination);
        if (this._renderDestination) source.connect(this._renderDestination);

        const now = this._ctx.currentTime;
        if (this._nextTime < now) {
            const gapMs = (now - this._nextTime) * 1000;
            if (gapMs > 10) {
                if (this._reportGaps) {
                    this._gapCount++;
                    this._totalShiftMs += gapMs;
                    this._emitMetrics();
                    if (this.onGap) {
                        const info = {
                            gap_idx: this._gapCount,
                            gap_ms: gapMs,
                            total_shift_ms: this._totalShiftMs,
                            chunk_idx: this._enqueueCount,
                            turn: this._turnIdx,
                            unit_index: traceFrame.unitIndex,
                            input_id: traceFrame.inputId,
                            local_frame_seq: traceFrame.localFrameSeq,
                        };
                        setTimeout(() => this.onGap(info), 0);
                    }
                }
            }
            this._nextTime = now;
        }

        if (this.onRawAudio && rawSamples) {
            const playbackMs = this._playbackStartTime +
                (this._nextTime - this._playbackStartCtxTime) * 1000;
            this.onRawAudio(rawSamples, this._outputSR_expected, playbackMs);
        }

        // Optional rendered-output recording taps the actual WebAudio graph.
        source.start(this._nextTime);
        if (this._trace) this._trace.record('playback_scheduled', {
            direction: 'down', audio_context_id: this._contextId, audio_samples: samples.length, sample_rate: this._outputSR,
            // Sample now next to NetworkTrace.record's monotonic timestamp, not the future start.
            ctx_s: this._ctx.currentTime,
            start_ctx_s: this._nextTime,
            end_ctx_s: this._nextTime + buffer.duration,
            local_frame_seq: traceFrame.localFrameSeq,
            related_frame_id: traceFrame.relatedFrameId,
            frame_type: traceFrame.frameType,
        });
        this._nextTime += buffer.duration;

        this._sources.push(source);
        source.onended = () => {
            const idx = this._sources.indexOf(source);
            if (idx >= 0) this._sources.splice(idx, 1);
        };
    }

    /** Emit metrics via callback inside rAF */
    _emitMetrics(extra) {
        if (!this.onMetrics) return;
        const data = {
            ahead: this._lastAheadMs,
            gapCount: this._gapCount,
            totalShift: this._totalShiftMs,
            turn: this._turnIdx,
            ...extra,
        };
        requestAnimationFrame(() => {
            if (this.onMetrics) this.onMetrics(data);
        });
    }

    _startAheadMonitor() {
        this._stopAheadMonitor();
        this._aheadInterval = setInterval(() => {
            if (!this._playing || !this._ctx) {
                this._stopAheadMonitor();
                return;
            }
            const ahead = (this._nextTime - this._ctx.currentTime) * 1000;
            this._lastAheadMs = Math.max(0, ahead);
            this._emitMetrics();
        }, 200);
    }

    _stopAheadMonitor() {
        if (this._aheadInterval) { clearInterval(this._aheadInterval); this._aheadInterval = null; }
    }

    _stopAllSources(reason = 'reset') {
        if (this._ctx) this._trace?.record('playback_timeline_clear', {
            audio_context_id: this._contextId, state: this._ctx.state,
            ctx_s: this._ctx.currentTime, reason,
        });
        if (this._delayTimer) { clearTimeout(this._delayTimer); this._delayTimer = null; }
        this._stopAheadMonitor();
        for (const src of this._sources) {
            try { src.stop(); } catch (_) {}
            try { src.disconnect(); } catch (_) {}
        }
        this._sources = [];
        this._playing = false;
        this._pendingChunks = [];
    }

    /**
     * Barge-in: drop everything still queued and go silent immediately.
     *
     * This is the only path that throws audio away, so wire it to an explicit
     * interruption signal (the model's interrupt token, or a manual Force
     * Listen) — never to a turn boundary.
     */
    interrupt() {
        this._stopAllSources('interrupt');
        this._nextTime = 0;
        this._turnActive = false;
    }

    /** Stop all playback immediately (public API) */
    stopAll() {
        this.interrupt();
    }

    /** Full session stop */
    stop() {
        console.log(`[AudioPlayer] session stop (${this._enqueueCount} chunks total)`);
        this._stopAllSources('session_stop');
        this._turnActive = false;
    }
}
