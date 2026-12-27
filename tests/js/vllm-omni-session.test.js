import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VllmOmniSession } from '../../static/duplex/lib/vllm-omni-session.js';

const url = 'ws://localhost:8097/v1/realtime';
const base64 = array => Buffer.from(array.buffer).toString('base64');
let session;

class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    sent = [];

    constructor(url) {
        this.url = new URL(url);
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
    currentTime = 0;
    sampleRate = 24000;
    sources = [];

    createBuffer(channels, length, rate) {
        return { duration: length / rate, getChannelData: () => new Float32Array(length) };
    }
    createBufferSource() {
        const source = { connect() {}, disconnect() {}, start: vi.fn(), stop: vi.fn() };
        this.sources.push(source);
        return source;
    }
}

async function connect({ delay = 0, ...payload } = {}) {
    session = new VllmOmniSession('test', { getPlaybackDelayMs: () => delay }, { url });
    await session.start('Talk naturally', payload);
    return session.ws;
}

const created = id => ({ type: 'response.created', response: { id } });
const audio = id => ({
    type: 'response.output_audio.delta', response_id: id, delta: base64(new Int16Array(24000).fill(1000)),
});
const done = id => ({ type: 'response.done', response: { id, status: 'completed' } });
const speech = { type: 'input_audio_buffer.speech_started' };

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
        ['HTTP error', async () => Response.json({ vllm_omni: { url } }, { status: 503 })],
        ['network error', async () => { throw new TypeError('offline'); }],
        ['invalid JSON', async () => new Response('invalid')],
    ])('uses the provider when loading defaults fails with %s', async (_, fetchDefaults) => {
        vi.stubGlobal('fetch', fetchDefaults);
        const { RealtimeSession } = await import('../../static/duplex/lib/realtime-session.js');
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        expect((await loadRealtimeBackend()).Session).toBe(RealtimeSession);
    });

    it('shares one request for the Omni connection and playback delay', async () => {
        const delay = {};
        vi.stubGlobal('document', { getElementById: id => id === 'playbackDelay' ? delay : null });
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ vllm_omni: { url }, playback_delay_ms: 350 })));
        const { loadFrontendDefaults } = await import('../../static/duplex/ui/duplex-ui.js');
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        const [backend] = await Promise.all([loadRealtimeBackend(), loadFrontendDefaults()]);
        session = new backend.Session('test');
        await session.start('Voice', {});
        expect(session.ws.url.href.split('?')[0]).toBe(url);
        expect(Object.fromEntries(session.ws.url.searchParams)).toMatchObject({ duplex: '1', autostart: '0' });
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
        vi.stubGlobal('fetch', async () => Response.json({ vllm_omni: { url } }));
        const { loadRealtimeBackend } = await import('../../static/duplex/ui/vllm-omni.js');
        (await loadRealtimeBackend()).configureControls();
        expect(hd.disabled).toBe(true);
        expect(captureHD).toBe(false);
    });
});

