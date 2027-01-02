export type Turn = 'listening' | 'settling' | 'speaking' | 'thinking' | 'tooling' | 'muted';

// Use the playback clock, including any configured buffer, for the speaking tail.
export function createTurn() {
  const tools = new Set<string>();
  let thinking = false;
  let textUntil = 0,
    voiceUntil = 0,
    querySince: number | undefined;

  return {
    event(type: string, id?: string) {
      if (type === 'response.think.begin' || type === 'response.think.delta') thinking = true;
      if (type === 'response.think.end' || type === 'response.spoken.delta') thinking = false;
      if (type === 'response.tool_call.begin' && id) tools.add(id);
    },
    beginTool(id: string) {
      tools.add(id);
    },
    endTool(id: string) {
      tools.delete(id);
    },
    text(now: number) {
      textUntil = now + 0.55;
    },
    sample(now: number, playbackEnd: number, muted: boolean, input: boolean): Turn {
      if (input) voiceUntil = now + 0.26;
      if (!thinking && !tools.size) querySince = undefined;
      else querySince ??= now;
      if (now < textUntil || (playbackEnd > 0 && now < playbackEnd + 0.23)) return 'speaking';
      if (querySince !== undefined && now - querySince >= 0.15)
        return tools.size ? 'tooling' : 'thinking';
      if (muted) return 'muted';
      return now < voiceUntil ? 'settling' : 'listening';
    },
  };
}
