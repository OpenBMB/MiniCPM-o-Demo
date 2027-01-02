// Rejection（拒识）Demo 的系统提示词。
// system = [统一前缀, 规则文本]，无 tools，UnitPolicy 45/25。
// preset 只有后一段，推理侧必须自己补「统一前缀」（见 system-prefixes.js）。
// 中文取 #1，英文取 #3 通用。

import {
  SYSTEM_PREFIX_EN_GENERAL,
  SYSTEM_PREFIX_ZH_THINK,
} from '../../shared/core/system-prefixes.js';
import { buildPresetSetting } from '../../shared/core/quick-settings.js';

export const QUICK_SETTING_REJECTION_ZH = 'rejection_zh';
export const QUICK_SETTING_REJECTION_EN = 'rejection_en';

export const REJECTION_ZH_SYSTEM_TEXT = "你是一个语音助手。在听到第一个和你语音对话的人开口 0.9s 的时候，你触发一段思考内容，将这个人在你的思考中登记为用户，此后只回复用户。";
export const REJECTION_EN_SYSTEM_TEXT = "You are a voice assistant. When the first person who talks to you by voice has spoken for 0.9 seconds, start a think content, register this person as the user in your thinking, and from then on respond only to the user.";

export const REJECTION_PRESET_OPTIONS = [
  { id: QUICK_SETTING_REJECTION_ZH, label: '拒识 · 中文' },
  { id: QUICK_SETTING_REJECTION_EN, label: 'Rejection · English' },
];

export function buildRejectionQuickSettings(defaults) {
  return new Map([
    [QUICK_SETTING_REJECTION_ZH, preset(SYSTEM_PREFIX_ZH_THINK, REJECTION_ZH_SYSTEM_TEXT)],
    [QUICK_SETTING_REJECTION_EN, preset(SYSTEM_PREFIX_EN_GENERAL, REJECTION_EN_SYSTEM_TEXT)],
  ]);
}

function preset(prefixText, text) {
  return buildPresetSetting(prefixText, [{ kind: 'text', text }]);
}
