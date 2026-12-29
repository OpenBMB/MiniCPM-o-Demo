import { useRef, useState, type ReactNode } from "react";
import { ImagePlus, RefreshCw, X } from "lucide-react";
import { t, useLang } from "../../../../app/playground/shared/i18n";

// Make a single local still for both preview and transmission. Keep file
// names and EXIF out of the session and bound the cost of per-frame JPEGs.
async function localPhoto(file: File) {
  if (
    file.type === "image/svg+xml" ||
    (file.type && !file.type.startsWith("image/"))
  )
    throw Error("format");
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    img.close();
  }
}

export function usePhoto() {
  const [src, setSrc] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function choose(files: FileList | null) {
    if (!files?.length || pending) return;
    if (files.length !== 1) {
      setError("请一次选择一张图片。");
      return;
    }
    setError("");
    setPending(true);
    try {
      setSrc(await localPhoto(files[0]));
    } catch {
      setError("无法打开这张图片，请换一张 JPG、PNG 或 WebP 图片。");
    } finally {
      setPending(false);
    }
  }
  function clear() {
    setSrc("");
    setError("");
  }
  return { src, pending, error, choose, clear };
}

export function PhotoPicker({
  photo,
  children,
}: {
  photo: ReturnType<typeof usePhoto>;
  children: ReactNode;
}) {
  useLang();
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
        if (!(
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        ))
          setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void photo.choose(e.dataTransfer.files);
      }}
    >
      {photo.src ? (
        <img
          className="photo-preview"
          src={photo.src}
          alt={t("我的图片预览")}
        />
      ) : (
        children
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept="image/*"
        aria-label={t("选择本地图片")}
        disabled={photo.pending}
        onChange={(e) => {
          void photo.choose(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      <div className="photo-actions">
        <button
          type="button"
          disabled={photo.pending}
          onClick={() => input.current?.click()}
        >
          {photo.src ? <RefreshCw /> : <ImagePlus />}
          {photo.pending
            ? t("正在读取图片…")
            : photo.src
              ? t("更换图片")
              : t("上传自己的图片")}
          {!photo.src && !photo.pending && <span>{t("或拖到这里")}</span>}
        </button>
        {photo.src && (
          <button type="button" disabled={photo.pending} onClick={photo.clear}>
            <X />
            {t("返回示例图")}
          </button>
        )}
      </div>
      {photo.error && <p role="alert">{t(photo.error)}</p>}
    </div>
  );
}
