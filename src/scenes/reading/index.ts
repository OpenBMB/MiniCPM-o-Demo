import type { ActivityModule } from '../types';
import { point, wordMark } from './point';
import englishPrompt from './prompt.en.txt?raw';
import prompt from './prompt.txt?raw';

export default {
  prompt: prompt.trim(),
  tools: [point],
  english: {
    prompt: englishPrompt.trim(),
    tools: [
      {
        type: 'function',
        function: {
          name: 'point',
          description:
            'Point to the object center and show its Chinese name. The top left is (0,0), the bottom right (1000,1000).',
          parameters: {
            ...point.function.parameters,
            properties: {
              x: {
                type: 'integer',
                minimum: 0,
                maximum: 1000,
                description: 'Horizontal coordinate, increasing rightward.',
              },
              y: {
                type: 'integer',
                minimum: 0,
                maximum: 1000,
                description: 'Vertical coordinate, increasing downward.',
              },
              word: {
                type: 'string',
                maxLength: 12,
                description: 'Short Mandarin name in simplified Chinese characters only.',
              },
            },
          },
        },
      },
    ],
  },
  create(ctx, _end, frame) {
    const teachChinese = ctx.access.language === 'en';
    if (!frame) throw Error(ctx.en ? 'Could not load the image.' : '图片加载失败');
    const wrapper = document.createElement('div');
    wrapper.className = 'room-image';
    wrapper.style.setProperty('--ratio', String(frame.width / frame.height));
    return {
      render() {
        wrapper.append(frame);
        ctx.stageEl.replaceChildren(wrapper);
      },
      onReady() {
        ctx.getClient()?.sendStandaloneEvent({
          eventId: 'reading_' + crypto.randomUUID(),
          content: teachChinese
            ? 'Say the opening question only. Wait for the learner to choose.'
            : '现在只说开场白，立刻停下来等我选。没有听到我明确选择，不要开始教学。',
        });
      },
      onToolCallDone(e) {
        if (!e.tool_call_id) return;
        let ok = true;
        let content: string;
        try {
          if (e.error || e.call?.name !== 'point') throw Error('invalid tool');
          const mark = wordMark(e.call.arguments, teachChinese ? 'zh' : 'en');
          content = teachChinese
            ? 'The arrow and Chinese label are visible. If you have not given an example yet, use the word in a complete Mandarin sentence, then explain it in English.'
            : '已显示箭头和英文名称。';
          wrapper.replaceChildren(frame, mark);
          if (mark.textContent) ctx.note?.(mark.textContent);
        } catch {
          ok = false;
          content = teachChinese
            ? 'Use integer x and y from 0 to 1000 and a short word in Chinese characters only.'
            : '未指向。请传入 0 到 1000 的整数 x 和 y，以及简短的英文名称 word。';
        }
        ctx.getClient()?.sendToolResult({ toolCallId: e.tool_call_id, content, ok });
      },
      dispose() {
        wrapper.remove();
      },
    };
  },
} satisfies ActivityModule;
