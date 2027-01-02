import { definition as audioDuplex } from '../audio-duplex';
import { definition as videoDuplex } from '../video-duplex';
import { definition as board } from '../board';
import { definition as uicard } from '../uicard';
import { definition as subagent } from '../subagent';
import { definition as rejection } from '../rejection';
import { definition as standalone } from '../standalone';
import type { CaseId } from '../shared/session/types';

export const cases = [audioDuplex, videoDuplex, uicard, board, rejection, subagent, standalone];

/** 主入口背后的三种体验：工具开 → 交互卡片（摄像头作为可选的一路画面），否则按摄像头选语音或视频双工。 */
export const mainCases: CaseId[] = ['audio-duplex', 'video-duplex', 'uicard'];

/** Agent Gallery 入口已移除；场景模块保留，暂不在界面展示。 */
export const galleryCases: typeof cases = [];

export function mainCase(tools: boolean, camera: boolean): CaseId {
  return tools ? 'uicard' : camera ? 'video-duplex' : 'audio-duplex';
}
