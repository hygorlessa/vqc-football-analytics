/**
 * P0.3 — Validate the exact browser upload contract before granting a GCS
 * resumable session. Never trust a claimed extension, MIME or file size
 * alone. This does not inspect actual file bytes; finalize/ffprobe must.
 */
import path from 'node:path';
import {z} from 'zod';

const typeByExt:Record<string,readonly string[]>={
  '.mp4':['video/mp4'],
  '.m4v':['video/x-m4v','video/mp4'],
  '.mov':['video/quicktime'],
  '.webm':['video/webm'],
  '.avi':['video/avi','video/x-msvideo'],
  '.mkv':['video/x-matroska']
};
const MAX_SIZE=20*1024*1024*1024; // Larger game film needs a separate signed upload policy.
const schema=z.object({
  gameId:z.string().trim().min(1).max(128),
  originalFilename:z.string().trim().min(5).max(512),
  mimeType:z.string().trim().min(1).max(100),
  sizeBytes:z.number().int().min(1).max(MAX_SIZE),
  teamId:z.string().trim().min(1).max(128).optional(),
  opponentId:z.string().trim().min(1).max(200).optional(),
  // Its independent strict FilmIngestContextSchema runs in the API boundary.
  filmIngestContext:z.unknown().optional()
}).strict();

export type InitiateUploadP03=z.infer<typeof schema>;
export function validateInitiateUploadP03(raw:unknown):
  {ok:true;data:InitiateUploadP03}|{ok:false;code:string}{
  const parsed=schema.safeParse(raw);
  if(!parsed.success)return {ok:false,code:'INVALID_UPLOAD_REQUEST'};
  const data=parsed.data;
  if(/[\\/\u0000-\u001f]/.test(data.originalFilename)||
     data.originalFilename==='.'||data.originalFilename==='..')
    return {ok:false,code:'INVALID_FILENAME'};
  const extension=path.extname(data.originalFilename).toLowerCase();
  if(!typeByExt[extension]||!typeByExt[extension].includes(data.mimeType.toLowerCase()))
    return {ok:false,code:'FILE_MIME_EXTENSION_MISMATCH'};
  return {ok:true,data};
}
export const MAX_RESUMABLE_UPLOAD_BYTES_P03=MAX_SIZE;
