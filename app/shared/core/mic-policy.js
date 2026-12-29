// 麦克风输入策略（纯函数，无 DOM）。
//
// 「开麦到用户第一次开口」的常见等待上限是 5.0s（实测中位约 2.2s）。
// 超过这个时长还只有环境底噪，模型输出容易不稳定 —— 实测会开始乱生成
// （复读同一句、或在 tools=[] 的 preset 里幻觉工具调用）。这里只产出提示文案，不做任何门控：
// 推理侧不补偿模型行为（见模块 Playbook「模型忠实推理」）。

import { t } from './i18n.js';
export const MIC_OPENING_SILENCE_LIMIT_MS = 5000;
export const MIC_SPEECH_DB = -35;       // 高于它才算「有人在说话」，低于它是底噪

/**
 * 判断是否该提示「开麦很久了还没人说话」。
 *
 * @param {object} args
 * @param {string} args.micLiveState   麦克风状态机当前值；只有 'live' 才可能提示
 * @param {boolean} args.speechSeen    本次开麦以来是否出现过高于 MIC_SPEECH_DB 的电平
 * @param {number} args.waitedMs       开麦至今毫秒数
 * @param {number} args.peakDb         本次开麦以来的峰值（dBFS）
 * @returns {{visible: boolean, text: string}}
 */
export function openingSilenceWarning({ micLiveState, speechSeen, waitedMs, peakDb }) {
  const visible = micLiveState === 'live'
    && !speechSeen
    && waitedMs > MIC_OPENING_SILENCE_LIMIT_MS;
  if (!visible) return { visible: false, text: '' };
  return {
    visible: true,
    text: t('⚠️ 已开麦 {s}s 仍未检测到说话声（峰值 {peak} dB，需高于 {min} dB）。长时间静音可能导致模型输出异常（如复读或误触发工具调用）。请现在开口说话，或检查浏览器选的是哪个麦克风输入。',
      { s: Math.round(waitedMs / 1000), peak: peakDb.toFixed(0), min: MIC_SPEECH_DB }),
  };
}
