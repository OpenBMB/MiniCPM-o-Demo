// 摄像头采集(omni 模式):预览 + 每个音频 Unit 结束时截一帧 JPEG。
//
// 训推口径:模型每个 Unit 看「这 1 秒结束时的那一帧」(SDK user_video 取帧规则 frame_phase=1.0),
// 所以由麦克风每攒满 1 秒回调时调用 captureFrame() 即可。
//
// 摄像头和共享屏幕均按浏览器实际返回的帧尺寸发送，不缩放、不补边、不裁剪。
// 共享流由页面管理，这里关闭时不停止它；屏幕不镜像。

import { t } from './i18n.js';
import { cameraDeviceId, openFacingCamera } from './camera-facing.js';
const JPEG_QUALITY = 0.8;

export class CameraCapture {
  /**
   * @param {HTMLVideoElement} videoEl 预览用的 video 元素。
   * @param {object} [hooks] onState(text) 状态回调。
   */
  constructor(videoEl, { onState } = {}) {
    this.videoEl = videoEl;
    this.onState = onState;
    this.stream = null;
    this.facing = 'user';
    this.mirror = true;            // 前置默认镜像,符合照镜子的直觉;后置默认不镜像
    this.source = 'camera';        // camera / screen
    this.external = false;         // 流是外面给的(共享屏幕),关的时候不停
    this.lastFrame = null;         // 换来源、翻转镜头的那一瞬间没有画面,沿用最后一帧
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
  }

  get active() { return Boolean(this.stream); }

  /** 申请相机权限并开始预览。失败抛出带人话的错误。 */
  async open(facing = this.facing, { switching = false } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(t('浏览器不支持摄像头(需要 HTTPS 访问)'));
    }
    // 切换前后摄像头时记下原来那颗，确保换到的是另一颗（见 camera-facing.js）。
    const previous = switching && this.source === 'camera' ? cameraDeviceId(this.stream) : '';
    this.close();
    try {
      this.stream = await openFacingCamera(facing, previous);
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      throw new Error(denied ? t('没有摄像头权限:请在浏览器地址栏允许使用摄像头') : t('打不开摄像头:{error}', { error: err?.message || err }));
    }
    this.facing = facing;
    this.source = 'camera';
    this.mirror = facing === 'user';
    this.videoEl.srcObject = this.stream;
    this.videoEl.muted = true;
    this.videoEl.playsInline = true;
    await this.videoEl.play().catch(() => {});
    await this._waitForFirstFrame();
    this._applyPreviewMirror();
    this.onState?.(t('摄像头已开启({facing} {size})', { facing: facing === 'user' ? t('前置') : t('后置'), size: `${this.videoEl.videoWidth}×${this.videoEl.videoHeight}` }));
  }

  /** 改用共享屏幕，采集时保留实际帧尺寸。 */
  async attachScreen(stream) {
    this.close();
    this.stream = stream;
    this.external = true;
    this.source = 'screen';
    this.mirror = false;
    this.videoEl.srcObject = stream;
    this.videoEl.muted = true;
    this.videoEl.playsInline = true;
    await this.videoEl.play().catch(() => {});
    await this._waitForFirstFrame();
    this._applyPreviewMirror();
  }

  async _waitForFirstFrame() {
    const v = this.videoEl;
    for (let i = 0; i < 50 && !v.videoWidth; i++) await new Promise((r) => setTimeout(r, 100));
    if (!v.videoWidth) throw new Error(t('摄像头没有画面'));
  }

  /** 前后摄像头切换(手机)。输出使用切换后摄像头的实际帧尺寸。 */
  async flip() {
    const next = this.facing === 'user' ? 'environment' : 'user';
    const previous = this.facing;
    try {
      await this.open(next, { switching: true });
    } catch (err) {
      await this.open(previous).catch(() => {});
      throw err;
    }
  }

  toggleMirror() {
    this.mirror = !this.mirror;
    this._applyPreviewMirror();
  }

  _applyPreviewMirror() {
    this.videoEl.style.transform = this.mirror ? 'scaleX(-1)' : 'none';
  }

  /** 截当前一帧,返回 JPEG 的 base64(无 data: 前缀)。画面暂时不可用时沿用上一帧,一帧都没有过才返回 null。 */
  captureFrame() {
    const v = this.videoEl;
    const ended = this.stream?.getVideoTracks().every((track) => track.readyState === 'ended');
    if (!this.stream || ended || !v.videoWidth || !v.videoHeight) return this.lastFrame;
    const width = v.videoWidth, height = v.videoHeight;
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.ctx;
    ctx.save();
    if (this.source === 'camera' && this.mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0);
    ctx.restore();
    this.lastFrame = this.canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1];
    return this.lastFrame;
  }

  close() {
    if (this.stream && !this.external) {
      for (const track of this.stream.getTracks()) track.stop();
    }
    this.stream = null;
    this.external = false;
    this.videoEl.srcObject = null;
  }
}
