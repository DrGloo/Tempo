/** Caps still-frame canvas size so large wallpapers do not keep a full-resolution decode. */
const MAX_STILL_DIMENSION = 2048;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;

export type ThemeBackgroundKind = "static" | "animated-image" | "video";

/**
 * Object URLs for a theme background. `stillUrl` is `undefined` for a static image, a poster
 * string for video/animated images when capture succeeded, and `null` when capture failed.
 */
export type ThemeBackgroundUrls = {
  readonly kind: ThemeBackgroundKind;
  readonly fileUrl: string;
  readonly stillUrl: string | null | undefined;
};

export function revokeThemeBackgroundUrls(urls: ThemeBackgroundUrls): void {
  URL.revokeObjectURL(urls.fileUrl);
  if (typeof urls.stillUrl === "string") URL.revokeObjectURL(urls.stillUrl);
}

/** Picks the URL `show()` should paint for the current play state. */
export function selectThemeBackgroundUrl(
  urls: ThemeBackgroundUrls,
  playing: boolean,
): string | null {
  if (urls.kind === "video") {
    // The CSS variable always holds the poster; the video element carries motion.
    return typeof urls.stillUrl === "string" ? urls.stillUrl : null;
  }
  if (playing) return urls.fileUrl;
  if (urls.stillUrl === undefined) return urls.fileUrl;
  return urls.stillUrl;
}

export function isVideoBytes(bytes: Uint8Array): boolean {
  return isMp4(bytes) || isWebm(bytes);
}

export function isAnimatedImageBytes(bytes: Uint8Array): boolean {
  if (isGif(bytes)) return true;
  if (isPng(bytes)) return pngHasAnimationControl(bytes);
  if (isWebp(bytes)) return webpIsAnimated(bytes);
  return false;
}

export function classifyThemeBackgroundBytes(bytes: Uint8Array): ThemeBackgroundKind {
  if (isVideoBytes(bytes)) return "video";
  if (isAnimatedImageBytes(bytes)) return "animated-image";
  return "static";
}

export async function isAnimatedImage(blob: Blob): Promise<boolean> {
  return isAnimatedImageBytes(new Uint8Array(await blob.arrayBuffer()));
}

/**
 * Decodes the first frame into a size-capped still image. Returns `null` when the browser cannot
 * decode or encode it.
 */
export async function makeStillFrame(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  try {
    return await bitmapToPngBlob(bitmap);
  } finally {
    bitmap.close();
  }
}

/**
 * Captures the first decodable frame of a video as a size-capped PNG. Returns `null` when the
 * browser cannot decode the video or encode a still.
 */
export async function makeVideoPoster(blob: Blob): Promise<Blob | null> {
  if (typeof document === "undefined" || typeof URL === "undefined") return null;
  const fileUrl = URL.createObjectURL(blob);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = fileUrl;
    const ready = await new Promise<boolean>((resolve) => {
      const settle = (ok: boolean) => {
        video.removeEventListener("loadeddata", onLoaded);
        video.removeEventListener("error", onError);
        resolve(ok);
      };
      const onLoaded = () => settle(true);
      const onError = () => settle(false);
      video.addEventListener("loadeddata", onLoaded, { once: true });
      video.addEventListener("error", onError, { once: true });
      void video.play().then(
        () => {
          video.pause();
        },
        () => undefined,
      );
    });
    if (!ready || video.videoWidth < 1 || video.videoHeight < 1) return null;
    const scale = Math.min(
      1,
      MAX_STILL_DIMENSION / Math.max(video.videoWidth, video.videoHeight, 1),
    );
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (typeof OffscreenCanvas === "function") {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(video, 0, 0, width, height);
      try {
        return await canvas.convertToBlob({ type: "image/png" });
      } catch {
        return null;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/png");
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(fileUrl);
  }
}

/** Builds the `{ kind, fileUrl, stillUrl }` pair for any of the three background sources. */
export async function themeBackgroundUrlsFromBlob(blob: Blob): Promise<ThemeBackgroundUrls> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const kind = classifyThemeBackgroundBytes(bytes);
  const fileUrl = URL.createObjectURL(blob);
  if (kind === "static") return { kind, fileUrl, stillUrl: undefined };
  if (kind === "animated-image") {
    const still = await makeStillFrame(blob);
    if (still === null) return { kind, fileUrl, stillUrl: null };
    return { kind, fileUrl, stillUrl: URL.createObjectURL(still) };
  }
  const poster = await makeVideoPoster(blob);
  if (poster === null) return { kind, fileUrl, stillUrl: null };
  return { kind, fileUrl, stillUrl: URL.createObjectURL(poster) };
}

async function bitmapToPngBlob(bitmap: ImageBitmap): Promise<Blob | null> {
  const scale = Math.min(1, MAX_STILL_DIMENSION / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);
    try {
      return await canvas.convertToBlob({ type: "image/png" });
    } catch {
      return null;
    }
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, width, height);
  return await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), "image/png");
  });
}

function isMp4(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

function isWebm(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return EBML_MAGIC.every((value, index) => bytes[index] === value);
}

function isGif(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  return (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

function pngHasAnimationControl(bytes: Uint8Array): boolean {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length =
      ((bytes[offset]! << 24) |
        (bytes[offset + 1]! << 16) |
        (bytes[offset + 2]! << 8) |
        bytes[offset + 3]!) >>>
      0;
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
    const next = offset + 12 + length;
    if (next <= offset) return false;
    offset = next;
  }
  return false;
}

function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function webpIsAnimated(bytes: Uint8Array): boolean {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(
      bytes[offset]!,
      bytes[offset + 1]!,
      bytes[offset + 2]!,
      bytes[offset + 3]!,
    );
    const size =
      (bytes[offset + 4]! |
        (bytes[offset + 5]! << 8) |
        (bytes[offset + 6]! << 16) |
        (bytes[offset + 7]! << 24)) >>>
      0;
    if (type === "VP8X") {
      if (offset + 8 >= bytes.length) return false;
      return (bytes[offset + 8]! & 0x02) !== 0;
    }
    const next = offset + 8 + size + (size & 1);
    if (next <= offset) return false;
    offset = next;
  }
  return false;
}
