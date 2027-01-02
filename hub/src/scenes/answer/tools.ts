import type { Tool } from '../types';

export const ANSWER_TOOL = 'point_at';
export const ADD_TIME_TOOL = 'add_time';

/** 按通话语言提供视频指认场景可复用的工具声明。 */
export function visualTools(language: 'zh' | 'en'): Record<string, Tool> {
  const zh = language === 'zh';
  const coordinate = { type: 'integer', minimum: 0, maximum: 1000 };
  const tool: Tool = {
    type: 'function',
    function: {
      name: ANSWER_TOOL,
      description: zh
        ? '在最新视频帧的目标中心点亮光斑。只传一个点 (x, y)，两个坐标均为整数。原始画面左上角为 (0,0)，右下角为 (1000,1000)，x 向右增大，y 向下增大。'
        : 'Show a brief glow at the target center in the latest video frame. Send one point (x, y) with integer coordinates. The original frame runs from (0,0) at the top left to (1000,1000) at the bottom right. x increases to the right and y increases downward.',
      parameters: {
        type: 'object',
        required: ['x', 'y'],
        properties: { x: coordinate, y: coordinate },
        additionalProperties: false,
      },
    },
  };
  const addTime: Tool = {
    type: 'function',
    function: {
      name: ADD_TIME_TOOL,
      description: zh
        ? '给起始时间加上指定分钟数，返回结束时间 end_time 和跨过的天数 day_offset（0 表示当天，1 表示次日）。'
        : 'Add minutes to a start time. Return end_time and day_offset (0 for the same day, 1 for the next day).',
      parameters: {
        type: 'object',
        required: ['start_time', 'duration_minutes'],
        properties: {
          start_time: {
            type: 'string',
            description: zh
              ? '24 小时制起始时间 HH:MM，例如 18:45。'
              : 'Start time in 24-hour HH:MM format, e.g. 18:45.',
          },
          duration_minutes: {
            type: 'integer',
            minimum: 0,
            description: zh
              ? '增加的总分钟数，例如 1 小时 20 分钟填 80。'
              : 'Total minutes to add, e.g. 80 for 1 hour 20 minutes.',
          },
        },
        additionalProperties: false,
      },
    },
  };
  return { [ANSWER_TOOL]: tool, [ADD_TIME_TOOL]: addTime };
}

function coordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000;
}

/** 仅接受一个千分坐标点，旧的四角参数或越界值交给模型重试。 */
export function readAnswerPoint(args: Record<string, unknown>) {
  const { x, y } = args;
  if (Object.keys(args).length !== 2 || !coordinate(x) || !coordinate(y)) return;
  return { x, y };
}

/** 按钟面时间加分钟，返回结束时刻和相对起始日的偏移，不受设备时区和夏令时影响。 */
export function addTime(
  { start_time, duration_minutes }: Record<string, unknown>,
  language: 'zh' | 'en',
) {
  const clock = typeof start_time === 'string' && /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(start_time.trim());
  if (!clock)
    throw new Error(
      language === 'zh'
        ? '请用 24 小时制 HH:MM 填写 start_time，例如 18:45。'
        : 'Use a 24-hour HH:MM start_time, e.g. 18:45.',
    );
  const start = Number(clock[1]) * 60 + Number(clock[2]);
  if (
    typeof duration_minutes !== 'number' ||
    duration_minutes < 0 ||
    !Number.isSafeInteger(duration_minutes) ||
    !Number.isSafeInteger(start + duration_minutes)
  ) {
    throw new Error(
      language === 'zh'
        ? 'duration_minutes 必须是非负整数分钟数。'
        : 'Use a non-negative integer for duration_minutes.',
    );
  }
  const total = start + duration_minutes;
  const hours = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const minutes = String(total % 60).padStart(2, '0');
  return { end_time: hours + ':' + minutes, day_offset: Math.floor(total / 1440) };
}
