import unittest
import numpy as np
from range_model import bins,fit,avg
from ticker_replay import measure

class Causality(unittest.TestCase):
    def test_trailing(self):
        np.testing.assert_allclose(avg(np.arange(6),3),[0,0,1,2,3,4])
        bars=np.tile([20260101,10,11,9,10,100],(100,1)).astype(float)
        initial=bins(bars)
        bars[61:,1:5]*=2
        np.testing.assert_array_equal(bins(bars)[:61],initial[:61])
        self.assertFalse(np.array_equal(bins(bars)[61:],initial[61:]))
    def test_train(self):
        x=np.zeros((100,2),int)
        y=np.zeros((100,8));y[:,7]=1
        expected=fit(x,y,np.arange(80))
        y[80:]=1
        for a,b in zip(expected,fit(x,y,np.arange(80))):
            np.testing.assert_array_equal(a,b)
            np.testing.assert_allclose(b[:,4:].sum(1),1)
    def test_strict(self):
        wins=np.ones(20,int);wins[0]=0
        r=np.arange(20)<10
        self.assertFalse(measure(wins,r)['both'])
        wins[-1]=0
        self.assertFalse(measure(wins,r)['above90'])
        self.assertFalse(measure(wins,np.arange(20)<4)['enough'])
if __name__=='__main__':unittest.main()
