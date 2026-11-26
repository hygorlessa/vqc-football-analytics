import {z} from 'zod';

/** Coordinates use one fixed field reference for the entire play; never recenter on the moving ball. */
const Point=z.object({id:z.string().min(1),side:z.enum(['OFFENSE','DEFENSE','BALL']),u:z.number().finite(),d:z.number().finite(),status:z.enum(['OBSERVED','OCCLUDED','UNCERTAIN']),
  /** How the ground position was obtained; never an observed foot unless GROUND_CONTACT_MANUAL. */
  basis:z.enum(['GROUND_CONTACT_MANUAL','ESTIMATED_FEET_FROM_TORSO_CLICK','ESTIMATED_FEET_FROM_BOX_BOTTOM','BALL_IMAGE_POINT_PROJECTED_TO_GROUND_PLANE']).optional(),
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
  // A video shows discrete frames: within half a frame (30 fps) of a replay frame, that frame's own observations are
  // what is on screen. Requiring a 1 microsecond match made the full formation appear almost never during playback.
  const near=b&&Math.abs(b.seconds-seconds)<Math.abs(seconds-a.seconds)?b:a;
  const exact=Math.abs(seconds-near.seconds)<=1/60+1e-6;
  const lerp=(p:typeof a.points[number],q:typeof a.points[number],t:number)=>{
    const {identity:_frameOnly,...rest}=p;  // a human confirmation at one frame is not evidence for the interpolated instant
    return {...rest,u:p.u+(q.u-p.u)*t,d:p.d+(q.d-p.d)*t};
  };
  let players:FieldReplay['frames'][number]['points']=[];
  if(exact)players=near.points.filter(p=>p.status==='OBSERVED');
  else if(b&&b.seconds-a.seconds<=maxGapSeconds&&a.cameraSegment===b.cameraSegment){
    const next=new Map(b.points.map(p=>[p.id,p]));
    const t=(seconds-a.seconds)/(b.seconds-a.seconds);
    players=a.points.flatMap(p=>{
      const q=next.get(p.id);
      if(p.side==='BALL'||!q||p.status!=='OBSERVED'||q.status!=='OBSERVED'||p.side!==q.side)return [];
      return [lerp(p,q,t)];
    });
  }
  // The ball is marked sparsely by design (one mark every few frames), so it is bracketed across frames,
  // within the same window and camera segment. Players are never bridged across a missing frame.
  const ballIn=(f:typeof a|undefined)=>f?.points.find(p=>p.side==='BALL'&&p.status==='OBSERVED');
  let i=lo-1,j=lo;
  while(i>=0&&!ballIn(r.frames[i])&&seconds-r.frames[i].seconds<=maxGapSeconds)i--;
  while(j<r.frames.length&&!ballIn(r.frames[j])&&r.frames[j].seconds-seconds<=maxGapSeconds)j++;
  const fa=r.frames[i],fb=r.frames[j],pa=ballIn(fa),pb=ballIn(fb);
  if(!players.some(p=>p.side==='BALL')&&fa&&fb&&pa&&pb&&fb.seconds-fa.seconds<=maxGapSeconds&&fa.cameraSegment===fb.cameraSegment)
    players.push(lerp(pa,pb,(seconds-fa.seconds)/(fb.seconds-fa.seconds)));
  return players;
}
