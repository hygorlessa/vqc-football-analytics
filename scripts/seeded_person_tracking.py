"""Local candidate tracking from immutable human seeds. No model download or tactical writes."""
import cv2
import numpy as np

GRASS_HUE_MIN=40


def row_state(row):return row.get('trackingState',row.get('state'))


def pixel_box(box, width, height):
    return np.array([box['x']*width, box['y']*height, box['width']*width, box['height']*height], dtype=float)


def normalized(box, width, height):
    x,y,w,h=box
    return dict(x=float(x/width),y=float(y/height),width=float(w/width),height=float(h/height))


def clipped(box, width, height):
    x,y,w,h=box
    if not np.isfinite(box).all() or w<4 or h<4:return None
    x0,y0=max(0,x),max(0,y);x1,y1=min(width,x+w),min(height,y+h)
    return np.array([x0,y0,x1-x0,y1-y0]) if x1-x0>=4 and y1-y0>=4 else None


def center(box):return box[:2]+box[2:]/2


def project(matrix,point):
    p=np.asarray(matrix,float)@np.r_[point,1.]
    return p[:2]/p[2] if np.isfinite(p).all() and abs(p[2])>1e-9 else None


def camera_prediction(box,old_index,index,width,height,camera_maps,field_velocity,clip=True):
    if not camera_maps or old_index not in camera_maps or index not in camera_maps:return None
    point=project(camera_maps[old_index],center(box)/np.array([width,height]))
    if point is None:return None
    if field_velocity is not None:point=point+field_velocity*abs(index-old_index)
    try:inv=np.linalg.inv(camera_maps[index])
    except np.linalg.LinAlgError:return None
    predicted=project(inv,point)
    if predicted is None:return None
    # Estimate zoom at the last center once, not by repeatedly enclosing rotated rectangles.
    transform=inv@camera_maps[old_index]
    c=center(box)/np.array([width,height]);a=project(transform,c)
    b=project(transform,c+np.array([box[2]/width,0]));d=project(transform,c+np.array([0,box[3]/height]))
    if any(v is None for v in [a,b,d]):return None
    size=np.array([np.linalg.norm((b-a)*[width,height]),np.linalg.norm((d-a)*[width,height])])
    result=np.r_[predicted*[width,height]-size/2,size]
    return clipped(result,width,height) if clip else result


def iou(a,b):
    inter=np.maximum(0,np.minimum(a[:2]+a[2:],b[:2]+b[2:])-np.maximum(a[:2],b[:2])).prod()
    return float(inter/(a[2:].prod()+b[2:].prod()-inter)) if inter else 0.


def foreground(image,box):
    h,w=image.shape[:2];mask=np.zeros((h,w),np.uint8);x,y,bw,bh=box
    x0,y0=max(0,int(x+.15*bw)),max(0,int(y+.08*bh));x1,y1=min(w,int(x+.85*bw)),min(h,int(y+.88*bh))
    mask[y0:y1,x0:x1]=255
    hsv=cv2.cvtColor(image,cv2.COLOR_BGR2HSV)
    # Turf sits at OpenCV hue ~41-60; maize/yellow uniforms sit at ~28-40 and must not be erased as grass (D05 measurement).
    green=cv2.inRange(hsv,np.array([GRASS_HUE_MIN,35,25]),np.array([95,255,255]))
    mask[green>0]=0
    return mask


def appearance(image,box):
    hsv=cv2.cvtColor(image,cv2.COLOR_BGR2HSV);mask=foreground(image,box)
    if cv2.countNonZero(mask)<12:return None
    hist=cv2.calcHist([hsv],[0,1],mask,[18,8],[0,180,0,256]);cv2.normalize(hist,hist,1,0,cv2.NORM_L1)
    return hist


def features(image,gray,box):
    return cv2.goodFeaturesToTrack(gray,60,.015,3,mask=foreground(image,box),blockSize=3)


def initial_features(image,gray,box,point):
    if point is None:return features(image,gray,box)
    height,width=image.shape[:2];mask=foreground(image,box)
    support=np.zeros_like(mask)
    # The coach's torso click selects the athlete, rather than nearby painted field numbers inside a broad box.
    cv2.ellipse(support,(int(point['x']*width),int(point['y']*height)),
                (max(5,int(box[2]*.35)),max(5,int(box[3]*.22))),0,0,360,255,-1)
    mask=cv2.bitwise_and(mask,support)
    return cv2.goodFeaturesToTrack(gray,60,.015,3,mask=mask,blockSize=3)


