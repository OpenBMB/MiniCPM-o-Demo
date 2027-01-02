import type { Tool } from '../types';

function tool(name: string, description: string, fields: Record<string, string>): Tool {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(fields).map(([key, hint]) => [key, { type: 'string', description: hint }]),
        ),
        additionalProperties: false,
        required: Object.keys(fields),
      },
    },
  };
}
export const tools = [
  tool('update_story', '静默更新故事，改口时保留仍然成立的内容。', {
    memory: '完整的最新设定、人物和进展，简记',
  }),
  tool('save_page', '为值得保留的画面存下一页。', {
    text: '这一页的一两句故事正文',
  }),
  tool('finish_story', '仅在用户明确要结束成书时定稿。', {
    title: '书名',
    memory: '包含最新设定、转折和结局的完整故事梗概',
  }),
];
export const englishTools = [
  tool('update_story', 'Silently update the story while retaining earlier details that still apply.', {
    memory: 'A concise summary of the current setting, characters and plot.',
  }),
  tool('save_page', 'Save the current illustration as a page.', {
    text: 'One or two sentences of story text for this page.',
  }),
  tool('finish_story', 'Finalize the book only when the user asks to finish.', {
    title: 'The book title.',
    memory: 'The complete final plot, including all revisions and the ending.',
  }),
];

/** 按两种语言共用的工具参数校验，拒绝缺失字段和超长文本。 */
export function parse(name: string, value: unknown) {
  const spec = tools.find((t) => t.function.name === name);
  if (typeof value === 'string')
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  if (!spec || !value || typeof value !== 'object' || Array.isArray(value)) return;
  const keys = spec.function.parameters.required as string[];
  const args = value as Record<string, string>;
  if (
    Object.keys(args).length !== keys.length ||
    !keys.every(
      (key) =>
        typeof args[key] === 'string' &&
        args[key].trim() &&
        args[key].length <= (key === 'title' ? 80 : 2000),
    )
  )
    return;
  return Object.fromEntries(keys.map((key) => [key, args[key].trim()]));
}
