import type { SceneDefinition } from './types';

// Every scene folder with a definition.ts appears in the app. Daily Assistant is built into the app shell.
const modules = import.meta.glob<SceneDefinition>('./*/definition.ts', {
  eager: true,
  import: 'default',
});
const definitions = new Map<string, SceneDefinition>();
for (const [path, definition] of Object.entries(modules)) {
  const id = path.split('/')[1];
  if (id === 'daily' || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id))
    throw Error('Invalid scene folder: ' + path);
  definitions.set(id, definition);
}

// Keep the original order. New scenes follow alphabetically.
const original = ['reading', 'story', 'daily', 'play-fruit', 'answer'];
export const sceneIds = [
  ...original.filter((id) => id === 'daily' || definitions.has(id)),
  ...[...definitions.keys()].filter((id) => !original.includes(id)).sort(),
];

/** Returns undefined for Daily Assistant. */
export function sceneDefinition(id: string) {
  return definitions.get(id);
}
