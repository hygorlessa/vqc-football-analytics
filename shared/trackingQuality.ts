export interface TrackBox {x:number;y:number;width:number;height:number}
export interface TrackProposal {
  id:string;box:TrackBox|null;
  /** Explicit rejection of THIS frame only. Never infer a whole-track rejection from an unspecified later failure. */
  humanRejected?:boolean;
}
export interface PersonObservation {id:string;box:TrackBox}
const area=(b:TrackBox)=>b.width*b.height;
function overlap(a:TrackBox,b:TrackBox){return Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));}
function valid(b:TrackBox){return [b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&b.x+b.width<=1.000001&&b.y+b.height<=1.000001;}

/** Same-frame independent detections support a proposal, never prove athlete identity or permit animation. */
export function reviewTrackingFrame(proposals:TrackProposal[],people:PersonObservation[]) {
  const supported=proposals.map(p=>{
    if(p.humanRejected)return {id:p.id,state:'HUMAN_REJECTED',reason:'EXPLICIT_HUMAN_TRACK_REJECTION',box:null,support:null};
    if(!p.box||!valid(p.box))return {id:p.id,state:'UNSUPPORTED',reason:'NO_VALID_TRACK_BOX',box:null,support:null};
    const contained=people.filter(q=>valid(q.box)&&overlap(p.box!,q.box)/area(q.box)>.6);
    // Unlike IoU alone, containment detects a huge rectangle swallowing several smaller people.
    if(contained.length>1)return {id:p.id,state:'AMBIGUOUS',reason:'MULTIPLE_PEOPLE_INSIDE_TRACK_BOX',box:null,support:null};
    const matches=people.filter(q=>valid(q.box)&&overlap(p.box!,q.box)/(area(p.box!)+area(q.box)-overlap(p.box!,q.box))>=.3);
    if(matches.length!==1)return {id:p.id,state:matches.length?'AMBIGUOUS':'UNSUPPORTED',reason:matches.length?'MULTIPLE_DETECTION_MATCHES':'NO_INDEPENDENT_PERSON_SUPPORT',box:null,support:null};
    return {id:p.id,state:'SUPPORTED_CANDIDATE',reason:'SINGLE_PERSON_SUPPORT_NOT_IDENTITY_PROOF',box:p.box,support:matches[0].id};
  });
  return supported.map(p=>p.support&&supported.filter(q=>q.support===p.support).length>1
    ?{...p,state:'AMBIGUOUS',reason:'MULTIPLE_TRACKS_CLAIM_SAME_PERSON',box:null,support:null,animationApproved:false as const}
    :{...p,animationApproved:false as const});
}