describe('vLLM-Omni session', () => {
    it('sends captured float audio unchanged and preserves camera frames', async () => {
        const socket = await connect();
        expect(socket.sent[0].session).toMatchObject({
            playback_commit_policy: 'ack_only', turn_detection: { type: 'server_vad' },
        });
        const captured = base64(new Float32Array([-0.5, 0, 0.5]));
        session.sendChunk({ audio_base64: captured, frame_base64_list: ['jpeg-frame'], force_listen: true });
        expect(socket.sent.at(-1)).toMatchObject({
            type: 'input_audio_buffer.append', format: 'pcm_f32le', sample_rate_hz: 16000,
            audio: captured, video_frames: ['jpeg-frame'], force_listen: true,
        });
    });

    it('wraps reference samples in a mono 16-kHz WAV for Omni', async () => {
        const socket = await connect({ ref_audio_base64: base64(new Float32Array([0, 0.5])) });
        const wav = Buffer.from(socket.sent[0].session.ref_audio.split(',')[1], 'base64');
        expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
        expect(wav.readUInt32LE(24)).toBe(16000);
        expect(wav.readUInt16LE(22)).toBe(1);
        expect(wav.readUInt32LE(40)).toBe(4);
    });

    it('acknowledges consecutive responses in playback order', async () => {
        const socket = await connect();
        socket.receive(created('first'));
        socket.receive({ ...audio('first'), item_id: 'audio-item' });
        socket.receive(done('first'));
        socket.receive(created('second'));
        socket.receive(audio('second'));
        socket.receive(done('second'));
        expect(socket.sent).toHaveLength(1);
        const context = session.audioPlayer.ctx;
        expect(context.sources.map(source => source.start.mock.calls[0][0])).toEqual([0, 1]);
        context.currentTime = 1;
        context.sources[0].onended();
        context.currentTime = 2;
        context.sources[1].onended();
        expect(socket.sent.slice(1)).toMatchObject([
            { type: 'playback.ack', response_id: 'first', item_id: 'audio-item', played_ms: 1000 },
            { type: 'playback.ack', response_id: 'second', item_id: 'item_second', played_ms: 1000 },
        ]);
    });

    it('reports the played prefix once when Force Listen stops queued audio', async () => {
        const socket = await connect();
        socket.receive(created('first'));
        socket.receive({ ...audio('first'), item_id: 'audio-item' });
        socket.receive(audio('first'));
        const context = session.audioPlayer.ctx;
        context.currentTime = 0.5;
        session.toggleForceListen();
        expect(session.audioPlayer.turnActive).toBe(false);
        expect(context.sources).toHaveLength(2);
        for (const source of context.sources) {
            expect(source.stop).toHaveBeenCalledOnce();
            source.onended();
        }
        session.sendChunk({ audio_base64: 'next' });
        expect(socket.sent.slice(1)).toMatchObject([
            { type: 'playback.ack', item_id: 'audio-item', played_ms: 500, committed_ms: 500, truncate: true },
            { type: 'response.cancel', response_id: 'first' },
            { type: 'input_audio_buffer.append', force_listen: true },
        ]);
    });

    it('keeps streaming after a rejected command until the server closes the session', async () => {
        const socket = await connect();
        socket.receive({ type: 'error', error: { message: 'Playback ACK too late' } });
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
        await session.start('Retry', {});
        expect(session.running).toBe(true);
    });

    it.each(['force-listen', 'speech'])('skips truncation when %s interrupts before audio arrives', async trigger => {
        const socket = await connect();
        socket.receive(created('first'));
        if (trigger === 'speech') socket.receive(speech);
        else session.toggleForceListen();
        expect(socket.sent.slice(1)).toEqual(trigger === 'speech' ? [] : [{ type: 'response.cancel', response_id: 'first' }]);
        socket.receive(audio('first'));
        expect(session.audioPlayer.ctx.sources).toHaveLength(0);
    });

    it('finishes the next turn when speech interrupts and response.done never arrives', async () => {
        const socket = await connect();
        session.onSpeakStart = vi.fn(() => ({}));
        socket.receive(created('first'));
        socket.receive({ type: 'response.output_audio_transcript.delta', response_id: 'first', delta: 'Old' });
        socket.receive(audio('first'));
        socket.receive(speech);
        expect(socket.sent.slice(1)).toMatchObject([{ type: 'playback.ack', truncate: true }]);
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

    it('discards buffered output and reports zero playback before closing', async () => {
        const socket = await connect({ delay: 200 });
        socket.receive(created('first'));
        socket.receive(audio('first'));
        socket.receive(done('first'));
        session.stop();
        expect(session.audioPlayer.ctx.sources).toHaveLength(0);
        expect(socket.sent.slice(1)).toMatchObject([
            { type: 'playback.ack', played_ms: 0, truncate: true },
            { type: 'session.close' },
        ]);
    });
});
