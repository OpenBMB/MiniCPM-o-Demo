import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VllmOmniSession } from '../../static/duplex/lib/vllm-omni-session.js';

const base64 = array => Buffer.from(array.buffer).toString('base64');
let session;

class Socket {
    static OPEN = 1;
    constructor(url) {
        this.url = new URL(url);
        this.readyState = 1;
        this.sent = [];
        queueMicrotask(() => this.onopen());
    }
    send(data) {
        const event = JSON.parse(data);
        this.sent.push(event);
        if (event.type === 'session.update') {
            queueMicrotask(() => this.receive({ type: 'session.updated', session: { id: 'session-1' } }));
        }
    }
    receive(event) { this.onmessage({ data: JSON.stringify(event) }); }
    close() { this.readyState = 3; }
}

class AudioContext {
    constructor() {
        this.currentTime = 0;
        this.sampleRate = 24000;
        this.state = 'running';
        this.sources = [];
    }
    createBuffer(channels, length, rate) {
        return { duration: length / rate, getChannelData: () => new Float32Array(length) };
    }
    createBufferSource() {
        const source = { connect() {}, disconnect() {}, start: vi.fn(), stop: vi.fn() };
        this.sources.push(source);
        return source;
    }
}

async function connect() {
    session = new VllmOmniSession('test', { getPlaybackDelayMs: () => 0 }, {
        url: 'ws://localhost:8097/v1/realtime',
    });
    await session.start('Talk naturally', {}, async () => {});
    return session;
}

const created = id => ({ type: 'response.created', response: { id } });
const audio = id => ({
    type: 'response.output_audio.delta', response_id: id, delta: base64(new Int16Array(24000).fill(1000)),
});
const done = id => ({ type: 'response.done', response: { id, status: 'completed' } });
const acks = socket => socket.sent.filter(event => event.type === 'playback.ack');

beforeEach(() => {
    vi.stubGlobal('WebSocket', Socket);
    vi.stubGlobal('AudioContext', AudioContext);
    vi.stubGlobal('requestAnimationFrame', callback => callback());
});

