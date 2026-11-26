/**
 * Team logo: a small raster image stored on the team document as a data URL, so it works in every storage mode and needs
 * no bucket. Only PNG, JPEG and WebP are accepted: an SVG is a document that can carry script, and a data URL that merely
 * claims to be an image is checked against the real file signature, with a strict base64 round trip.
 */
export const TEAM_LOGO_MAX_CHARS = 400_000; // about 300 KB of image bytes

export type TeamLogoCheck = { ok: true; mime: 'image/png' | 'image/jpeg' | 'image/webp'; bytes: number } | { ok: false; reason: string };

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

const startsWith = (buf: Buffer, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

export function validateTeamLogoDataUrl(value: unknown): TeamLogoCheck {
  if (typeof value !== 'string' || value.length === 0) return { ok: false, reason: 'EMPTY' };
  if (value.length > TEAM_LOGO_MAX_CHARS) return { ok: false, reason: 'TOO_LARGE' };
  const match = DATA_URL.exec(value);
  if (!match) return { ok: false, reason: 'NOT_A_PNG_JPEG_OR_WEBP_DATA_URL' };
  const [, kind, base64] = match;
  if (base64.length % 4 !== 0) return { ok: false, reason: 'BAD_BASE64' };
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) return { ok: false, reason: 'BAD_BASE64' };
  const signatureOk =
    kind === 'png' ? startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : kind === 'jpeg' ? startsWith(bytes, [0xff, 0xd8, 0xff])
    : startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8);
  if (!signatureOk) return { ok: false, reason: 'SIGNATURE_DOES_NOT_MATCH' };
  return { ok: true, mime: `image/${kind}` as 'image/png' | 'image/jpeg' | 'image/webp', bytes: bytes.length };
}
