/** Application-level lifecycle barriers; never block a media send/receive path. */
export async function settleWithin(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation).then(value => ({ complete: true, value }), () => ({ complete: false, reason: 'failed' })),
      new Promise(resolve => { timer = setTimeout(() => resolve({ complete: false, reason: 'timeout' }), timeoutMs); }),
    ]);
  } finally { clearTimeout(timer); }
}

export function waitForSocketClose(socket, trace, { forceAfterMs = 1500, timeoutMs = 3000 } = {}) {
  if (!socket || socket.readyState === 3) return Promise.resolve({ complete: true });
  return new Promise(resolve => {
    let done = false;
    const settle = complete => {
      if (done) return; done = true;
      clearTimeout(force); clearTimeout(deadline);
      socket.removeEventListener('close', onClose);
      trace?.record(complete ? 'transport_close_settled' : 'transport_close_timeout');
      if (!complete) trace?.markIncomplete?.('transport_close_timeout');
      resolve({ complete });
    };
    const onClose = () => settle(true);
    socket.addEventListener('close', onClose, { once: true });
    const force = setTimeout(() => { try { socket.close(); } catch {} }, forceAfterMs);
    const deadline = setTimeout(() => settle(false), timeoutMs);
  });
}

/** Wait for transport, playable tail, recorder, context, then diagnostic ACK. */
/** @param {{player?: any, trace?: any, transportClosed?: Promise<any>, drain?: boolean,
 * drainTimeoutMs?: number, resourceTimeoutMs?: number, uploadTimeoutMs?: number, keepContext?: boolean}} options */
export async function finalizePlayback({ player, trace, transportClosed = Promise.resolve(), drain = false,
  drainTimeoutMs = 15000, resourceTimeoutMs = 3000, uploadTimeoutMs = 5000, keepContext = false } = {}) {
  const transport = await settleWithin(() => transportClosed, 3500);
  if (!transport.complete || transport.value?.complete === false) trace?.markIncomplete?.('transport_close_timeout');
  const context = player?.ctx;
  if (context && drain) {
    player.endTurn?.();
    const drained = await settleWithin(async () => {
      while (player.nextTime > context.currentTime) {
        if (context.state !== 'running') throw new Error('playback_not_running');
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }, drainTimeoutMs);
    if (!drained.complete) { trace?.markIncomplete?.('playback_drain_incomplete'); player.stop?.(); }
  }
  if (player) {
    const recording = await settleWithin(() => player.stopRenderedRecording?.(), resourceTimeoutMs);
    if (!recording.complete) trace?.markIncomplete?.('recording_stop_incomplete');
  }
  if (context && !keepContext) {
    const closed = await settleWithin(() => context.close(), resourceTimeoutMs);
    if (!closed.complete || context.state !== 'closed') trace?.markIncomplete?.('audio_context_close_incomplete');
    trace?.record('audio_context_close_settled', { audio_context_id: player._contextId,
      state: context.state, ctx_s: context.currentTime, sample_rate: context.sampleRate });
  }
  await trace?.finalize?.({ timeoutMs: uploadTimeoutMs });
  return null;
}
