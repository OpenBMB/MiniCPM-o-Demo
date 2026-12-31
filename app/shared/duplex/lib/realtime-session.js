/**
 * lib/realtime-session.js — OpenAI Realtime-style session manager
 *
 * Realtime session client using the retained gateway protocol:
 *   session.init / input.append / response.output.delta(kind=...)
 *
 * Keeps the established callback interface so UI code remains thin.
 */

import { AudioPlayer } from '../../core/audio-player.js';
import { NetworkTrace, tracePageSessionId } from '../../core/network-trace.js';
import { waitForSocketClose } from '../../core/session-finalization.js';

function utf8ByteLength(value) {
    let bytes = 0;
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) { bytes += 4; i++; }
        else bytes += 3;
    }
    return bytes;
}

export class RealtimeSession {
    constructor(prefix, config = {}) {
        this.prefix = prefix;
        this.binaryMedia = null;
        this.config = {
            getPlaybackDelayMs: config.getPlaybackDelayMs || (() => 200),
            getStopOnSlidingWindow: config.getStopOnSlidingWindow || (() => false),
            outputSampleRate: config.outputSampleRate || 24000,
            reportGaps: config.reportGaps !== false,
            enableReconnect: !!config.enableReconnect,
            trace: config.trace || new NetworkTrace({ pageSessionId: tracePageSessionId() }),
            createTransport: config.createTransport,
            getWsProtocols: config.getWsProtocols || (() => []),
            getWsUrl: config.getWsUrl || (() => {
                const proto = location.protocol === 'https:' ? 'wss' : 'ws';
                return `${proto}://${location.host}/v1/realtime`;
            }),
        };

        this.ws = null;
        this.audioPlayer = config.audioPlayer || new AudioPlayer({
            outputSampleRate: this.config.outputSampleRate,
            getPlaybackDelayMs: this.config.getPlaybackDelayMs,
            trace: this.config.trace,
            reportGaps: this.config.reportGaps,
        });
        this.onPlaybackResult = config.onPlaybackResult;
        this.sessionId = '';
        this.recordingSessionId = '';
        this.chunksSent = 0;
        this.paused = false;
        this.pauseState = 'active';
        this.forceListenActive = false;
        this.currentSpeakText = '';
        this._speakHandle = null;
        this._started = false;
        this._closePromise = null;
        this._cleaned = false;
        this._drainOnClose = false;

        this._sessionStartTime = 0;
        this._lastListenTime = 0;
        this._wasListening = true;
        this._lastTTFS = 0;
        this._lastResultTime = 0;
        this._firstServerTs = 0;
        this._firstClientTs = 0;
        this._resultCount = 0;
        this._lastDriftMs = null;
        this._windowEventCount = 0;
        this._nextInputSeq = 0;
        this._postFinalizeMetrics = false;
        this._lastFrameMetrics = {};

        // Protocol event log for the data flow panel
        this._eventLog = [];
        this._maxEventLog = 200;

        if (!config.audioPlayer) this.audioPlayer.onMetrics = (data) => {
            this.onMetrics({
                type: 'audio',
                ahead: data.ahead,
                gapCount: data.gapCount,
                totalShift: data.totalShift,
                turn: data.turn,
                pdelay: data.pdelay,
            });
        };
    }

    get running() { return this._started; }
    get eventLog() { return this._eventLog; }
    get networkTrace() { return this.config.trace; }

    // ==== Hooks ====
    onSystemLog(text) {}
    onQueueUpdate(data) {}
    onQueueDone() {}
    onSpeakStart(text, unitIndex) { return null; }
    onSpeakUpdate(handle, text, unitIndex) {}
    onSpeakDelta(text) {}
    onSpeakEnd() {}
    onListenResult(result) {}
    onExtraResult(result, recvTime) {}
    async onPrepared() {}
    onCleanup() {}
    onMetrics(data) {}
    onRunningChange(running) {}
    onForceListenChange(active) {}
    onPauseStateChange(state) {}
    /** New: protocol event logged (for data flow panel). */
    onProtocolEvent(entry) {}

