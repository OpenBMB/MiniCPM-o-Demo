import type { SceneDefinition } from '../types';
import copy from './copy';
import { instructions } from './prompt';
import { visualTools } from './tools';

export default {
  input: 'camera',
  copy,
  instructions,
  tools: (language) => Object.values(visualTools(language)),
} satisfies SceneDefinition;
