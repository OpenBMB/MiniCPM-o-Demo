import { dailyTaskText } from './dailyDefaults';
type Language = 'zh' | 'en';
type Browser = Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> & {
  userAgentData?: { platform?: string; mobile?: boolean };
};
// Share only coarse device labels, never the browser identification string.
function clientFields(browser: Browser | undefined) {
  const ua = [browser?.userAgentData?.platform, browser?.platform, browser?.userAgent].join(' ');
  const ipad = browser?.platform === 'MacIntel' && browser.maxTouchPoints > 1;
  const platforms: [RegExp, string][] = [
    [/iPad|iPhone|iPod|\biOS\b/i, 'ios'],
    [/Android/i, 'android'],
    [/Mac/i, 'macos'],
    [/Win/i, 'windows'],
    [/CrOS/i, 'chromeos'],
    [/Linux/i, 'linux'],
  ];
  const platform = ipad ? 'ios' : (platforms.find(([pattern]) => pattern.test(ua))?.[1] ?? 'unknown');
  const mobile =
    platform === 'ios' ||
    platform === 'android' ||
    browser?.userAgentData?.mobile ||
    /Mobile/i.test(ua);
  return { client: mobile ? 'mobile_web' : 'desktop_web', platform };
}
// Keep device and time fields editable and resolve them once per call, including saved prompts.
export function renderTask(
  template: string,
  now = Date.now(),
  browser: Browser | undefined = globalThis.navigator,
) {
  const { client, platform } = clientFields(browser);
  const local = new Date(now + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ') + ' CST';
  return template
    .replaceAll('{{client}}', client)
    .replaceAll('{{platform}}', platform)
    .replaceAll('{{channel}}', 'agent_service_ws')
    .replaceAll('{{prompt_profile}}', client + '_' + platform)
    .replaceAll('{{server_local_time}}', local)
    .replaceAll('{{utc_time}}', new Date(now).toISOString().slice(0, 19) + 'Z')
    .replaceAll('{{unix_timestamp}}', String(Math.floor(now / 1000)));
}
function clientTags(language: Language) {
  return language === 'zh'
    ? `[客户端端标签]
端：{{client}}
平台：{{platform}}
接口通道：{{channel}}
Prompt Profile：{{prompt_profile}}`
    : `[Client tags]
Client: {{client}}
Platform: {{platform}}
Channel: {{channel}}
Prompt Profile: {{prompt_profile}}`;
}
function sessionTime(language: Language) {
  return language === 'zh'
    ? `[当前会话时间]
服务端本地时间：{{server_local_time}}
UTC 时间：{{utc_time}}
Unix 时间戳：{{unix_timestamp}}`
    : `[Current session time]
Server local time: {{server_local_time}}
UTC time: {{utc_time}}
Unix timestamp: {{unix_timestamp}}`;
}
/** 按通话语言和可用工具组装会话提示。 */
export function dailyTask(language: Language, tools: string[]) {
  const { head, rules, cards } = dailyTaskText[language];
  let presentation = '';
  if (tools.includes('show_card')) {
    presentation = cards;
    if (language === 'zh' && (!tools.includes('map_search') || !tools.includes('get_weather'))) {
      presentation = cards.split('\n\n')[0]!;
      const available = tools.filter((name) => name === 'map_search' || name === 'get_weather');
      if (available.length)
        presentation +=
          '\n展示 ' + available[0] + ' 结果时，向 show_card 传入返回的 cards 中的 card_id。';
    }
  }
  return [head, clientTags(language), sessionTime(language), rules, presentation].filter(Boolean).join('\n\n');
}