def advance_similarity_box(box, source, target, width, height):
    """Persistent feature similarity, without recursively growing axis-aligned corner envelopes."""
    if len(source)<5:return None,None
    M,inliers=cv2.estimateAffinePartial2D(source,target,method=cv2.RANSAC,ransacReprojThreshold=2,maxIters=1000,confidence=.99)
    if M is None or inliers is None:return None,None
    keep=inliers.ravel().astype(bool)
    if keep.sum()<5 or keep.mean()<.6:return None,None
    scale=float(np.hypot(M[0,0],M[1,0]))
    if not .85<scale<1.18:return None,None
    c=M[:,:2]@center(box)+M[:,2];size=box[2:]*scale
    next_box=clipped(np.r_[c-size/2,size],width,height)
    return next_box,target[keep].reshape(-1,1,2) if next_box is not None else None


def scale_drifted(ratio,others,low=.4,high=2.5):
    """Flow boxes compound scale inside piles. `ratio` is area/last-anchored-area; real camera zoom scales every
    track, so compare with the median of the other tracks. Fewer than 3 others: no zoom estimate, no guard."""
    return len(others)>=3 and not low<ratio/float(np.median(others))<high


def correction_overlaps_flow(flow,observation,minimum=.2):
    """A detector may refine a continuous visual track, not move it to a neighbour with no overlap."""
    return flow is None or iou(flow,observation)>=minimum


def unique_mutual_matches(costs,margin=.07):
    """One person per track; ambiguous appearance/geometry ties remain unassigned."""
    costs=np.asarray(costs,float)
    if costs.ndim!=2 or not costs.shape[0] or not costs.shape[1]:return {}
    def best(values):
        ids=np.argsort(values);ids=[int(i) for i in ids if np.isfinite(values[i])]
        return ids[0] if ids and (len(ids)==1 or values[ids[1]]-values[ids[0]]>=margin) else None
    rows=[best(row) for row in costs];cols=[best(col) for col in costs.T]
    return {i:j for i,j in enumerate(rows) if j is not None and cols[j]==i}


def deduplicate_person_observations(observations):
    """Group nested crop fragments as duplicate hypotheses; keep raw inputs separately for audit."""
    groups=[]
    for obs in sorted(observations,key=lambda o:o['score'],reverse=True):
        duplicate=None
        for i,old in enumerate(groups):
            a,b=obs['box'],old['box'];small=min(a[2:].prod(),b[2:].prod())
            inter=iou(a,b)*(a[2:].prod()+b[2:].prod())/(1+iou(a,b))
            ratio=small/max(a[2:].prod(),b[2:].prod())
            distance=np.linalg.norm(center(a)-center(b))/max(np.linalg.norm(a[2:]),np.linalg.norm(b[2:]))
            if inter/small>.85 and ratio>.25 and distance<.35:duplicate=i;break
        if duplicate is None:groups.append(obs)
        else:
            old=groups[duplicate]
            # Prefer the full-body observation when confidence is comparable.
            if obs['box'][2:].prod()>old['box'][2:].prod() and obs['score']>=old['score']-.15:groups[duplicate]=obs
    return groups


def contact_conflicts(predictions,observations,assignments):
    """A flow-only proposal cannot silently share a person already owned by a different track."""
    claims={}
    for ti,box in enumerate(predictions):
        if ti in assignments:di=assignments[ti]
        elif box is not None and observations:
            scores=[iou(box,obs['box']) for obs in observations];di=int(np.argmax(scores))
            if scores[di]<.3:continue
        else:continue
        claims.setdefault(di,[]).append(ti)
    rejected=set()
    for di,tracks in claims.items():
        if len(tracks)<2:continue
        # A coarse detector covering two distinct athletes must not erase either flow track.
        converged=set()
        for pos,ti in enumerate(tracks):
            for tj in tracks[pos+1:]:
                a=observations[assignments[ti]]['box'] if ti in assignments else predictions[ti]
                b=observations[assignments[tj]]['box'] if tj in assignments else predictions[tj]
                if a is None or b is None:continue
                relative=float(np.linalg.norm(center(a)-center(b))/max(4,min(np.linalg.norm(a[2:]),np.linalg.norm(b[2:]))))
                if iou(a,b)>.55 and relative<.25:converged.update([ti,tj])
        owners=[ti for ti in converged if assignments.get(ti)==di]
        rejected.update(ti for ti in converged if not owners or ti not in owners)
    return rejected


