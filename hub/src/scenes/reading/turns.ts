import { MIC_SPEECH_DB, type Scene, type SceneContext, type SessionController } from '../types';

// FC advances on every input chunk, even silence. Between turns, pause only
// the uplink. The local microphone meter and queued playback stay live.
export function practiceTurns(c: SessionController, ctx: SceneContext, scene: Scene): Scene {
  let timer: number | undefined;
  let firstVoice = false;
  let lastVoice = -Infinity;
  let active = 0;
  let speaking = false;
  let greeting = '';
  let openingComplete = false;
  let through = Infinity;
  let pending: 'none' | 'voice' | 'reminded' = 'none';
  const rejected = new Set<string>();
  const completed = new Set<string>();

  function sample() {
    const { muted, paused } = c.snapshot();
    const level = c.mixerLevels().mic ?? -60;
    active = muted ? 0 : Math.max(0, active + (level >= MIC_SPEECH_DB ? 1 : -1));
    if (active < 3) return;
    active = 3;
    firstVoice = true;
    lastVoice = performance.now();
    through = Infinity;
    if (paused) {
      pending = ctx.stageEl.querySelector('.word-mark') ? 'voice' : 'none';
      ctx.shell.setStatus('');
      c.pause();
    }
  }
  function stop() {
    clearInterval(timer);
    c.acceptPlayback = undefined;
  }
  return {
    ...scene,
    onReady() {
      clearInterval(timer);
      timer = window.setInterval(sample, 32);
      // A final piece of audio can arrive *after* its turn_eos.
      c.acceptPlayback = ({ unit_index }) => unit_index <= through;
      scene.onReady?.();
    },
    onSpokenDelta(e, text) {
      if (!text || e.unit_index > through) return;
      // If the model continues straight into an example without yielding,
      // do not play it. A textless final audio packet still belongs to the question.
      if (openingComplete && !firstVoice) {
        through = e.unit_index - 1;
        return;
      }
      pending = 'none';
      speaking = true;
      if (!firstVoice) {
        greeting += text;
        openingComplete =
          ctx.access.language === 'en' ? greeting.includes('?') : greeting.includes('我可以教你单词');
      }
    },
    onSpokenEnd(e) {
      // Some short attempts leave the model listening. Give it one chance to
      // respond only after real microphone activity and a prior lesson.
      const quietMs = performance.now() - lastVoice;
      if (e.reason === 'listen' && !c.snapshot().muted) {
        if (pending === 'voice' && quietMs > 1800) {
          pending = 'reminded';
          ctx.getClient()?.sendStandaloneEvent({
            eventId: 'practice_' + crypto.randomUUID(),
            content:
              ctx.access.language === 'en'
                ? 'Respond to what the learner just said. For a repetition, give feedback in English on pronunciation and tones. For a question, answer it directly. For another example, say a complete Mandarin sentence first, then explain it in English. If you could not hear clearly, ask them to repeat.'
                : '请回应刚才的语音。若是跟读，请据实反馈发音。若是提问，直接回答。听不清就请重说。',
          });
        } else if (pending === 'reminded' && quietMs > 5200) {
          pending = 'none';
          through = e.unit_index;
          ctx.shell.setStatus(ctx.en ? 'Please try saying that again.' : '还没收到回复，可以再说一遍');
          if (!c.snapshot().paused) c.pause();
        }
      }
      if (!speaking || !['listen', 'turn_eos'].includes(e.reason)) return;
      speaking = false;
      // A user can already have answered before the model finishes a turn.
      if (quietMs < 1400) return;
      through = Math.min(through, e.unit_index);
      if (!c.snapshot().paused) c.pause();
    },
    onToolCallBegin(e) {
      if (!e.tool_call_id) return;
      if (!firstVoice || c.snapshot().paused) rejected.add(e.tool_call_id);
      else scene.onToolCallBegin?.(e);
    },
    onToolCallDone(e) {
      const id = e.tool_call_id;
      if (!id || completed.has(id)) return;
      completed.add(id);
      if (!firstVoice || c.snapshot().paused || rejected.has(id)) {
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          ok: false,
          content:
            ctx.access.language === 'en'
              ? 'Wait for the learner to speak.'
              : '未指向。请停下，等用户开口。',
        });
        return;
      }
      return scene.onToolCallDone?.(e);
    },
    pause() {
      stop();
      scene.pause?.();
    },
    dispose() {
      stop();
      scene.dispose?.();
    },
  };
}
