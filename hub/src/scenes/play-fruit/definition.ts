import type { SceneDefinition } from '../types';
import copy from './copy';
import module from './index';

export default {
  input: 'canvas',
  copy,
  module,
  showExamples: true,
  keepResult: true,
} satisfies SceneDefinition;