def recovery_age(index,state):
    """Recent continuous image evidence remains useful even when a detector has been missing for longer."""
    return abs(index-state['last_box_index'])


def guard_ambiguous_recoveries(assignments,predictions,costs,unresolved_disputes=None,observations=None):
    """A point-estimate cost advantage cannot resolve two lost IDs with plausible support for one person."""
    guarded=assignments.copy();ambiguous={ti:set(peers) for ti,peers in (unresolved_disputes or {}).items()};costs=np.asarray(costs,float)
    for ti,di in assignments.items():
        if predictions[ti] is not None:continue
        if observations is not None:
            box=observations[di]['box'];x,y,w,h=box
            owners=[tj for tj,prediction in enumerate(predictions) if tj!=ti and prediction is not None and
                    (iou(box,prediction)>.3 or (x<center(prediction)[0]<x+w and y<center(prediction)[1]<y+h))]
            # A newly recovered ID cannot displace an already continuous visual track.
            if owners:guarded.pop(ti,None);continue
        rivals=[tj for tj in range(len(predictions)) if tj!=ti and predictions[tj] is None and np.isfinite(costs[tj,di])]
        if not rivals:continue
        for owner in [ti]+rivals:
            ambiguous.setdefault(owner,set()).update(t for t in [ti]+rivals if t!=owner)
    for ti in ambiguous:guarded.pop(ti,None)
    return guarded,ambiguous


def loss_diagnosis(last_box,expected,observations,width,height):
    """Candidate causes only. Missing detections never prove physical absence or occlusion."""
    if expected is None:return 'NO_VALID_CAMERA_OR_MOTION_PREDICTION'
    x,y,w,h=last_box
    near_edge=min(x,y,width-x-w,height-y-h)<.02*min(width,height)
    cx,cy=center(expected)
    if near_edge and (cx<0 or cx>width or cy<0 or cy>height):return 'POSSIBLE_IMAGE_EXIT_AFTER_BOUNDARY_APPROACH'
    if observations and any(iou(expected,o['box'])>.3 for o in observations):return 'POSSIBLE_OCCLUSION_OR_AMBIGUOUS_PERSON_SUPPORT'
    return 'VISUAL_FEATURE_LOSS_WITHOUT_CONFIRMED_ABSENCE'


def match_ground_anchors(image,expected_boxes,states,anchors,width,height):
    """Use independent human ground positions without assuming that their local IDs equal track IDs."""
    costs=np.full((len(states),len(anchors)),np.inf);rois={}
    for ti,(box,state) in enumerate(zip(expected_boxes,states)):
        if box is None:continue
        foot=box[:2]+box[2:]*[.5,1.];diag=max(8,float(np.linalg.norm(box[2:])))
        for ai,anchor in enumerate(anchors):
            point=np.array([anchor['image']['x']*width,anchor['image']['y']*height])
            distance=float(np.linalg.norm(foot-point)/diag)
            if distance>1.:continue
            roi=clipped(np.r_[point-box[2:]*[.5,1.],box[2:]],width,height)
            if roi is None:continue
            hist=appearance(image,roi)
            if hist is None or state['hist'] is None:continue
            color=float(cv2.compareHist(state['hist'],hist,cv2.HISTCMP_BHATTACHARYYA))
            if color>.5:continue
            costs[ti,ai]=.65*distance+.35*color;rois[ti,ai]=roi
    matches=unique_mutual_matches(costs,margin=.08)
    return {ti:(rois[ti,ai],anchors[ai]) for ti,ai in matches.items()}


def ui_overlay_top(image,top=.86):
    """Screen-recording player controls: a dark bottom band. Returns its first pixel row, or None. Nothing there is field evidence."""
    h=image.shape[0];band=cv2.cvtColor(image[int(top*h):],cv2.COLOR_BGR2GRAY)
    return int(top*h) if float((band<40).mean())>.2 else None


