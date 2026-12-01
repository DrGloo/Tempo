/** Caps still-frame canvas size so large wallpapers do not keep a full-resolution decode. */
const MAX_STILL_DIMENSION = 2048;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/**
 * Object URLs for a theme background. `stillUrl` is `undefined` for a static image and `null`
 * when the image is animated but a still frame could not be made.
 */
export type ThemeBackgroundUrls = {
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
  if (playing) return urls.fileUrl;
  if (urls.stillUrl === undefined) return urls.fileUrl;
  return urls.stillUrl;
}

export function isAnimatedImageBytes(bytes: Uint8Array): boolean {
  if (isGif(bytes)) return true;
  if (isPng(bytes)) return pngHasAnimationControl(bytes);
  if (isWebp(bytes)) return webpIsAnimated(bytes);
  return false;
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
  } finally {
    bitmap.close();
  }
}

/** Builds the `{ fileUrl, stillUrl }` pair for any of the three background sources. */
export async function themeBackgroundUrlsFromBlob(blob: Blob): Promise<ThemeBackgroundUrls> {
  const animated = await isAnimatedImage(blob).catch(() => false);
  const fileUrl = URL.createObjectURL(blob);
  if (!animated) return { fileUrl, stillUrl: undefined };
  const still = await makeStillFrame(blob);
  if (still === null) return { fileUrl, stillUrl: null };
  return { fileUrl, stillUrl: URL.createObjectURL(still) };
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
