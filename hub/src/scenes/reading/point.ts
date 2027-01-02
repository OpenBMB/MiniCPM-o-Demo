import type { Tool } from '../types';
import './point.css';

const axis = { type: 'integer', minimum: 0, maximum: 1000 };
export const point: Tool = {
  type: 'function',
  function: {
    name: 'point',
    description: '用箭头指向所教物件的中心，显示英文名称。原图左上角为 (0,0)，右下角为 (1000,1000)。',
    parameters: {
      type: 'object',
      properties: {
        x: { ...axis, description: '目标中心横坐标，向右增大' },
        y: { ...axis, description: '目标中心纵坐标，向下增大' },
        word: {
          type: 'string',
          description: '英文名称或简短词组',
          maxLength: 48,
        },
      },
      required: ['x', 'y', 'word'],
    },
  },
};

export function wordMark(raw: unknown, target: 'zh' | 'en') {
  const args = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const { x, y, word } = args;
  const chinese = target === 'zh';
  if (
    ![x, y].every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) ||
    typeof word !== 'string' ||
    (chinese ? !/^\p{Script=Han}{1,12}$/u.test(word.trim()) : word.length > 48 || !/[a-z]/i.test(word))
  )
    throw Error('invalid point');

  const mark = document.createElement('div');
  mark.className = 'word-mark';
  mark.style.setProperty('--x', x / 10 + 'cqw');
  mark.style.setProperty('--y', y / 10 + 'cqh');
  // Keep the tip fixed at the model's point. Flip the tail toward open space.
  mark.style.setProperty('--dx', x < 500 ? '1' : '-1');
  mark.style.setProperty('--dy', y < 500 ? '1' : '-1');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M64 64 Q25 58 0 0 M0 22 L0 0 L18 12');
  svg.append(path);
  const label = document.createElement('span');
  label.lang = target;
  label.textContent = word.trim();
  mark.append(svg, label);
  return mark;
}