def track_direction(images,indices,seeds,detection_frames,report=None,camera_maps=None,ground_anchors=None):
    height,width=images[0].shape[:2];gray={i:cv2.cvtColor(images[i],cv2.COLOR_BGR2GRAY) for i in indices}
    seed_index=indices[0];states=[];output={s['trackId']:[] for s in seeds}
    for seed in seeds:
        box=pixel_box(seed['box'],width,height)
        states.append(dict(box=box,features=initial_features(images[seed_index],gray[seed_index],box,seed.get('initialPoint')),hist=appearance(images[seed_index],box),last_support=seed_index,last_box_index=seed_index,velocity=np.zeros(2),field_velocity=None,
                           stable_box=box.copy(),stable_index=seed_index,stable_velocity=np.zeros(2),stable_field_velocity=None))
        output[seed['trackId']].append(dict(frameIndex=seed_index,state='HUMAN_SEED',box=seed['box'].copy(),reason='IMMUTABLE_HUMAN_INITIALIZATION',identityApprovedAtThisFrame=True))
    identity_disputes={}
    for slot,index in enumerate(indices[1:],1):
        previous=indices[slot-1];predictions=[];flow_points=[]
        for state in states:
            p=state['features'];box=None;next_points=None
            if p is not None and len(p)>=5:
                q,ok,_=cv2.calcOpticalFlowPyrLK(gray[previous],gray[index],p,None,winSize=(21,21),maxLevel=3)
                if q is not None:
                    back,ok2,_=cv2.calcOpticalFlowPyrLK(gray[index],gray[previous],q,None,winSize=(21,21),maxLevel=3)
                    if back is not None:
                        valid=ok.ravel().astype(bool)&ok2.ravel().astype(bool)&(np.linalg.norm(p-back,axis=2).ravel()<1.25)
                        box,next_points=advance_similarity_box(state['box'],p.reshape(-1,2)[valid],q.reshape(-1,2)[valid],width,height)
            predictions.append(box);flow_points.append(next_points)
        overlay=ui_overlay_top(images[index])
        if overlay is not None:
            for ti,box in enumerate(predictions):
                if box is not None and center(box)[1]>=overlay:predictions[ti]=flow_points[ti]=None
        ratios={ti:float(box[2:].prod()/states[ti]['stable_box'][2:].prod()) for ti,box in enumerate(predictions) if box is not None}
        for ti,ratio in ratios.items():
            if scale_drifted(ratio,[r for tj,r in ratios.items() if tj!=ti]):predictions[ti]=flow_points[ti]=None
        detections=detection_frames.get(index)
        observations=[]
        if detections is not None:
            for det in detections:
                box=clipped(pixel_box(det['box'],width,height),width,height)
                if box is not None and not (overlay is not None and center(box)[1]>=overlay):observations.append(dict(box=box,hist=appearance(images[index],box),score=det['score']))
            observations=deduplicate_person_observations(observations)
        costs=np.full((len(states),len(observations)),np.inf)
        for ti,state in enumerate(states):
            gap=recovery_age(index,state)
            # A missing detector hit must not erase a still-continuous feature track.
            # Only a LOST track has a bounded automatic recovery window.
            recovery_window=45 if camera_maps and state['field_velocity'] is not None else 15
            if gap>recovery_window and predictions[ti] is None:continue
            expected=predictions[ti]
            if expected is None:
                expected=camera_prediction(state['box'],state['last_box_index'],index,width,height,camera_maps,state['field_velocity'])
                if expected is None:expected=state['box'].copy();expected[:2]+=state['velocity']*abs(index-state['last_box_index'])
            diag=max(8,float(np.linalg.norm(expected[2:])))
            for di,obs in enumerate(observations):
                dist=float(np.linalg.norm(center(expected)-center(obs['box']))/diag);ratio=obs['box'][2:].prod()/expected[2:].prod()
                limit=1.2 if predictions[ti] is None and camera_maps else .8
                if dist>limit or not .4<ratio<2.25 or not correction_overlaps_flow(predictions[ti],obs['box']):continue
                if state['hist'] is None or obs['hist'] is None:continue
                color=float(cv2.compareHist(state['hist'],obs['hist'],cv2.HISTCMP_BHATTACHARYYA))
                if color>.5:continue
                # A detection containing the centers of multiple reliable proposals may merge athletes.
                containing=0
                x,y,w,h=obs['box']
                for candidate in predictions:
                    if candidate is not None:
                        cx,cy=center(candidate)
                        if x<cx<x+w and y<cy<y+h:containing+=1
                if containing>1:continue
                costs[ti,di]=.35*(1-iou(expected,obs['box']))+.35*dist+.3*color
        assignments=unique_mutual_matches(costs)
        assignments,identity_disputes=guard_ambiguous_recoveries(assignments,predictions,costs,identity_disputes,observations)
        ambiguous_recoveries=identity_disputes
        conflicts=contact_conflicts(predictions,observations,assignments) if detections is not None else set()
        ground_matches={}
        if ground_anchors and index in ground_anchors:
            expected=[]
            for ti,state in enumerate(states):
                box=predictions[ti]
                if box is None:box=camera_prediction(state['stable_box'],state['stable_index'],index,width,height,camera_maps,state['stable_field_velocity'])
                expected.append(box)
            ground_matches=match_ground_anchors(images[index],expected,states,ground_anchors[index],width,height)
            # A human position without an explicit track-ID decision cannot settle this identity dispute.
            ground_matches={ti:match for ti,match in ground_matches.items() if ti not in ambiguous_recoveries}
        for ti,(seed,state) in enumerate(zip(seeds,states)):
            box=predictions[ti];pts=flow_points[ti];reason='PERSISTENT_FOREGROUND_FLOW';status='FLOW_CANDIDATE'
            ground_contact=None
            if ti in conflicts and ti not in ground_matches:
                # Preserve the observed proposal as a flagged hypothesis; do not contaminate the recovery anchor.
                output[seed['trackId']].append(dict(frameIndex=index,state='CONTACT_CONFLICT_CANDIDATE',
                    box=normalized(box,width,height) if box is not None else None,
                    reason='PERSON_CLAIM_CONFLICT_RECOVER_FROM_LAST_CONSISTENT_ANCHOR',identityApprovedAtThisFrame=False))
                state['box']=state['stable_box'].copy();state['last_box_index']=state['stable_index'];state['last_support']=state['stable_index']
                state['velocity']=state['stable_velocity'].copy();state['field_velocity']=None if state['stable_field_velocity'] is None else state['stable_field_velocity'].copy()
                state['features']=None
                continue
            if ti in ground_matches:
                box,anchor=ground_matches[ti];ground_contact=dict(image=anchor['image'].copy(),sourceLocalMarkerId=anchor['id'])
                pts=features(images[index],gray[index],box);state['last_support']=index
                status='HUMAN_POSITION_ASSOCIATION_CANDIDATE';reason='HUMAN_GROUND_POSITION_WITH_UNVERIFIED_TRACK_ID_ASSOCIATION'
            elif ti in assignments:
                obs=observations[assignments[ti]];recovery=box is None
                # Detector corrects the visual ROI; original seed and appearance anchor stay immutable.
                box=obs['box'];pts=features(images[index],gray[index],box);state['last_support']=index
                status='RECOVERY_CANDIDATE' if recovery else 'DETECTOR_SUPPORTED_CANDIDATE';reason='MUTUAL_UNIQUE_APPEARANCE_GEOMETRY_MATCH_NOT_IDENTITY_PROOF'
            elif detections is not None and box is not None:reason='FLOW_WITHOUT_UNIQUE_DETECTION_MATCH'
            gap=abs(index-state['last_support'])
            if box is not None:
                elapsed=max(1,abs(index-state['last_box_index']))
                if camera_maps and index in camera_maps and state['last_box_index'] in camera_maps:
                    old=project(camera_maps[state['last_box_index']],center(state['box'])/[width,height])
                    new=project(camera_maps[index],center(box)/[width,height])
                    if old is not None and new is not None:
                        velocity=(new-old)/elapsed
                        state['field_velocity']=velocity if state['field_velocity'] is None else .7*state['field_velocity']+.3*velocity
                state['velocity']=(center(box)-center(state['box']))/elapsed;state['box']=box;state['last_box_index']=index
                if ti in assignments or ti in ground_matches:
                    state['stable_box']=box.copy();state['stable_index']=index;state['stable_velocity']=state['velocity'].copy()
                    state['stable_field_velocity']=None if state['field_velocity'] is None else state['field_velocity'].copy()
            state['features']=pts
            if box is None:
                expected=camera_prediction(state['box'],state['last_box_index'],index,width,height,camera_maps,state['field_velocity'],clip=False)
                if expected is None:
                    expected=state['box'].copy();expected[:2]+=state['velocity']*recovery_age(index,state)
                reason=loss_diagnosis(state['box'],expected,observations,width,height)
                if ti in ambiguous_recoveries:reason='MULTIPLE_LOST_TRACKS_MATCH_SAME_PERSON_OBSERVATION'
                result=dict(frameIndex=index,state='UNRESOLVED',box=None,reason=reason,
                            framesSinceLastVisualObservation=recovery_age(index,state),
                            framesSinceLastIndependentSupport=abs(index-state['last_support']),identityApprovedAtThisFrame=False)
                if ti in ambiguous_recoveries:result['competingTrackIds']=[seeds[tj]['trackId'] for tj in sorted(ambiguous_recoveries[ti])]
            else:
                if gap>15:
                    status='FLOW_CANDIDATE_WITHOUT_RECENT_DETECTOR_SUPPORT'
                    reason='CONTINUOUS_FEATURES_PRESERVED_REQUIRES_REVIEW'
                result=dict(frameIndex=index,state=status,box=normalized(box,width,height),reason=reason,identityApprovedAtThisFrame=False)
                if ground_contact is not None:result['humanGroundContact']=ground_contact
            output[seed['trackId']].append(result)
        if report and slot%30==0:report(index,slot)
    return output