    // ==== Protocol event logging ====
    _logProtoEvent(dir, type, summary, full) {
        const entry = {
            ts: Date.now(),
            dir, // 'client' | 'server'
            type,
            summary: summary || '',
            full: full || null,
        };
        this._eventLog.push(entry);
        if (this._eventLog.length > this._maxEventLog) this._eventLog.shift();
        this.onProtocolEvent(entry);
    }

    // ==== Core API ====

    async start(systemPrompt, preparePayload, startMediaFn) {
        this._reset();
        this.sessionId = '';
        this.recordingSessionId = '';
        this.onMetrics({ type: 'state', sessionState: 'Connecting...' });

        const wsUrl = new URL(this.config.getWsUrl(), location.href);

        try {
            await new Promise((resolve, reject) => {
                this.ws = this.config.createTransport
                    ? this.config.createTransport(wsUrl.href)
                    : new WebSocket(wsUrl, this.config.getWsProtocols());
                this.ws.addEventListener?.('close', () => this.config.trace.record(this.config.createTransport ? 'rtc_closed' : 'ws_closed'), { once: true });
                this.ws.onopen = () => resolve();
                this.ws.onerror = (error) => reject(
                    this.config.createTransport && error instanceof Error
                        ? error
                        : new Error('WebSocket connection failed'),
                );
                this.ws.onclose = () => {
                    if (!this._started) reject(new Error('WebSocket closed before ready'));
                };
            });

            // Public protocol: send session.init immediately after the socket opens.
            await new Promise((resolve, reject) => {
                this._queueReject = reject;
                this.ws.onclose = () => reject(new Error('WebSocket closed before session creation'));

                const sendSessionInit = () => {
                    if (!this.ws) return;
                    if (this.ws.readyState !== undefined && this.ws.readyState !== WebSocket.OPEN) return;

                    const sessionInit = {
                        type: 'session.init',
                        payload: {
                            system_prompt: systemPrompt,
                            ...preparePayload,
                        },
                    };
                    const wire = JSON.stringify(sessionInit);
                    this._recordSend(wire, sessionInit);
                    this._logProtoEvent('client', 'session.init',
                        `system_prompt="${systemPrompt.slice(0, 40)}…"`, sessionInit);
                };

                this.ws.onmessage = (e) => {
                    const receivedMonoNs = Math.round(performance.now() * 1e6);
                    const { msg } = this._receive(e.data, receivedMonoNs);

                    if (msg.type === 'session.queued') {
                        this._logProtoEvent('server', 'session.queued',
                            `pos=${msg.position}`, msg);
                        this.onQueueUpdate({
                            position: msg.position,
                            estimated_wait_s: msg.estimated_wait_s,
                            ticket_id: msg.ticket_id,
                            queue_length: msg.queue_length,
                        });
                    } else if (msg.type === 'session.queue_update') {
                        this._logProtoEvent('server', 'session.queue_update',
                            `pos=${msg.position}`, msg);
                        this.onQueueUpdate({
                            position: msg.position,
                            estimated_wait_s: msg.estimated_wait_s,
                            queue_length: msg.queue_length,
                        });
                    } else if (msg.type === 'session.queue_done') {
                        this._queueReject = null;
                        this._logProtoEvent('server', 'session.queue_done', '', msg);
                        this.onQueueDone();
                        this.onQueueUpdate(null);

                    // Backward compat: old protocol queue messages
                    } else if (msg.type === 'queued') {
                        this._logProtoEvent('server', 'queued (compat)', `pos=${msg.position}`, msg);
                        this.onQueueUpdate({
                            position: msg.position,
                            estimated_wait_s: msg.estimated_wait_s,
                            ticket_id: msg.ticket_id,
                            queue_length: msg.queue_length,
                        });
                    } else if (msg.type === 'queue_done') {
                        this._queueReject = null;
                        this._logProtoEvent('server', 'queue_done (compat)', '', msg);
                        this.onQueueDone();
                        this.onQueueUpdate(null);

                    } else if (msg.type === 'session.created') {
                        this._queueReject = null;
                        this.sessionId = msg.session_id || '';
                        this._postFinalizeMetrics = !!msg.session_config?.unit_finalized_metrics;
                        if (msg.session_config) {
                            this._logProtoEvent('server', 'session.config', 'Effective session options', msg.session_config);
                        }
                        this.recordingSessionId = this.sessionId;
                        this._logProtoEvent('server', 'session.created',
                            `session_id=${this.sessionId}`, msg);
                        this.onQueueUpdate(null);
                        this.onMetrics({ type: 'state', sessionId: this.sessionId });
                        this.onSystemLog(`Session created: ${this.sessionId} (${msg.prompt_length || '?'} tokens)`);
                        resolve();
                    } else if (msg.type === 'session.closed') {
                        this._queueReject = null;
                        this._logProtoEvent('server', 'session.closed',
                            `reason=${msg.reason}`, msg);
                        const diagnostic = msg.diagnostic?.message;
                        reject(new Error(`Session closed before ready: ${msg.reason || 'unknown'}${diagnostic ? `: ${diagnostic}` : ''}`));
                    } else if (msg.type === 'error') {
                        this._queueReject = null;
                        this._logProtoEvent('server', 'error',
                            `${msg.error?.code}: ${msg.error?.message}`, msg);
                        const errMsg = msg.error?.message || msg.error || 'Unknown error';
                        reject(new Error(errMsg));
                    }
                };
                sendSessionInit();
            });

            await this.onPrepared();
            this.audioPlayer.init();
            if (startMediaFn) await startMediaFn();

            this._started = true;
            this.onRunningChange(true);
            this.ws.onmessage = (e) => {
                const receivedMonoNs = Math.round(performance.now() * 1e6);
                const { msg, traceFrameSeq } = this._receive(e.data, receivedMonoNs);
                this._handleMessage(msg, traceFrameSeq);
            };
            const startedSocket = this.ws;
            this.ws.onclose = () => {
                if (this.ws !== startedSocket || !this._started) return;
                this.onSystemLog('Connection ended; the session could not be restored.');
                this.cleanup();
                this.onMetrics({ type: 'state', connectionState: 'failed' });
            };
        } catch (err) {
            if (this.ws) {
                try {
                    if (this.ws.readyState === WebSocket.OPEN) {
                        this.ws.send(JSON.stringify({type: 'session.close'}));
                    }
                    this.ws.onclose = null;
                    this.ws.close();
                } catch (_) {}
                this.ws = null;
            }
            this._started = false;
            throw err;
        }
    }

