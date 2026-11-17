export const LOGO_MAX_SIDE = 512;
export const LOGO_MAX_INPUT_BYTES = 5 * 1024 * 1024;
const LOGO_MAX_CHARS = 380_000; // under the server cap (400,000) with some room
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];

/** Scale down to fit a square of `max`, keeping the proportions; never scales up and never returns less than 1px. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export type LogoPrepareError = 'TYPE' | 'INPUT_TOO_LARGE' | 'UNREADABLE' | 'STILL_TOO_LARGE';

/**
 * Reads the chosen file, redraws it on a canvas at up to 512px and returns a PNG data URL (transparency is kept).
 * Redrawing also drops any metadata. If the PNG is still too big it is scaled down further. Browser only: it needs
 * Image and canvas, so it is covered by the browser check, not by unit tests (fitWithin is).
 */
export async function prepareLogoDataUrl(file: File): Promise<{ ok: true; dataUrl: string } | { ok: false; error: LogoPrepareError }> {
  if (!ACCEPTED.includes(file.type)) return { ok: false, error: 'TYPE' };
  if (file.size > LOGO_MAX_INPUT_BYTES) return { ok: false, error: 'INPUT_TOO_LARGE' };
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    for (const side of [LOGO_MAX_SIDE, 384, 256, 160]) {
      const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, side);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { ok: false, error: 'UNREADABLE' };
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl.length <= LOGO_MAX_CHARS) return { ok: true, dataUrl };
    }
    return { ok: false, error: 'STILL_TOO_LARGE' };
  } catch {
    return { ok: false, error: 'UNREADABLE' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