def dispute_groups(tracks,width,height):
    """Group IDs linked by competingTrackIds. Reporting only: resolving a group needs independent identity evidence."""
    parent={t['trackId']:t['trackId'] for t in tracks}
    def find(x):
        while parent[x]!=x:parent[x]=parent[parent[x]];x=parent[x]
        return x
    rows={t['trackId']:t['points'] for t in tracks}
    for tid,points in rows.items():
        for row in points:
            for other in row.get('competingTrackIds') or []:
                if other in parent:parent[find(other)]=find(tid)
    members={}
    for tid in rows:members.setdefault(find(tid),[]).append(tid)
    groups=[]
    for ids in members.values():
        frames=[r['frameIndex'] for i in ids for r in rows[i] if r.get('competingTrackIds')]
        if not frames:continue
        def last_box(i):
            seen=[r for r in rows[i] if r['box'] is not None and r['frameIndex']<min(frames)+1]
            return seen[-1] if seen else None
        separation=None
        for n,a in enumerate(sorted(ids)):
            for b in sorted(ids)[n+1:]:
                f=min((last_box(a) or {'frameIndex':-1})['frameIndex'],(last_box(b) or {'frameIndex':-1})['frameIndex'])
                ra,rb=(rows[a][f],rows[b][f]) if f>=0 else (None,None)
                if ra and rb and ra['box'] and rb['box']:
                    pa,pb=pixel_box(ra['box'],width,height),pixel_box(rb['box'],width,height)
                    s=float(np.linalg.norm(center(pa)-center(pb))/max(4,min(np.linalg.norm(pa[2:]),np.linalg.norm(pb[2:]))))
                    separation=s if separation is None else min(separation,s)
        groups.append(dict(trackIds=sorted(ids),firstFrame=min(frames),lastFrame=max(frames),
            minPairSeparationBoxDiagonals=separation,status='UNRESOLVED_NO_INDEPENDENT_IDENTITY_EVIDENCE'))
    return sorted(groups,key=lambda g:g['firstFrame'])


