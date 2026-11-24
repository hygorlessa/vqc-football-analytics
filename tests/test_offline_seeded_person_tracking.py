import importlib.util
import pathlib
import unittest
import numpy as np

spec=importlib.util.spec_from_file_location('seeded_person_tracking',pathlib.Path(__file__).resolve().parents[1]/'scripts/seeded_person_tracking.py')
tracker=importlib.util.module_from_spec(spec);spec.loader.exec_module(tracker)


class SeededTrackingTests(unittest.TestCase):
    def test_detector_cannot_move_a_continuous_track_to_a_non_overlapping_neighbour(self):
        flow=np.array([100.,100.,40.,100.])
        self.assertTrue(tracker.correction_overlaps_flow(flow,np.array([106.,96.,40.,104.])))  # refinement
        self.assertFalse(tracker.correction_overlaps_flow(flow,np.array([150.,150.,40.,100.])))  # neighbour
        self.assertTrue(tracker.correction_overlaps_flow(None,np.array([150.,150.,40.,100.])))  # lost track: recovery allowed

    def test_player_controls_band_is_detected_and_field_is_not(self):
        field=np.full((100,160,3),(40,120,40),np.uint8)
        self.assertIsNone(tracker.ui_overlay_top(field))
        bar=field.copy();bar[88:]=10
        self.assertEqual(tracker.ui_overlay_top(bar),86)

    def test_dispute_groups_merge_linked_ids_and_report_separation(self):
        def row(i,box,peers=()):return dict(frameIndex=i,box=box,competingTrackIds=list(peers))
        b=lambda x:dict(x=x,y=.5,width=.02,height=.05)
        tracks=[dict(trackId='A',points=[row(0,b(.50)),row(1,None,['B'])]),
                dict(trackId='B',points=[row(0,b(.51)),row(1,None,['A'])]),
                dict(trackId='C',points=[row(0,b(.90)),row(1,b(.90))]),
                dict(trackId='D',points=[row(0,b(.10)),row(1,None,['E'])]),
                dict(trackId='E',points=[row(0,b(.80)),row(1,None,['D'])])]
        groups=tracker.dispute_groups(tracks,1000,1000)
        self.assertEqual([g['trackIds'] for g in groups],[['A','B'],['D','E']])  # undisputed C is not a group
        self.assertLess(groups[0]['minPairSeparationBoxDiagonals'],.5)  # overlapping: not separable by geometry
        self.assertGreater(groups[1]['minPairSeparationBoxDiagonals'],5)
        self.assertEqual(groups[0]['status'],'UNRESOLVED_NO_INDEPENDENT_IDENTITY_EVIDENCE')

    def test_flow_scale_drift_is_rejected_but_ordinary_zoom_is_kept(self):
        still=[1.,1.05,.95]
        self.assertTrue(tracker.scale_drifted(4.,still))  # pile envelope
        self.assertTrue(tracker.scale_drifted(.25,still))
        self.assertFalse(tracker.scale_drifted(1.6,still))  # ordinary growth
        zoomed=[2.2,2.4,2.1,2.3]  # a replay zoom scales every track: the same 2.3x is not drift
        self.assertFalse(tracker.scale_drifted(2.3,zoomed))
        self.assertTrue(tracker.scale_drifted(8.,zoomed))
        self.assertFalse(tracker.scale_drifted(8.,[1.,1.]))  # no zoom estimate with <3 other tracks: no guard

    def test_foreground_keeps_yellow_uniform_and_still_masks_turf(self):
        import cv2
        hsv=np.zeros((100,100,3),np.uint8);hsv[:]=(48,160,140)  # turf
        hsv[30:70,40:60]=(30,200,220)  # maize/yellow uniform
        image=cv2.cvtColor(hsv,cv2.COLOR_HSV2BGR)
        mask=tracker.foreground(image,np.array([30.,20.,40.,60.]))
        self.assertGreater(cv2.countNonZero(mask[30:70,40:60]),300)
        turf_only=tracker.foreground(image[:,:30].copy(),np.array([2.,20.,26.,60.]))
        self.assertEqual(cv2.countNonZero(turf_only),0)

    def test_recovered_id_cannot_steal_a_person_from_continuous_flow(self):
        flow=np.array([20.,20.,20.,60.]);observations=[{'box':np.array([18.,18.,24.,65.])}]
        guarded,disputes=tracker.guard_ambiguous_recoveries({0:0},[None,flow],[[.1],[.5]],observations=observations)
        self.assertEqual(guarded,{})
        self.assertEqual(disputes,{})
        self.assertEqual(tracker.contact_conflicts([None,flow],observations,guarded),set())

    def test_recovery_cost_advantage_cannot_resolve_two_lost_ids(self):
        original={0:0}
        guarded,ambiguous=tracker.guard_ambiguous_recoveries(original,[None,None],[[.1],[.6]])
        self.assertEqual(guarded,{})
        self.assertEqual(ambiguous,{0:{1},1:{0}})
        self.assertEqual(original,{0:0})
        # Expiring the rival's recovery window is not new evidence about identity.
        guarded,later=tracker.guard_ambiguous_recoveries(original,[None,None],[[.1],[np.inf]],ambiguous)
        self.assertEqual(guarded,{})
        self.assertEqual(later,ambiguous)
        self.assertIsNot(later[0],ambiguous[0])

    def test_recovery_with_no_plausible_competitor_still_works(self):
        self.assertEqual(tracker.guard_ambiguous_recoveries({0:0},[None,None],[[.1],[np.inf]]),({0:0},{}))
        box=np.array([20.,20.,20.,60.])
        self.assertEqual(tracker.guard_ambiguous_recoveries({0:0,1:1},[box,box],[[.1,.6],[.6,.1]]),({0:0,1:1},{}))

    def test_backward_bridge_uses_pixels_and_preserves_original_gap(self):
        rng=np.random.default_rng(11);patch=rng.integers(0,256,(80,40,1),dtype=np.uint8)
        patch=np.concatenate([patch,patch,np.full_like(patch,240)],axis=2)
        images=[];rows=[]
        for i in range(10):
            im=np.full((200,320,3),(40,120,40),np.uint8);im[60:140,50+2*i:90+2*i]=patch;images.append(im)
            rows.append({'frameIndex':i,'state':'HUMAN_SEED' if i==0 else 'DETECTOR_SUPPORTED_CANDIDATE','box':{'x':(50+2*i)/320,'y':.3,'width':.125,'height':.4}})
        for i in [5,6,7]:rows[i]={'frameIndex':i,'state':'UNRESOLVED','box':None}
        tracks=[{'trackId':'one','points':rows}]
        result=tracker.backfill_visual_gaps(images,tracks)
        self.assertEqual(sorted(p['frameIndex'] for p in result),[5,6,7])
        self.assertTrue(all(p['identityApprovedAtThisFrame'] is False for p in result))
        self.assertTrue(all(rows[i]['box'] is None for i in [5,6,7]))
        for p in result:self.assertAlmostEqual(p['box']['x'],(50+2*p['frameIndex'])/320,delta=.01)
        rows[6]['reason']='MULTIPLE_LOST_TRACKS_MATCH_SAME_PERSON_OBSERVATION'
        self.assertEqual(tracker.backfill_visual_gaps(images,tracks),[])
        rows[6].pop('reason')
        images[6]=np.full((200,320,3),(40,120,40),np.uint8)
        self.assertEqual(tracker.backfill_visual_gaps(images,tracks),[])

    def test_backward_bridge_does_not_choose_between_matching_ids(self):
        rng=np.random.default_rng(13);im=rng.integers(0,256,(160,160,3),dtype=np.uint8);images=[im.copy() for _ in range(5)]
        box={'x':.2,'y':.2,'width':.3,'height':.5}
        a=[{'box':box.copy(),'state':'DETECTOR_SUPPORTED_CANDIDATE'} for _ in images];a[2]={'box':None,'state':'UNRESOLVED'}
        b=[{'box':box.copy(),'state':'DETECTOR_SUPPORTED_CANDIDATE'} for _ in images]
        self.assertEqual(tracker.backfill_visual_gaps(images,[{'trackId':'a','points':a},{'trackId':'b','points':b}]),[])

    def test_recovery_clock_uses_last_visual_evidence_not_old_detector_support(self):
        state={'last_box_index':310,'last_support':168}
        self.assertEqual(tracker.recovery_age(311,state),1)
        self.assertEqual(tracker.recovery_age(300,state),10)

    def test_backward_bridge_rejects_sparse_or_reordered_evidence(self):
        im=np.zeros((100,100,3),np.uint8)
        for rows in [[{'frameIndex':0,'box':None}], [{'frameIndex':1,'box':None},{'frameIndex':0,'box':None}]]:
            with self.assertRaises(ValueError):
                tracker.backfill_visual_gaps([im,im],[{'trackId':'a','points':rows}])

    def test_backward_bridge_rejects_another_person_inside_the_gap(self):
        rng=np.random.default_rng(14);im=rng.integers(0,256,(160,160,3),dtype=np.uint8);images=[im.copy() for _ in range(5)]
        box={'x':.2,'y':.2,'width':.3,'height':.5}
        a=[{'box':box.copy(),'state':'DETECTOR_SUPPORTED_CANDIDATE'} for _ in images];a[2]={'box':None,'state':'UNRESOLVED'}
        b=[{'box':None,'state':'UNRESOLVED'} for _ in images];b[2]={'box':box.copy(),'state':'DETECTOR_SUPPORTED_CANDIDATE'}
        self.assertEqual(len(tracker.backfill_visual_gaps(images,[{'trackId':'a','points':a}])),1)
        self.assertEqual(tracker.backfill_visual_gaps(images,[{'trackId':'a','points':a},{'trackId':'b','points':b}]),[])

    def test_person_reappears_after_brief_occlusion_despite_old_detector_hit(self):
        rng=np.random.default_rng(9);patch=rng.integers(0,256,(80,40,1),dtype=np.uint8)
        patch=np.concatenate([patch,patch,np.full_like(patch,240)],axis=2)
        images=[]
        for i in range(29):
            image=np.full((200,320,3),(40,120,40),np.uint8)
            if i!=26:image[60:140,50+i*2:90+i*2]=patch
            images.append(image)
        box={'x':50/320,'y':60/200,'width':40/320,'height':80/200}
        seed={'trackId':'one','box':box,'initialPoint':{'x':70/320,'y':80/200}}
        detections={27:[{'box':{**box,'x':104/320},'score':.9}]}
        rows=tracker.track_direction(images,list(range(29)),[seed],detections)['one']
        self.assertIsNone(rows[26]['box'])
        self.assertEqual(rows[27]['state'],'RECOVERY_CANDIDATE')
        self.assertAlmostEqual(rows[27]['box']['x'],104/320)
        self.assertFalse(rows[27]['identityApprovedAtThisFrame'])
        self.assertEqual(rows[0]['box'],box)

    def test_two_lost_tracks_do_not_reclaim_one_person_or_clear_with_position_only(self):
        rng=np.random.default_rng(17);patch=rng.integers(0,256,(80,40,1),dtype=np.uint8)
        patch=np.concatenate([patch,patch,np.full_like(patch,240)],axis=2);images=[]
        for i in range(29):
            im=np.full((200,320,3),(40,120,40),np.uint8)
            if i!=26:
                for x in [50+2*i,100+2*i]:im[60:140,x:x+40]=patch
            images.append(im)
        box={'x':50/320,'y':.3,'width':.125,'height':.4}
        seeds=[{'trackId':'a','box':box},{'trackId':'b','box':{**box,'x':100/320}}]
        detections={27:[{'score':.9,'box':{**box,'x':104/320}}],28:[{'score':.9,'box':{**box,'x':106/320}}]}
        anchors={28:[{'id':'unlinked-position','image':{'x':126/320,'y':.7}}]}
        rows=tracker.track_direction(images,list(range(29)),seeds,detections,ground_anchors=anchors)
        for tid,peer in [('a','b'),('b','a')]:
            self.assertEqual(rows[tid][0]['state'],'HUMAN_SEED')
            for i in [27,28]:
                self.assertIsNone(rows[tid][i]['box'])
                self.assertEqual(rows[tid][i]['reason'],'MULTIPLE_LOST_TRACKS_MATCH_SAME_PERSON_OBSERVATION')
                self.assertEqual(rows[tid][i]['competingTrackIds'],[peer])

    def test_detector_merge_does_not_reject_two_distinct_athletes(self):
        a=np.array([20.,20.,20.,60.]);b=np.array([35.,20.,20.,60.])
        detector={'box':np.array([15.,15.,50.,70.])}
        self.assertEqual(tracker.contact_conflicts([a,b],[detector],{}),set())

    def test_loss_cause_is_candidate_and_preserves_unknown_visibility(self):
        box=np.array([90.,20.,10.,30.]);outside=np.array([105.,20.,10.,30.])
        self.assertEqual(tracker.loss_diagnosis(box,outside,[],100,100),'POSSIBLE_IMAGE_EXIT_AFTER_BOUNDARY_APPROACH')
        inside=np.array([30.,20.,10.,30.])
        self.assertEqual(tracker.loss_diagnosis(inside,inside,[{'box':inside}],100,100),'POSSIBLE_OCCLUSION_OR_AMBIGUOUS_PERSON_SUPPORT')
        self.assertEqual(tracker.loss_diagnosis(inside,inside,[],100,100),'VISUAL_FEATURE_LOSS_WITHOUT_CONFIRMED_ABSENCE')

    def test_human_ground_positions_constrain_geometry_without_assuming_marker_identity(self):
        image=np.full((200,320,3),(40,120,40),np.uint8);image[60:140,50:90]=(0,0,240)
        box=np.array([50.,60.,40.,80.]);before=box.copy()
        states=[{'hist':tracker.appearance(image,box)}]
        marker={'id':'UNRELATED_LOCAL_MARKER','image':{'x':70/320,'y':140/200}}
        matches=tracker.match_ground_anchors(image,[box],states,[marker],320,200)
        self.assertEqual(set(matches),{0})
        self.assertEqual(matches[0][1]['id'],'UNRELATED_LOCAL_MARKER')
        np.testing.assert_array_equal(matches[0][0],box)
        np.testing.assert_array_equal(box,before)
        # Two equally plausible local markers must not force an identity association.
        self.assertEqual(tracker.match_ground_anchors(image,[box],states,[marker,{**marker,'id':'OTHER'}],320,200),{})

    def test_crop_fragments_do_not_create_two_independent_people(self):
        full={'box':np.array([20.,20.,20.,60.]),'score':.9}
        fragment={'box':np.array([22.,35.,16.,30.]),'score':.8}
        other={'box':np.array([70.,20.,20.,60.]),'score':.85}
        result=tracker.deduplicate_person_observations([fragment,full,other])
        self.assertEqual(len(result),2)
        np.testing.assert_array_equal(result[0]['box'],full['box'])

    def test_contact_has_one_owner_and_never_silently_shares_a_person(self):
        box=np.array([20.,20.,20.,60.]);other=np.array([70.,20.,20.,60.])
        observations=[{'box':box},{'box':other}]
        self.assertEqual(tracker.contact_conflicts([box,box],observations,{0:0}),{1})
        self.assertEqual(tracker.contact_conflicts([None,box],observations,{0:0}),{1})
        self.assertEqual(tracker.contact_conflicts([box,box],observations,{}),{0,1})
        self.assertEqual(tracker.contact_conflicts([box,other],observations,{0:0,1:1}),set())

    def test_camera_prediction_handles_pan_zoom_without_changing_the_seed(self):
        box=np.array([50.,50.,100.,80.]);before=box.copy()
        maps={0:np.eye(3),2:np.array([[.5,0,-.1],[0,.5,-.2],[0,0,1]])}
        predicted=tracker.camera_prediction(box,0,2,640,480,maps,None)
        np.testing.assert_allclose(predicted,[228,292,200,160],atol=1e-8)
        np.testing.assert_array_equal(box,before)
        self.assertIsNone(tracker.camera_prediction(box,0,2,640,480,{0:np.eye(3),2:np.zeros((3,3))},None))

    def test_mutual_assignment_does_not_merge_or_break_ties(self):
        self.assertEqual(tracker.unique_mutual_matches([[.1,.12],[.12,.1]]),{})
        self.assertEqual(tracker.unique_mutual_matches([[.1,.6],[.6,.11]]),{0:0,1:1})
        self.assertEqual(tracker.unique_mutual_matches([[.1],[.1]]),{})

    def test_repeated_rotations_preserve_box_area(self):
        box=np.array([200.,150.,40.,80.]);area=box[2:].prod()
        for _ in range(100):
            c=tracker.center(box);points=np.array([c+[-10,-20],c+[10,-20],c+[-10,20],c+[10,20],c+[0,0],c+[5,10]],np.float32)
            theta=.02;rotation=np.array([[np.cos(theta),-np.sin(theta)],[np.sin(theta),np.cos(theta)]])
            target=(points-c)@rotation.T+c
            box,features=tracker.advance_similarity_box(box,points,target.astype(np.float32),640,480)
            self.assertIsNotNone(box);self.assertIsNotNone(features)
        self.assertLess(abs(box[2:].prod()/area-1),.001)

    def test_correct_seed_is_immutable_and_loss_is_not_frozen_geometry(self):
        images=[np.zeros((100,100,3),np.uint8) for _ in range(2)]
        seed={'trackId':'one','box':{'x':.2,'y':.2,'width':.2,'height':.4}}
        before=seed['box'].copy()
        rows=tracker.track_direction(images,[0,1],[seed],{})['one']
        self.assertEqual(rows[0]['state'],'HUMAN_SEED');self.assertEqual(rows[0]['box'],before)
        self.assertEqual(rows[1]['state'],'UNRESOLVED');self.assertIsNone(rows[1]['box'])
        self.assertEqual(seed['box'],before)

    def test_detector_miss_does_not_erase_continuous_moving_foreground(self):
        images=[]
        rng=np.random.default_rng(5)
        patch=rng.integers(0,256,(80,40,1),dtype=np.uint8)
        patch=np.concatenate([patch,patch,np.full_like(patch,240)],axis=2)
        for i in range(25):
            image=np.full((200,320,3),(40,120,40),np.uint8)
            image[60:140,50+i*2:90+i*2]=patch
            images.append(image)
        seed={'trackId':'one','box':{'x':50/320,'y':60/200,'width':40/320,'height':80/200},'initialPoint':{'x':70/320,'y':80/200}}
        rows=tracker.track_direction(images,list(range(25)),[seed],{})['one']
        self.assertEqual(rows[-1]['state'],'FLOW_CANDIDATE_WITHOUT_RECENT_DETECTOR_SUPPORT')
        self.assertAlmostEqual(rows[-1]['box']['x'],98/320,delta=.01)
        self.assertEqual(rows[0]['box'],seed['box'])
        self.assertFalse(rows[-1]['identityApprovedAtThisFrame'])


if __name__=='__main__':unittest.main()
