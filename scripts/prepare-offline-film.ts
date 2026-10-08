/** Offline clip -> temporal evidence bundle, without any platform/API upload.
 * Usage: --video /path/authorized.mp4 --out /path/evidence --snap-at 2.5[,9.2]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const SAMPLES = [
  [-1.5,'PRE_SNAP'],[-.75,'MOTION'],[-.25,'FINAL_ALIGNMENT'],[0,'SNAP'],[.125,'INITIAL_KEYS'],[.25,'FIRST_STEP'],
  [.5,'SAFETY_ROTATION'],[.75,'ROUTE_STEM'],[1,'CONCEPT'],[1.5,'QB_DECISION'],[2,'DELIVERY'],[3,'FINISH']
] as const;
function flag(key: string): string | null { const i = process.argv.indexOf(`--${key}`); return i >= 0 ? process.argv[i+1] || null : null; }
function hash(file: string): string { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
export function prepareFilm(video: string, out: string, moments: number[]) {
  const source = path.resolve(video);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error('Expected an existing local video file');
  if (!/\.(mp4|mov|mkv|webm)$/i.test(source)) throw new Error('Unsupported video extension');
  if (!moments.length || moments.length > 200 || moments.some((n) => !Number.isFinite(n) || n < 0)) throw new Error('Provide valid snap moments');
  const probe = JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=width,height,codec_type,r_frame_rate','-of','json',source],{ encoding:'utf8',timeout:20000 }));
  const duration = Number(probe.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0 || !probe.streams?.some((s: any) => s.codec_type === 'video')) throw new Error('No valid video stream');
  const videoStream = probe.streams.find((s: any) => s.codec_type === 'video');
  const [fpsNumerator, fpsDenominator] = String(videoStream.r_frame_rate || '30/1').split('/').map(Number);
  const fps = fpsNumerator > 0 && fpsDenominator > 0 ? fpsNumerator / fpsDenominator : 30;
  const lastAvailableFrame = Math.max(0, duration - Math.max(0.15, 1.5/fps));
  const results: object[] = [];
  fs.mkdirSync(out,{ recursive:true });
  moments.forEach((snapAt, index) => {
    if (snapAt >= duration) throw new Error(`Snap ${snapAt}s exceeds duration ${duration}s`);
    const dir = path.join(out, `snap_${String(index+1).padStart(3,'0')}`); fs.mkdirSync(dir,{recursive:true});
    const seen = new Set<number>(); const frames: object[] = [];
    for (let i = 0; i < SAMPLES.length; i++) {
      const [offset, phase] = SAMPLES[i];
      const ts = Math.max(0,Math.min(lastAvailableFrame,Math.round((snapAt+offset)*1000)/1000));
      if (seen.has(ts)) continue; seen.add(ts);
      const target = path.join(dir,`frame_${String(i+1).padStart(2,'0')}_${phase}.jpg`);
      execFileSync('ffmpeg',['-v','error','-nostdin','-y','-ss',String(ts),'-i',source,'-frames:v','1','-q:v','2',target],{timeout:30000});
      if (!fs.existsSync(target) || fs.statSync(target).size === 0) throw new Error(`Failed extraction at ${ts}s`);
      frames.push({ phase, requestedOffsetFromSnapSeconds: offset, actualOffsetFromSnapSeconds: Number((ts-snapAt).toFixed(3)), clamped: Math.abs(ts - (snapAt+offset)) > 0.002, timestampSeconds: ts, image: path.relative(out,target), sha256: hash(target) });
    }
    results.push({ snapIndex:index+1,snapMomentSeconds:snapAt,frames, reviewChecklist:[
      'Count eligible receivers at snap', 'Observe motion and alignment', 'Locate ball and blockers',
      'Check post-snap coverage before labels', 'Record ambiguity/occlusion', 'Do not infer from prior film' ] });
  });
  const bundle = { version:'7.2.1', sourceName: path.basename(source), sourceSha256: hash(source),
    durationSeconds: duration, fpsNote:'Frames are temporal samples, not continuous tracking', snaps:results,
    evidenceOnly:true, classificationStatus:'NOT_ANALYZED', rawMediaRights:'User-provided local footage; not redistributed' };
  const target = path.join(out,'evidence-manifest.json'); fs.writeFileSync(target,JSON.stringify(bundle,null,2)); return target;
}
if (process.argv[1]?.includes('prepare-offline-film')) {
  try {
    const input=flag('video'), output=flag('out'), moments=(flag('snap-at')||'').split(',').filter(Boolean).map(Number);
    if (!input || !output) throw new Error('Required: --video FILE --out FOLDER --snap-at 2.5[,9]');
    console.log(prepareFilm(input, output, moments));
  } catch (e) { console.error(e); process.exitCode=1; }
}
