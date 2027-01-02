import { useRef, useState, type ReactNode } from 'react';
import { ImagePlus, RefreshCw, X } from 'lucide-react';

const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

type PhotoError = '' | 'multi' | 'size' | 'format';

// Make a single local still for both preview and transmission. Keep file
// names and EXIF out of the session and bound the cost of per-frame JPEGs.
async function localPhoto(file: File) {
  if (!file.size) throw Error('format');
  if (file.size > MAX_PHOTO_BYTES) throw Error('size');
  if (file.type === 'image/svg+xml' || (file.type && !file.type.startsWith('image/')))
    throw Error('format');
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    img.close();
  }
}

export function usePhoto() {
  const [src, setSrc] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PhotoError>('');
  async function choose(files: FileList | null) {
    if (!files?.length || pending) return;
    if (files.length !== 1) {
      setError('multi');
      return;
    }
    if (!files[0].size) {
      setError('format');
      return;
    }
    if (files[0].size > MAX_PHOTO_BYTES) {
      setError('size');
      return;
    }
    setError('');
    setPending(true);
    try {
      setSrc(await localPhoto(files[0]));
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'size' ? 'size' : 'format');
    } finally {
      setPending(false);
    }
  }
  function clear() {
    setSrc('');
    setError('');
  }
  return { src, pending, error, choose, clear };
}

function photoErrorMessage(error: PhotoError, en: boolean): string {
  if (error === 'multi') return en ? 'Please choose one photo at a time.' : '请一次选择一张图片。';
  if (error === 'size') return en ? 'Photo size must be 20 MB or less.' : '图片大小不能超过 20 MB。';
  if (error === 'format')
    return en
      ? 'Could not open this photo. Choose a JPG, PNG, or WebP image.'
      : '无法打开这张图片，请换一张 JPG、PNG 或 WebP 图片。';
  return '';
}

export function PhotoPicker({
  photo,
  en,
  children,
}: {
  en: boolean;
  photo: ReturnType<typeof usePhoto>;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className="photo-picker"
      data-drag={over}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void photo.choose(e.dataTransfer.files);
      }}
    >
      {photo.src ? (
        <img className="photo-preview" src={photo.src} alt={en ? 'Preview' : '我的图片预览'} />
      ) : (
        children
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept="image/*"
        aria-label={en ? 'Choose a photo' : '选择本地图片'}
        disabled={photo.pending}
        onChange={(e) => {
          void photo.choose(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <div className="photo-actions">
        <button data-ghost type="button" disabled={photo.pending} onClick={() => input.current?.click()}>
          {photo.src ? <RefreshCw /> : <ImagePlus />}
          {en
            ? photo.pending
              ? 'Loading…'
              : photo.src
                ? 'Replace photo'
                : 'Upload a photo'
            : photo.pending
              ? '正在读取图片…'
              : photo.src
                ? '更换图片'
                : '上传自己的图片'}
          {!photo.src && !photo.pending && <span>{en ? 'or drop it here' : '或拖到这里'}</span>}
        </button>
        {photo.src && (
          <button data-ghost type="button" disabled={photo.pending} onClick={photo.clear}>
            <X />
            {en ? 'Samples' : '返回示例图'}
          </button>
        )}
      </div>
      <small>
        {en
          ? 'Uploaded photos are sent to the AI model during the call. Avoid photos with faces of others, minors, or sensitive IDs.'
          : '上传的图片会在通话期间发给 AI 模型理解，请勿上传含他人正脸、未成年人或证件敏感信息的图片。'}
      </small>
      {photo.error && <p role="alert">{photoErrorMessage(photo.error, en)}</p>}
    </div>
  );
}
