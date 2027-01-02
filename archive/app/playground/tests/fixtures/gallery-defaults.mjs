// Minimal service contract for layout/history tests. Preset alignment is tested separately.
export function galleryDefaults() {
  const system = { segments: [{ kind: 'text', text: 'Preview only' }], tools: [] };
  const presets = (ids) =>
    Object.fromEntries(
      ids.map((id) => [
        id,
        {
          language: id.includes('en_') ? 'en' : 'zh',
          system: structuredClone(system),
        },
      ]),
    );
  return {
    system,
    default_system: structuredClone(system),
    subagent_presets: presets([
      'subagent_zh_nothink',
      'subagent_zh_think',
      'subagent_en_nothink',
      'subagent_en_think',
    ]),
    standalone_presets: presets([
      'zh_think',
      'en_general',
      'zh_duplexctl_think',
      'en_duplexctl_think',
    ]),
  };
}