    _recordSend(wire, msg, metadata = {}) {
        const trace = this.config.trace;
        const seq = trace.nextFrame('up');
        const audioSamples = Number.isFinite(metadata.audioSamples) ? metadata.audioSamples : 0;
        trace.record(this.config.createTransport ? 'rtc_control_send_start' : 'ws_send_start', {
            direction: 'up', local_frame_seq: seq, related_frame_id: msg?.input?.input_id, input_id: msg?.input?.input_id || msg?.input_id, frame_kind: msg?.kind,
            frame_type: msg?.type, bytes: typeof wire === 'string' ? utf8ByteLength(wire) : wire.byteLength,
            audio_samples: audioSamples || undefined,
            sample_rate: audioSamples ? (metadata.sampleRate || 16000) : undefined,
        });
        this.ws.send(wire);
        trace.record(this.config.createTransport ? 'rtc_control_send_call_return' : 'ws_send_call_return', { direction: 'up', local_frame_seq: seq, related_frame_id: msg?.input?.input_id, input_id: msg?.input?.input_id || msg?.input_id, frame_kind: msg?.kind, frame_type: msg?.type });
    }

    _receive(data, receivedMonoNs) {
        const traceFrameSeq = this.config.trace.nextFrame('down');
        let msg;
        try { msg = JSON.parse(data); }
        catch (error) {
            this._recordReceive(data, { type: 'unparsed' }, receivedMonoNs, traceFrameSeq);
            throw error;
        }
        this._recordReceive(data, msg, receivedMonoNs, traceFrameSeq);
        return { msg, traceFrameSeq };
    }

