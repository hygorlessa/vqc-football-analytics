import importlib.util
import pathlib
import unittest
import numpy as np

spec=importlib.util.spec_from_file_location('seeded_person_tracking',pathlib.Path(__file__).resolve().parents[1]/'scripts/seeded_person_tracking.py')
tracker=importlib.util.module_from_spec(spec);spec.loader.exec_module(tracker)


class SeededTrackingTests(unittest.TestCase):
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
