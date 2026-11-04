import fs from 'fs';
import { once } from 'events';
import type { Request, Response } from 'express';
import { CloudStorageService } from '../services/cloudStorageService';
import type { ClipRecord } from '../types/football';

/**
 * Local storage mode only (development): receives the browser's chunked upload and writes it under VQC_LOCAL_MEDIA_ROOT.
 * Speaks the subset of the GCS resumable protocol the uploader uses (PUT + Content-Range, 308 + Range, 200 when complete) and is
 * authenticated and owner-scoped like every other API route (the caller mounts it behind requireAuth). Answers 404 whenever local
 * storage mode is not enabled.
 */
export const LOCAL_UPLOAD_CHUNK_MAX_BYTES = 16 * 1024 * 1024;

export interface LocalUploadDeps {
  getClipWithAccessCheck: (
    ownerId: string,
    clipId: string
  ) => Promise<{ status: 'FOUND'; clip: ClipRecord } | { status: 'FORBIDDEN' } | { status: 'NOT_FOUND' }>;
}

export async function handleLocalUploadChunk(req: Request, res: Response, deps: LocalUploadDeps): Promise<unknown> {
  if (!CloudStorageService.isLocalStorageMode()) return res.status(404).json({ error: 'Local storage mode is not enabled.' });
  const uid = req.user!.uid;
  let target = '';
  let chunkStart = 0;
  try {
    const lookup = await deps.getClipWithAccessCheck(uid, req.params.clipId);
    if (lookup.status !== 'FOUND') return res.status(lookup.status === 'FORBIDDEN' ? 403 : 404).json({ error: 'Clip not found', errorCode: 'CLIP_NOT_FOUND' });
    const clip = lookup.clip;
    if (!CloudStorageService.isLocalMediaBucket(clip.storageBucket) || clip.uploadStatus !== 'PENDING') {
      return res.status(409).json({ error: 'This clip is not waiting for a local upload.', errorCode: 'LOCAL_UPLOAD_NOT_PENDING' });
    }
    const total = clip.sizeBytes;
    target = CloudStorageService.resolveLocalWritePath(clip.storageObjectPath);
    const persisted = fs.existsSync(target) ? fs.statSync(target).size : 0;
    const progress = (size: number) => {
      if (size > 0) res.setHeader('Range', `bytes=0-${size - 1}`);
      return res.status(308).end();
    };
    const header = String(req.headers['content-range'] || '');
    const probe = header.match(/^bytes \*\/(\d+)$/);
    if (probe) {
      if (Number(probe[1]) !== total) return res.status(400).json({ error: 'Declared size differs from the registered clip.', errorCode: 'LOCAL_UPLOAD_SIZE_MISMATCH' });
      return persisted >= total ? res.status(200).json({}) : progress(persisted);
    }
    const range = header.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    if (!range) return res.status(400).json({ error: 'A Content-Range header is required.', errorCode: 'LOCAL_UPLOAD_RANGE_REQUIRED' });
    const [start, end, declared] = [Number(range[1]), Number(range[2]), Number(range[3])];
    const expected = end - start + 1;
    if (declared !== total || end < start || end >= total || expected > LOCAL_UPLOAD_CHUNK_MAX_BYTES) {
      return res.status(400).json({ error: 'Invalid chunk range.', errorCode: 'LOCAL_UPLOAD_RANGE_INVALID' });
    }
    if (start !== persisted) return progress(persisted); // the client resumes from what is really on disk
    chunkStart = start;
    let written = 0;
    const output = fs.createWriteStream(target, { flags: start === 0 ? 'w' : 'r+', start });
    // Read the whole body even when it is wrong, so the client gets a clean 400 instead of a reset connection.
    let overflow = false;
    for await (const piece of req as AsyncIterable<Buffer>) {
      written += piece.length;
      if (written > expected) { overflow = true; continue; }
      if (!output.write(piece)) await once(output, 'drain');
    }
    await new Promise<void>((resolve, reject) => { output.once('error', reject); output.end(resolve); });
    if (overflow) throw new Error('CHUNK_LONGER_THAN_DECLARED');
    if (written !== expected) throw new Error('CHUNK_SHORTER_THAN_DECLARED');
    const size = start + written;
    return size >= total ? res.status(200).json({}) : progress(size);
  } catch (err: any) {
    if (target) { try { fs.truncateSync(target, chunkStart); } catch { /* best effort: the next probe reports what is on disk */ } }
    console.error(JSON.stringify({ event: 'LOCAL_UPLOAD_ERROR', errorType: err?.message || 'LOCAL_UPLOAD_ERROR' }));
    if (!res.headersSent) return res.status(400).json({ error: 'The chunk could not be stored.', errorCode: 'LOCAL_UPLOAD_CHUNK_FAILED' });
  }
}