afterEach(() => {
    session?.cleanup();
    session = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('duplex page startup', () => {
    beforeEach(() => { vi.resetModules(); });

    it.each([
        ['Omni is not configured', async () => new Response('{}')],
        ['defaults are unavailable', async () => new Response(null, { status: 503 })],
        ['the request fails', async () => { throw new TypeError('offline'); }],
        ['defaults are invalid', async () => new Response('invalid')],
    ])('uses the provider when %s', async (_, fetchDefaults) => {
        vi.stubGlobal('fetch', vi.fn(fetchDefaults));
        const { RealtimeSession } = await import('../../static/duplex/lib/realtime-session.js');
        const { initHealthCheck, loadFrontendDefaults } = await import('../../static/duplex/ui/duplex-ui.js');
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        const backend = await loadRealtimeBackend();
        await loadFrontendDefaults();
        expect(backend.Session).toBe(RealtimeSession);
        expect(backend.initHealthCheck).toBe(initHealthCheck);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('selects Omni and applies the playback delay from the same request', async () => {
        const delay = {};
        const omni = { url: 'ws://localhost:8097/v1/realtime' };
        vi.stubGlobal('document', { getElementById: id => id === 'playbackDelay' ? delay : null });
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ vllm_omni: omni, playback_delay_ms: 350 })));
        const { loadFrontendDefaults } = await import('../../static/duplex/ui/duplex-ui.js');
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        const [backend] = await Promise.all([loadRealtimeBackend(), loadFrontendDefaults()]);
        expect(new backend.Session('test').backend).toEqual(omni);
        expect(delay.value).toBe(350);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('resets restored HD capture even when the page has no TTS checkbox', async () => {
        const hd = new EventTarget();
        hd.checked = true;
        let captureHD = true;
        hd.addEventListener('change', () => { captureHD = hd.checked; });
        vi.stubGlobal('document', {
            getElementById: id => id === 'visionHD' ? hd : null,
            createElement: () => ({}), head: { appendChild() {} },
        });
        vi.stubGlobal('fetch', async () => Response.json({ vllm_omni: { url: 'ws://localhost:8097/v1/realtime' } }));
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        (await loadRealtimeBackend()).configureControls();
        expect(hd.disabled).toBe(true);
        expect(captureHD).toBe(false);
    });
});

describe('vLLM-Omni session', () => {
    it('sends captured float audio unchanged and preserves camera frames', async () => {
        await connect();
        const socket = session.ws;
        expect(socket.url.searchParams.get('duplex')).toBe('1');
        expect(socket.sent[0].session.playback_commit_policy).toBe('ack_only');
        expect(socket.sent[0].session.turn_detection).toEqual({ type: 'server_vad' });
        const captured = base64(new Float32Array([-0.5, 0, 0.5]));
        session.sendChunk({ audio_base64: captured, frame_base64_list: ['jpeg-frame'], force_listen: true });
        const event = socket.sent.at(-1);
        expect(event.type).toBe('input_audio_buffer.append');
        expect(event).toMatchObject({ format: 'pcm_f32le', sample_rate_hz: 16000, audio: captured });
        expect(event.video_frames).toEqual(['jpeg-frame']);
        expect(event.force_listen).toBe(true);
    });

    it('wraps reference samples in a mono 16-kHz WAV for Omni', async () => {
        await connect();
        session.cleanup();
        await session.start('Voice', { ref_audio_base64: base64(new Float32Array([0, 0.5])) });
        const wav = Buffer.from(session.ws.sent[0].session.ref_audio.split(',')[1], 'base64');
        expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
        expect(wav.readUInt32LE(24)).toBe(16000);
        expect(wav.readUInt16LE(22)).toBe(1);
        expect(wav.readUInt32LE(40)).toBe(4);
    });

    it('acknowledges played audio and keeps consecutive responses in order', async () => {
        await connect();
        const socket = session.ws;
        socket.receive(created('first'));
        socket.receive({ ...audio('first'), item_id: 'audio-item' });
        socket.receive(done('first'));
        socket.receive(created('second'));
        socket.receive(audio('second'));
        socket.receive(done('second'));
        expect(acks(socket)).toEqual([]);
        const context = session.audioPlayer.ctx;
        expect(context.sources.map(source => source.start.mock.calls[0][0])).toEqual([0, 1]);
        expect(context.sources[0].stop).not.toHaveBeenCalled();
        context.currentTime = 1;
        context.sources[0].onended();
        context.currentTime = 2;
        context.sources[1].onended();
        expect(acks(socket).map(event => [event.response_id, event.item_id, event.played_ms]))
            .toEqual([['first', 'audio-item', 1000], ['second', 'item_second', 1000]]);
    });

    it.each(['force-listen', 'speech'])('reports only the played prefix when %s interrupts queued audio', async (trigger) => {
        await connect();
        const socket = session.ws;
        socket.receive(created('first'));
        socket.receive({ ...audio('first'), item_id: 'audio-item' });
        socket.receive(audio('first'));
        session.audioPlayer.ctx.currentTime = 0.5;
        if (trigger === 'speech') socket.receive({ type: 'input_audio_buffer.speech_started' });
        else session.toggleForceListen();
        expect(acks(socket)).toEqual([expect.objectContaining({ item_id: 'audio-item', played_ms: 500, truncate: true })]);
        expect(session.audioPlayer.ctx.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
        expect(socket.sent.filter(event => event.type === 'response.cancel'))
            .toHaveLength(trigger === 'speech' ? 0 : 1);
        expect(session.audioPlayer.turnActive).toBe(false);
        socket.receive(audio('first'));
        expect(session.audioPlayer.ctx.sources).toHaveLength(2);
        session.sendChunk({ audio_base64: base64(new Float32Array(16000)) });
        expect(Boolean(socket.sent.at(-1).force_listen)).toBe(trigger === 'force-listen');
    });

    it('keeps streaming after a rejected command until the server closes the session', async () => {
        await connect();
        const socket = session.ws;
        session.onSystemLog = vi.fn();
        socket.receive({ type: 'error', error: { message: 'Playback ACK too late' } });
        expect(session.onSystemLog).toHaveBeenCalledWith('Error: Playback ACK too late');
        session.sendChunk({ audio_base64: 'next' });
        expect(socket.sent.at(-1)).toMatchObject({ type: 'input_audio_buffer.append', audio: 'next' });
        socket.receive({ type: 'session.closed' });
        expect(socket.readyState).toBe(3);
        expect(session.running).toBe(false);
    });

    it('rejects a failed handshake and allows a replacement session', async () => {
        vi.spyOn(Socket.prototype, 'send').mockImplementationOnce(function () {
            queueMicrotask(() => this.receive({ type: 'error', error: 'Session capacity exhausted' }));
        });
        await expect(connect()).rejects.toThrow('Session capacity exhausted');
        expect(session.running).toBe(false);
        await session.start('Retry', {});
        expect(session.running).toBe(true);
    });

    it('reports interrupted playback before closing the server session', async () => {
        await connect();
        const socket = session.ws;
        socket.receive(created('first'));
        socket.receive(audio('first'));
        session.audioPlayer.ctx.currentTime = 0.25;
        session.stop();
        expect(acks(socket)).toEqual([expect.objectContaining({ played_ms: 250, truncate: true })]);
        expect(socket.sent.at(-1)).toEqual({ type: 'session.close' });
        expect(session.running).toBe(false);
    });

    it.each(['force-listen', 'speech'])('skips truncation when %s interrupts before the first audio delta', async (trigger) => {
        await connect();
        const socket = session.ws;
        socket.receive(created('first'));
        if (trigger === 'speech') socket.receive({ type: 'input_audio_buffer.speech_started' });
        else session.toggleForceListen();
        expect(acks(socket)).toEqual([]);
        expect(socket.sent.filter(event => event.type === 'response.cancel'))
            .toEqual(trigger === 'speech' ? [] : [{ type: 'response.cancel', response_id: 'first' }]);
        socket.receive(audio('first'));
        expect(session.audioPlayer.ctx.sources).toHaveLength(0);
        expect(session.running).toBe(true);
    });

    it('finishes the next turn even if the interrupted one never sends response.done', async () => {
        await connect();
        const socket = session.ws;
        session.onSpeakStart = vi.fn(() => ({}));
        socket.receive(created('first'));
        socket.receive({ type: 'response.output_audio_transcript.delta', response_id: 'first', delta: 'Old' });
        socket.receive(audio('first'));
        socket.receive({ type: 'input_audio_buffer.speech_started' });
        socket.receive(created('next'));
        socket.receive(audio('first'));
        socket.receive({ type: 'response.output_audio_transcript.delta', response_id: 'next', delta: 'New' });
        socket.receive(audio('next'));
        socket.receive(done('next'));
        const context = session.audioPlayer.ctx;
        context.currentTime = 1;
        context.sources.at(-1).onended();
        expect(session.onSpeakStart).toHaveBeenLastCalledWith('New');
        expect(context.sources).toHaveLength(2);
        expect(session.audioPlayer.turnActive).toBe(false);
    });

    it('interrupts buffered completed output and plays the next answer', async () => {
        await connect();
        const socket = session.ws;
        session.audioPlayer._getDelayMs = () => 200;
        socket.receive(created('first'));
        socket.receive(audio('first'));
        socket.receive(done('first'));
        socket.receive({ type: 'input_audio_buffer.speech_started' });
        expect(acks(socket)).toEqual([expect.objectContaining({ played_ms: 0, truncate: true })]);
        expect(session.audioPlayer.ctx.sources).toHaveLength(0);
        session.audioPlayer._getDelayMs = () => 0;
        socket.receive(created('next'));
        socket.receive(audio('next'));
        expect(session.audioPlayer.ctx.sources).toHaveLength(1);
        expect(session.running).toBe(true);
    });

    it('discards buffered audio when stopped before playback begins', async () => {
        await connect();
        session.audioPlayer._getDelayMs = () => 200;
        const socket = session.ws;
        socket.receive(created('first'));
        socket.receive(audio('first'));
        socket.receive(done('first'));
        session.stop();
        expect(session.audioPlayer.ctx.sources).toHaveLength(0);
        expect(acks(socket)).toEqual([expect.objectContaining({ played_ms: 0, truncate: true })]);
    });
});