    _recordReceive(data, parsed, receivedMonoNs, frameSeq) {
        const trace = this.config.trace;
        const seq = frameSeq ?? trace.nextFrame('down');
        let bytes = 0;
        let msg = parsed;
        if (typeof data === 'string') {
            bytes = utf8ByteLength(data);
            if (!msg) { try { msg = JSON.parse(data); } catch {} }
        } else if (data instanceof ArrayBuffer) bytes = data.byteLength;
        else if (ArrayBuffer.isView(data)) bytes = data.byteLength;
        trace.record(this.config.createTransport ? 'rtc_control_received' : 'ws_message_received', {
            direction: 'down', local_frame_seq: seq, related_frame_id: msg?.input_id || msg?.event_id, input_id: msg?.input_id || msg?.input?.input_id, frame_kind: msg?.kind,
            frame_type: msg?.type, bytes,
        }, receivedMonoNs);
        if (msg?.type === 'session.created' && msg.session_id) trace.setApiSessionId(msg.session_id);
        return seq;
    }

    /**
     * Send audio chunk using the API V2 protocol.
     * Accepts the OLD format { type: 'audio_chunk', audio_base64, ... }
     * and translates to the new { type: 'input.append', input: { audio, ... } }
     */
    sendChunk(msg) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        if (this.paused) return;

        const newMsg = {
            type: 'input.append',
            input: {
                audio: msg.audio_base64,
                input_id: `input_${++this._nextInputSeq}`,
            },
        };

        if (Array.isArray(msg.frame_base64_list) && msg.frame_base64_list.length) {
            newMsg.input.video_frames = [msg.frame_base64_list[0]];
        }

        const wire = JSON.stringify(newMsg);
        this._recordSend(wire, newMsg, { audioSamples: msg.audio_samples, sampleRate: 16000 });
        this.chunksSent++;

        const hasVideo = newMsg.input.video_frames ? ` +${newMsg.input.video_frames.length}fr` : '';
        this._logProtoEvent('client', 'input.append',
            `#${this.chunksSent}${hasVideo}`, newMsg);

