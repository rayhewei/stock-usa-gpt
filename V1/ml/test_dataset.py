import unittest,json,tempfile
from pathlib import Path
from dataset import features,labels,split,sequences,np,bars
from score import replay,selected

class TestInput(unittest.TestCase):
    def setUp(self):
        self.b=np.tile([0,100,110,90,100,1000],(149,1)).astype(float)
        self.b[:,0]=np.r_[20240101+np.arange(70),20250101+np.arange(40),20260101+np.arange(39)]

    def test_strict_exclusive_and_maturity(self):
        b=self.b
        b[5,2:4]=111,89
        b[10,2:4]=115,85
        np.testing.assert_array_equal(labels(b)[0],np.zeros(5))
        b[5,2:4]=115.01,84.99
        np.testing.assert_array_equal(labels(b)[0],np.ones(5))
        self.assertTrue(np.all(np.isnan(labels(b)[-5:])))
        self.assertTrue(np.isnan(labels(b)[-10,2]))
        self.assertEqual(labels(b)[-10,4],0)
        b[5,2:4]=110,90
        b[6,2]=116
        np.testing.assert_array_equal(labels(b)[0],[0,0,1,0,0])

    def test_eligibility_uses_only_the_last_bar_and_rejects_stale_snapshots(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            b=self.b.copy()
            b[-1,0]=20260210
            for close,volume,allowed in [(3,100001,False),(4,100000,False),(4,0,False),(3.001,100001,True)]:
                b[-1,4:6]=[close,volume]
                b.tofile(root/'bars.bin')
                meta=dict(day='2026-02-10',minimumClose=3,minimumVolume=100000,
                          included=[['XYZ',len(b)]],closes={'XYZ':close},volumes={'XYZ':volume})
                (root/'input.json').write_text(json.dumps(meta))
                if allowed:
                    symbol,raw=next(bars(root))
                    self.assertEqual((symbol,raw[0,5]),('XYZ',1000))
                    del raw
                else:
                    with self.assertRaises(ValueError):list(bars(root))
            del meta['minimumVolume']
            (root/'input.json').write_text(json.dumps(meta))
            with self.assertRaises(ValueError):list(bars(root))

    def test_splits_and_no_future_features(self):
        train,val,test=split(self.b)
        self.assertEqual((train[-1],val[0],val[-1],test[0]),(59,70,99,110))
        x=features(self.b)
        np.testing.assert_equal(sequences(x,np.array([84]))[0],x[69:85,:8])
        self.b[85:,1:5]*=1.7
        np.testing.assert_equal(x[:85],features(self.b)[:85])

    def test_overlap_and_side(self):
        p=np.tile([.8,.7,.2,.6,.4],(20,1))
        np.testing.assert_equal(selected(p)[0],[1,0,0,1,1])
        y=labels(self.b[-20:])
        self.assertEqual(replay(p,y),[[0,3],[0,0],[0,0],[0,1],[0,3]])
        p[:,1]=.8
        self.assertFalse(selected(p)[:,0:2].any())

if __name__=='__main__':
    unittest.main()
