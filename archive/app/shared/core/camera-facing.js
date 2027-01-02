// 打开指定朝向（前置 user / 后置 environment）的摄像头。
//
// 只写 { facingMode: 'environment' } 时浏览器把它当「偏好」：不少手机浏览器（部分安卓机型、内置浏览器）
// 会忽略它，照旧打开刚才那颗前置摄像头，看起来就是「点了切换没反应」。
// 所以切换时：先严格要求这个朝向；手机仍给回同一颗摄像头（或不支持严格朝向）时，
// 再从设备列表里换一颗不同的摄像头（名字里带前 / 后字样的优先）；都不行才退回原来的偏好写法。

const BACK = /back|rear|environment|后置|後置|后|後/i;
const FRONT = /front|user|face|前置|前/i;

const deviceOf = (stream) => stream?.getVideoTracks()[0]?.getSettings?.().deviceId || '';
const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
const request = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });

/** Ask the selected camera for its largest supported frame while retaining a usable stream. */
async function maximizeResolution(stream) {
  const track = stream.getVideoTracks()[0];
  const capabilities = track?.getCapabilities?.();
  const width = capabilities?.width?.max;
  const height = capabilities?.height?.max;
  if (!track || !Number.isFinite(width) || !Number.isFinite(height)) return stream;
  try {
    await track.applyConstraints({ width: { exact: width }, height: { exact: height } });
  } catch {
    // Some cameras expose independent maxima that are not a supported pair.
    // Keep the stream and let the browser choose the closest supported profile.
    try {
      await track.applyConstraints({ width: { ideal: width }, height: { ideal: height } });
    } catch {
      /* The initial stream remains valid. */
    }
  }
  return stream;
}

/** Try the target dimensions first, then let the camera negotiate within them. */
async function targetResolution(stream, { width, height }, requireTarget) {
  const track = stream.getVideoTracks()[0];
  if (!track?.applyConstraints) return;
  try {
    await track.applyConstraints({
      width: { exact: width },
      height: { exact: height },
      resizeMode: 'crop-and-scale',
    });
  } catch (error) {
    if (requireTarget) {
      stop(stream);
      throw error;
    }
    try {
      await track.applyConstraints({
        width: { ideal: width, max: width },
        height: { ideal: height, max: height },
        resizeMode: 'crop-and-scale',
      });
    } catch {
      // Keep the initial stream if the camera cannot honor the size constraints.
    }
  }
}

const requestCamera = async (video, { maximize, targetSize, preferTargetOnOpen, requireTarget }) => {
  const requestedVideo = targetSize && preferTargetOnOpen
    ? {
        ...video,
        width: { ideal: targetSize.width },
        height: { ideal: targetSize.height },
        resizeMode: 'crop-and-scale',
      }
    : video;
  const stream = await request(requestedVideo);
  if (targetSize) {
    await targetResolution(stream, targetSize, requireTarget);
    return stream;
  }
  return maximize ? maximizeResolution(stream) : stream;
};

/**
 * @param {'user' | 'environment'} facing 想要的朝向。
 * @param {string} [previousDeviceId] 切换前那颗摄像头的 deviceId；不传时（第一次打开）按原来的偏好写法打开。
 * @param {{maximize?: boolean, targetSize?: {width: number, height: number}, preferTargetOnOpen?: boolean, requireTarget?: boolean}} [resolution] 采集尺寸偏好。
 * @returns {Promise<MediaStream>}
 */
export async function openFacingCamera(facing, previousDeviceId = '', resolution = {}) {
  if (!previousDeviceId) return requestCamera({ facingMode: facing }, resolution);
  let firstError = null;
  // 1. 严格要求朝向：拿到的是另一颗摄像头就用它。
  try {
    const stream = await requestCamera({ facingMode: { exact: facing } }, resolution);
    const device = deviceOf(stream);
    if (!device || device !== previousDeviceId) return stream;
    stop(stream);
  } catch (error) {
    firstError = error;
  }
  // 2. 按设备列表换一颗不同的摄像头，名字像目标朝向的排在前面。
  try {
    const wanted = facing === 'environment' ? BACK : FRONT;
    const other = facing === 'environment' ? FRONT : BACK;
    const cameras = (await navigator.mediaDevices.enumerateDevices())
      .filter((item) => item.kind === 'videoinput' && item.deviceId && item.deviceId !== previousDeviceId)
      .sort((a, b) => rank(a.label) - rank(b.label));
    function rank(label) {
      return wanted.test(label) ? 0 : other.test(label) ? 2 : 1;
    }
    for (const camera of cameras) {
      try {
        return await requestCamera({ deviceId: { exact: camera.deviceId }, }, resolution);
      } catch (error) {
        firstError ||= error;
      }
    }
  } catch (error) {
    firstError ||= error;
  }
  // 3. 退回偏好写法（和切换前的行为一致）；也失败就把第一次的错误抛出去。
  try {
    return await requestCamera({ facingMode: facing }, resolution);
  } catch (error) {
    throw firstError || error;
  }
}

/** 当前流里那颗摄像头的 deviceId（拿不到时为空字符串）。 */
export const cameraDeviceId = deviceOf;