        this.onMetrics({ type: 'result', chunksSent: this.chunksSent });
    }

    toggleForceListen() {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.forceListenActive = !this.forceListenActive;
        this.ws.setForceListen?.(this.forceListenActive);
        this.onForceListenChange(this.forceListenActive);
        if (this.forceListenActive) {
            this.onSystemLog('Force Listen ON');
            this.audioPlayer.stopAll();
            if (this.audioPlayer.turnActive) this.audioPlayer.endTurn();
        } else {
            if (this.audioPlayer.turnActive) this.audioPlayer.endTurn();
            this.onSystemLog('Force Listen OFF');
        }
    }

    pauseToggle() {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        if (this.pauseState === 'active') {
            this.paused = true;
            this.pauseState = 'paused';
            this.onPauseStateChange('paused');
            this.onMetrics({ type: 'state', sessionState: 'Paused' });
            this.onSystemLog('Session paused');
        } else if (this.pauseState === 'paused') {
            this.paused = false;
            this.pauseState = 'active';
            this.onPauseStateChange('active');
            this.onMetrics({ type: 'state', sessionState: 'Active' });
            this.onSystemLog('Session resumed');
        }
    }

    stop({ drain = false } = {}) {
        this._drainOnClose = this._drainOnClose || drain;
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            const msg = { type: 'session.close' };
            this._recordSend(JSON.stringify(msg), msg);
            this._logProtoEvent('client', 'session.close', 'user_stop');
        }
        return this.cleanup({ preservePlayback: this._drainOnClose });
    }

    cancelQueue() {
        const reject = this._queueReject;
        this._queueReject = null;
        const closed = this.cleanup();
        if (reject) reject(new Error('Queue cancelled by user'));
        return closed;
    }

    cleanup({ preservePlayback = false } = {}) {
        if (this._cleaned) return this._closePromise || Promise.resolve({ complete: true });
        this._cleaned = true;
        this._drainOnClose = this._drainOnClose || preservePlayback;
        this.config.trace?.stop?.();
        this.onCleanup();
        if (!this._drainOnClose) this.audioPlayer.stop();
        if (this.ws) {
            const socket = this.ws;
            // Keep recording final business frames until the close event. Only
            // a draining file replay may still add them to the playback tail.
            socket.onclose = null;
            socket.onmessage = ({ data }) => {
                const receivedMonoNs = Math.round(performance.now() * 1e6);
                const { msg, traceFrameSeq } = this._receive(data, receivedMonoNs);
                if (this._drainOnClose && msg.type !== 'session.closed') this._handleMessage(msg, traceFrameSeq);
            };
            this._closePromise = waitForSocketClose(socket, this.config.trace).finally(() => {
                socket.onmessage = socket.onclose = socket.onerror = socket.onopen = null;
            });
            // Close immediately instead of waiting for the 1.5 s force timer:
            // a stop/restart or language switch opens a new socket right away,
            // and the gateway only frees its single worker after this one closes.
            try {
                if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
            } catch {}
            this.ws = null;
        }
        this._started = false;
        this.paused = false;
        this.pauseState = 'active';
        this.forceListenActive = false;
        this.onRunningChange(false);
        this.onForceListenChange(false);
        this.onPauseStateChange('active');
        this.onMetrics({ type: 'state', sessionState: 'Stopped' });
        return this._closePromise || Promise.resolve({ complete: true });
    }

    // ==== Internal ====

    _reset() {
        this._closePromise = null;
        this._cleaned = false;
        this._drainOnClose = false;
        this._sessionStartTime = performance.now();
        this._lastListenTime = 0;
        this._wasListening = true;
        this._lastTTFS = 0;
        this._lastResultTime = 0;
        this._firstServerTs = 0;
        this._firstClientTs = 0;
        this._resultCount = 0;
        this._lastDriftMs = null;
        this._windowEventCount = 0;
        this._nextInputSeq = 0;
        this._postFinalizeMetrics = false;
        this._lastFrameMetrics = {};
        this.chunksSent = 0;
        this.currentSpeakText = '';
        this._speakHandle = null;
        this.paused = false;
        this.pauseState = 'active';
        this.forceListenActive = false;
        this._queueReject = null;
        this._eventLog = [];
    }

    _handleMessage(msg, traceFrameSeq) {
        const type = msg.type || '';

        switch (type) {
            case 'response.unit.started':
                this._logProtoEvent('server', 'response.unit.started',
                    `unit=${msg.unit_index}`, msg);
                break;

            case 'overlay.input_sent':
                this.chunksSent++;
                this._logProtoEvent('client', 'input.append', `#${this.chunksSent} RTP`, {
                    type: 'input.append', input: { input_id: msg.input_id }, transport: 'webrtc',
                });
                this.onMetrics({ type: 'result', chunksSent: this.chunksSent });
                break;
            case 'response.metrics':
                this._logProtoEvent('server', 'response.metrics',
                    `kv=${msg.kv_cache_length} finalized=${!!msg.unit_finalized}`, msg);
                this._handleMetrics(msg);
                break;

            case 'response.listen':
                this._logProtoEvent('server', 'response.listen',
                    'listen', msg);
                this._handleListen(msg);
                break;

            case 'response.output_audio.delta':
                this._logProtoEvent('server', 'response.output_audio.delta',
                    `"${(msg.text||'').slice(0,30)}" eot=${msg.end_of_turn}`, msg);
                this._handleSpeak(msg, traceFrameSeq);
                break;

            case 'response.output.delta':
                this._handleOutputDelta(msg, traceFrameSeq);
                break;

            case 'session.closed':
                this._logProtoEvent('server', 'session.closed',
                    `reason=${msg.reason}`, msg);
                this.onSystemLog(`Session closed: ${msg.reason}`);
                this.cleanup({ preservePlayback: true });
                break;

            case 'error':
                this._logProtoEvent('server', 'error',
                    `${msg.error?.code}: ${msg.error?.message}`, msg);
                this.onSystemLog(`Error: ${msg.error?.message || msg.error}`);
                break;

            // Backward compat: old protocol events
            case 'result':
                this._handleResultCompat(msg);
                break;
            case 'stopped':
                this.onSystemLog('Session stopped');
                this.cleanup();
                break;
            case 'timeout':
                this.onSystemLog(`Timeout: ${msg.reason}`);
                this.cleanup();
                break;
            case 'queued':
            case 'queue_update':
            case 'session.queued':
            case 'session.queue_update':
                this.onQueueUpdate({
                    position: msg.position,
                    estimated_wait_s: msg.estimated_wait_s,
                    queue_length: msg.queue_length,
                });
                break;
            case 'queue_done':
            case 'session.queue_done':
                this.onQueueUpdate(null);
                break;
        }
    }

    /** Network drift: latency change vs the first result (ported from duplex-session.js). */
    _updateDrift(msg) {
        this._lastDriftMs = null;
        const serverSendSec = msg && msg.server_send_ts;
        if (!serverSendSec) return;
        const clientRecvSec = Date.now() / 1000;
        if (!this._firstServerTs) {
            this._firstServerTs = serverSendSec;
            this._firstClientTs = clientRecvSec;
        }
        this._lastDriftMs = (clientRecvSec - serverSendSec
            - (this._firstClientTs - this._firstServerTs)) * 1000;
    }

    _applyFrameMetrics(msg) {
        this._updateDrift(msg);
        if (msg && typeof msg.metrics === 'object' && msg.metrics !== null) {
            this._lastFrameMetrics = msg.metrics;
            return;
        }
        if (msg && (msg.kv_cache_length !== undefined || msg.wall_clock_ms !== undefined || msg.generate_ms !== undefined)) {
            this._lastFrameMetrics = {
                ...this._lastFrameMetrics,
                kv_cache_length: msg.kv_cache_length,
                wall_clock_ms: msg.wall_clock_ms,
                generate_ms: msg.generate_ms,
            };
        }
    }

    _handleOutputDelta(msg, traceFrameSeq) {
        const kind = msg.kind || '';
        this._applyFrameMetrics(msg);
        this._logProtoEvent('server', `response.output.delta/${kind}`,
            kind === 'text' ? `"${(msg.text || '').slice(0, 30)}"`
                : kind === 'audio' ? `audio=${msg.audio ? msg.audio.length : 0}`
                : kind || 'unknown',
            msg);

        if (kind === 'listen') {
            this._handleListen(msg);
        } else if (kind === 'text') {
            this._handleSpeak({
                ...msg,
                audio: undefined,
            }, traceFrameSeq);
        } else if (kind === 'audio') {
            this._handleSpeak({
                ...msg,
                text: '',
            }, traceFrameSeq);
        }
    }

    /** Handle new protocol response.listen */
    _handleListen(msg) {
        this._applyFrameMetrics(msg);
        const recvTime = performance.now();
        this._resultCount++;
        this._lastListenTime = recvTime;
        this._wasListening = true;

        if (this.onPlaybackResult) this.onPlaybackResult({ endTurn: true });
        else if (this.audioPlayer.turnActive) this.audioPlayer.endTurn();

        const result = {
            is_listen: true,
            kv_cache_length: this._lastFrameMetrics.kv_cache_length,
        };

        this._emitMetrics(result, recvTime);

        if (this._speakHandle) {
            this.onSpeakEnd();
            this._speakHandle = null;
            this.currentSpeakText = '';
            this.onSystemLog('— end of turn —');
        }
        this.onListenResult(result);
        this.onExtraResult(result, recvTime);
        this._lastResultTime = recvTime;
    }

    /** Handle new protocol response.output_audio.delta */
    _handleSpeak(msg, traceFrameSeq) {
        this._applyFrameMetrics(msg);
        const recvTime = performance.now();
        this._resultCount++;

        if (this._wasListening) {
            this._wasListening = false;
            this._lastTTFS = this._lastListenTime > 0
                ? recvTime - this._lastListenTime : 0;
        }

        const unitIndex = Number.isInteger(msg.unit_index) ? msg.unit_index : undefined;
        const inputId = msg.input_id || msg.event_id;
        const metadata = {
            localFrameSeq: traceFrameSeq,
            relatedFrameId: inputId,
            frameType: msg.type,
            inputId,
            unitIndex,
        };
        if (this.onPlaybackResult) {
            this.onPlaybackResult({ text: msg.text, audio: msg.audio, metadata, recvTime });
        } else if (msg.audio) {
            if (!this.audioPlayer.turnActive) this.audioPlayer.beginTurn();
            this.audioPlayer.playChunk(msg.audio, recvTime, metadata);
        }

        const result = {
            is_listen: false,
            text: msg.text || '',
            audio_data: msg.audio,
            end_of_turn: msg.end_of_turn || false,
            kv_cache_length: this._lastFrameMetrics.kv_cache_length,
        };

        this._emitMetrics(result, recvTime);

        if (!this.onPlaybackResult && result.text) {
            this.onSpeakDelta(result.text);
            this.currentSpeakText += result.text;
            if (!this._speakHandle) {
                this._speakHandle = this.onSpeakStart(this.currentSpeakText, unitIndex);
            } else {
                this.onSpeakUpdate(this._speakHandle, this.currentSpeakText, unitIndex);
            }
        }

        this.onExtraResult(result, recvTime);
        this._lastResultTime = recvTime;
    }

    /** Handle old protocol 'result' for backward compat (when gateway doesn't translate) */
    _handleResultCompat(result) {
        if (result.is_listen) {
            this._handleListen({
                kv_cache_length: result.kv_cache_length,
            });
        } else {
            this._handleSpeak({
                text: result.text,
                audio: result.audio_data,
                end_of_turn: result.end_of_turn,
                kv_cache_length: result.kv_cache_length,
            });
        }
    }

    _emitMetrics(result, recvTime) {
        const metrics = this._lastFrameMetrics || {};
        requestAnimationFrame(() => {
            this.onMetrics({
                type: 'result',
                latencyMs: metrics.wall_clock_ms || metrics.generate_ms,
                costAllMs: metrics.generate_ms,
                driftMs: this._lastDriftMs,
                kvCacheLength: result.kv_cache_length,
                ttfsMs: (!result.is_listen && this._lastTTFS) ? this._lastTTFS : null,
                modelState: result.is_listen ? 'listening' : (result.end_of_turn ? 'end_of_turn' : 'speaking'),
                chunksSent: this.chunksSent,
                visionSlices: metrics.vision_slices,
                visionTokens: metrics.vision_tokens,
                effectiveMaxSliceNums: metrics.effective_max_slice_nums,
                speakProbability: metrics.p_speak,
                lsDecision: metrics.ls_decision,
            });
            if (!result.is_listen && this._lastTTFS) this._lastTTFS = 0;
        });
    }

    _handleMetrics(metrics) {
        this._lastFrameMetrics = {...this._lastFrameMetrics, ...(metrics || {})};
        for (const event of metrics.window_events || []) {
            if (!Number.isFinite(event.count) || event.count <= this._windowEventCount) continue;
            this._windowEventCount = event.count;
            this.onMetrics({type: 'window', windowEventCount: event.count,
                windowEvent: {...event, inputId: metrics.input_id}});
            this.onSystemLog(`✂ Window #${event.count} [${metrics.input_id}]: KV ${event.before} → ${event.after} (${event.duration_ms} ms)`);
            if (this.config.getStopOnSlidingWindow()) setTimeout(() => this.stop(), 0);
        }
        const kvCacheLength = this._lastFrameMetrics.kv_cache_length;
        // Basic window trimming happens in finalize; evaluate the page limit
        // after that step so a pending crop is not mistaken for overflow.
        this.onMetrics({
            type: 'result',
            latencyMs: this._lastFrameMetrics.wall_clock_ms || this._lastFrameMetrics.generate_ms,
            costAllMs: this._lastFrameMetrics.generate_ms,
            driftMs: this._lastDriftMs,
            kvCacheLength,
            chunksSent: this.chunksSent,
            visionSlices: this._lastFrameMetrics.vision_slices,
            visionTokens: this._lastFrameMetrics.vision_tokens,
            effectiveMaxSliceNums: this._lastFrameMetrics.effective_max_slice_nums,
            speakProbability: this._lastFrameMetrics.p_speak,
            lsDecision: this._lastFrameMetrics.ls_decision,
        });
    }

}