def backfill_visual_gaps(images,tracks,max_gap_frames=12):
    """Return separate patches from actual backward image flow; never interpolate or mutate raw tracks."""
    if not images:return []
    if len({t['trackId'] for t in tracks})!=len(tracks):raise ValueError('Duplicate track IDs')
    for track in tracks:
        if len(track['points'])!=len(images) or any(row.get('frameIndex',i)!=i for i,row in enumerate(track['points'])):
            raise ValueError('Backward recovery requires complete ordered frame-indexed observations')
    height,width=images[0].shape[:2];gray={};patches=[]
    def get_gray(i):
        if i not in gray:gray[i]=cv2.cvtColor(images[i],cv2.COLOR_BGR2GRAY)
        return gray[i]
    supported={'HUMAN_SEED','HUMAN_POSITION_ASSOCIATION_CANDIDATE','DETECTOR_SUPPORTED_CANDIDATE','RECOVERY_CANDIDATE'}
    for track in tracks:
        rows=track['points'];i=1
        while i<len(rows)-1:
            if rows[i]['box'] is not None:i+=1;continue
            start=i
            while i<len(rows) and rows[i]['box'] is None:i+=1
            end=i
            if end>=len(rows) or end-start>max_gap_frames:continue
            before,after=rows[start-1],rows[end]
            if before['box'] is None or row_state(before)=='CONTACT_CONFLICT_CANDIDATE' or row_state(after) not in supported:continue
            if any(row_state(r) not in {'UNRESOLVED','LOST','ABSTAINED'} for r in rows[start:end]):continue
            if any(r.get('reason')=='MULTIPLE_LOST_TRACKS_MATCH_SAME_PERSON_OBSERVATION' for r in rows[start:end]):continue
            previous_support=max((j for j in range(start) if row_state(rows[j]) in supported),default=-100)
            if start-1-previous_support>15:continue
            target=pixel_box(after['box'],width,height);seed_hist=appearance(images[end],target)
            p=features(images[end],get_gray(end),target);proposed=[];failed=False
            for idx in range(end-1,start-2,-1):
                if p is None or len(p)<5:failed=True;break
                q,ok,_=cv2.calcOpticalFlowPyrLK(get_gray(idx+1),get_gray(idx),p,None,winSize=(21,21),maxLevel=3)
                if q is None:failed=True;break
                back,ok2,_=cv2.calcOpticalFlowPyrLK(get_gray(idx),get_gray(idx+1),q,None,winSize=(21,21),maxLevel=3)
                if back is None:failed=True;break
                valid=ok.ravel().astype(bool)&ok2.ravel().astype(bool)&(np.linalg.norm(p-back,axis=2).ravel()<1.25)
                target,p=advance_similarity_box(target,p.reshape(-1,2)[valid],q.reshape(-1,2)[valid],width,height)
                if target is None:failed=True;break
                hist=appearance(images[idx],target)
                if seed_hist is None or hist is None or cv2.compareHist(seed_hist,hist,cv2.HISTCMP_BHATTACHARYYA)>.4:failed=True;break
                # Matching endpoints cannot justify sharing a visible person during the gap.
                other_boxes=[t['points'][idx]['box'] for t in tracks if t['trackId']!=track['trackId']]
                if any(b is not None and iou(target,pixel_box(b,width,height))>.55 for b in other_boxes):failed=True;break
                proposed.append((idx,target.copy()))
            if failed:continue
            original=pixel_box(before['box'],width,height)
            endpoint_iou=iou(original,target)
            endpoint_distance=float(np.linalg.norm(center(original)-center(target))/max(8,np.linalg.norm(original[2:])))
            if endpoint_iou<.5 or endpoint_distance>.2:continue
            # Reject a bridge whose backward endpoint fits another existing ID just as well.
            competitors=[t['points'][start-1]['box'] for t in tracks if t['trackId']!=track['trackId']]
            if any(b is not None and iou(target,pixel_box(b,width,height))>=endpoint_iou-.1 for b in competitors):continue
            for idx,box in proposed:
                if idx<start:continue
                patches.append(dict(trackId=track['trackId'],frameIndex=idx,box=normalized(box,width,height),
                    state='BACKWARD_IMAGE_FLOW_CANDIDATE',fromObservedFrame=start-1,toObservedFrame=end,
                    backwardEndpointIoU=endpoint_iou,backwardEndpointDistance=endpoint_distance,
                    reason='PIXEL_FLOW_BIDIRECTIONAL_ENDPOINT_CHECK_NOT_IDENTITY_PROOF',identityApprovedAtThisFrame=False))
    return patches
