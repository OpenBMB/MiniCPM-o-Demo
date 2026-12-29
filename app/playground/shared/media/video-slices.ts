export type VideoSize = { width: number; height: number };

export function capturedVideoSize(video: HTMLVideoElement): VideoSize | null {
  const { videoWidth: width, videoHeight: height } = video;
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && width && height
    ? { width, height }
    : null;
}

/** Match MiniCPM's HF image processor (scale_resolution=448), including grid tie order. */
export function videoSliceCount({ width, height }: VideoSize, limit: number) {
  const multiple = Math.min(Math.ceil(width * height / (448 * 448)), limit);
  if (multiple <= 1) return 0;

  const ratio = Math.log(width / height);
  let count = 0;
  let bestError = Infinity;
  for (let slices = multiple - 1; slices <= Math.min(multiple + 1, limit); slices++) {
    if (slices === 1) continue;
    for (let columns = 1; columns <= slices; columns++) {
      if (slices % columns) continue;
      const error = Math.abs(ratio - Math.log(columns / (slices / columns)));
      if (error < bestError) {
        bestError = error;
        count = slices;
      }
    }
  }
  return count;
}

export function supportsVideoSlices(size: VideoSize, limit: number) {
  return limit === 1 || videoSliceCount(size, limit) === limit;
}

const commonSizes: VideoSize[] = [
  { width: 640, height: 480 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 1280, height: 960 },
  { width: 1440, height: 1080 },
  { width: 1920, height: 1080 },
  { width: 1600, height: 1200 },
  { width: 1920, height: 1440 },
  { width: 2560, height: 1440 },
];
const sizeOptions = [...commonSizes, ...commonSizes.map(({ width, height }) => ({ width: height, height: width }))];

function liveVideoTrack(video: HTMLVideoElement, stream: MediaStream) {
  return video.srcObject === stream && stream.getVideoTracks().find((track) => track.readyState === 'live');
}

/** Wait for decoded pixels from the track, including when applyConstraints resolves before resize. */
export async function waitForCaptureSize(video: HTMLVideoElement, stream: MediaStream, signal: AbortSignal) {
  const deadline = performance.now() + 1500;
  while (!signal.aborted) {
    const track = liveVideoTrack(video, stream);
    if (!track) break;
    const size = capturedVideoSize(video);
    const { width, height } = track.getSettings();
    if (size && (!width || size.width === width) && (!height || size.height === height)) return size;
    if (performance.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return null;
}

/** Try the least expensive common sizes that produce the requested HF slice count. */
export async function negotiateVideoSlices(
  video: HTMLVideoElement,
  stream: MediaStream,
  limit: number,
  screen: boolean,
  signal: AbortSignal,
) {
  const track = liveVideoTrack(video, stream);
  const initial = capturedVideoSize(video);
  if (!track || !initial || signal.aborted) return false;
  if (supportsVideoSlices(initial, limit)) return true;

  const previous = track.getConstraints();
  const ratio = Math.log(initial.width / initial.height);
  // Display capture can scale its source, while preserving its aspect ratio.
  const candidates = screen
    ? commonSizes.map(({ width, height }) => {
        const scale = Math.min(width / initial.width, height / initial.height);
        return { width: Math.round(initial.width * scale), height: Math.round(initial.height * scale) };
      })
    : sizeOptions;
  const sizes = candidates.filter((size) => supportsVideoSlices(size, limit)).sort((a, b) =>
    a.width * a.height - b.width * b.height ||
    Math.abs(ratio - Math.log(a.width / a.height)) - Math.abs(ratio - Math.log(b.width / b.height)),
  );
  const tried = new Set<string>();
  let changed = false;
  for (const { width, height } of sizes) {
    if (signal.aborted || !liveVideoTrack(video, stream)) break;
    const key = `${width}x${height}`;
    if (tried.has(key)) continue;
    tried.add(key);
    try {
      await track.applyConstraints({
        ...previous,
        width: screen ? { max: width } : { exact: width },
        height: screen ? { max: height } : { exact: height },
        resizeMode: 'crop-and-scale',
      } as MediaTrackConstraints);
      changed = true;
      const size = await waitForCaptureSize(video, stream, signal);
      if (size && supportsVideoSlices(size, limit)) return true;
    } catch {
      // The next size may be supported by this device.
    }
  }
  if (changed && track.readyState === 'live') {
    // Always restore the previous request after an unsuccessful change.
    await track.applyConstraints(previous);
    await waitForCaptureSize(video, stream, signal);
  }
  return false;
}
