import type { SceneDefinition } from '../types';
import copy, { chineseCoach } from './copy';
import module from './index';

export default {
  input: 'canvas',
  copy,
  englishCallCopy: chineseCoach,
  module,
} satisfies SceneDefinition;
