import {z} from 'zod';

/** Coordinates use one fixed field reference for the entire play; never recenter on the moving ball. */
const Point=z.object({id:z.string().min(1),side:z.enum(['OFFENSE','DEFENSE','BALL']),u:z.number().finite(),d:z.number().finite(),status:z.enum(['OBSERVED','OCCLUDED','UNCERTAIN']),
  /** How the ground position was obtained; never an observed foot unless GROUND_CONTACT_MANUAL. */
  basis:z.enum(['GROUND_CONTACT_MANUAL','ESTIMATED_FEET_FROM_TORSO_CLICK','ESTIMATED_FEET_FROM_BOX_BOTTOM']).optional(),
  /** Identity evidence at this frame only; says nothing about neighbouring frames. */
  identity:z.enum(['HUMAN_CONFIRMED_AT_THIS_FRAME','CANDIDATE_BRIDGED_BETWEEN_HUMAN_CONFIRMATIONS','CANDIDATE_TRACKED_FROM_HUMAN_SEED']).optional()}).strict();
export const FieldReplaySchema=z.object({
  version:z.literal(1),snapId:z.string().min(1),analysisRunId:z.string().min(1),evidenceVersion:z.number().int().positive(),
  coordinates:z.literal('FIXED_FIELD_YARDS_FROM_SNAP_BALL'),
  source:z.enum(['HUMAN_REVIEWED','TRACKER_CANDIDATE']),
  frames:z.array(z.object({seconds:z.number().finite().nonnegative(),frameSha256:z.string().regex(/^[a-f0-9]{64}$/i),
    cameraSegment:z.string().min(1),calibrationId:z.string().min(1),
    points:z.array(Point).max(23)}).strict()).min(1).max(20000)
}).strict().superRefine((r,ctx)=>{
  r.frames.forEach((f,i)=>{
    if(i&&f.seconds<=r.frames[i-1].seconds)ctx.addIssue({code:'custom',message:'Frame times must increase'});
    if(new Set(f.points.map(p=>p.id)).size!==f.points.length)ctx.addIssue({code:'custom',message:'Duplicate track IDs'});
  });
});
export type FieldReplay=z.infer<typeof FieldReplaySchema>;
export function replayAt(r:FieldReplay,seconds:number,maxGapSeconds=0.2):FieldReplay['frames'][number]['points'] {
  // Binary search: sampling remains cheap for long sequences and backward seeks.
  let lo=0,hi=r.frames.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(r.frames[mid].seconds<=seconds)lo=mid+1;else hi=mid;}
  const a=r.frames[lo-1],b=r.frames[lo];
  if(!a)return [];
  if(Math.abs(seconds-a.seconds)<1e-6)return a.points.filter(p=>p.status==='OBSERVED');
  if(!b||b.seconds-a.seconds>maxGapSeconds||a.cameraSegment!==b.cameraSegment)return [];
  const next=new Map(b.points.map(p=>[p.id,p]));
  const t=(seconds-a.seconds)/(b.seconds-a.seconds);
  return a.points.flatMap(p=>{
    const q=next.get(p.id);
    if(!q||p.status!=='OBSERVED'||q.status!=='OBSERVED'||p.side!==q.side)return [];
    const {identity:_frameOnly,...rest}=p;  // a human confirmation at one frame is not evidence for the interpolated instant
    return [{...rest,u:p.u+(q.u-p.u)*t,d:p.d+(q.d-p.d)*t}];
  });
}
