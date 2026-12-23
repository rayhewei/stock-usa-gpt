import unittest
import numpy as np
import torch
from model import raster,labels,sample,Net

class Tests(unittest.TestCase):
    def test_chart(self):
        x=torch.tensor([[[1.,3.,.5,2.,4.],[2.,3.,1.,1.,2.]]*5])
        im=raster(x)
        self.assertEqual(tuple(im.shape),(1,3,40,30))
        self.assertTrue(im[0,0,:,:3].any() and im[0,1,:,3:6].any())
        self.assertFalse(im[0,1,:,:3].any())
        self.assertTrue(im[0,2,39].all())
        self.assertTrue(torch.equal(im,raster(x*2)))
        for kind in ['cnn','vit']:
            self.assertEqual(Net(kind,10)(raster(x,False,True))[0].shape,(1,5))

    def test_strict(self):
        d=np.ones((11,6))*100
        d[5,2]=111
        d[6,3]=84
        self.assertEqual(labels(d,np.array([0])).tolist(),[[0,0,0,1,0]])
        d[5,2]=116
        self.assertEqual(labels(d,np.array([0])).tolist(),[[1,0,1,1,1]])

    def test_no_crossing(self):
        d=np.zeros((600,6))
        d[:,0]=np.tile(np.repeat([20230101,20240101,20260101],100),2)
        for i,idx in enumerate(sample(d,np.array([300,600]),128)):
            self.assertTrue(np.all(idx%100>=59) and np.all(idx%100<90))
            self.assertTrue(np.all((idx%300)//100==i))

if __name__=='__main__':
    unittest.main()
