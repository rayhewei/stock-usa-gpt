import unittest
from model import np,features,labels,init,model,probabilities,windows,L,replay

class Tests(unittest.TestCase):
    def setUp(self):
        self.b=np.tile([0,100,115,85,100,1000.],(60,1))
        self.b[:,0]=np.arange(60)+20241270

    def test_bounds(self):
        b=self.b
        b[6,2]=116
        y,d=labels(b)
        self.assertEqual(list(y[0]),[1,1,1,0,0,0,0,1])
        b[5,3]=84
        self.assertEqual(labels(b)[0][0,5],1)
        b[5,2]=116
        self.assertEqual(labels(b)[0][0,6],1)
        b[1,2]=120
        self.assertEqual(labels(b)[0][0,4],1)
        self.assertEqual(d[0,1],b[10,0])

    def test_future_invariance(self):
        b=self.b
        idx=np.array([L,L+1])
        p=init()
        original=model(p,windows(features(b),idx))
        b[L+2:,1:]*=5
        np.testing.assert_array_equal(original,model(p,windows(features(b),idx)))
        self.assertTrue(np.allclose(probabilities(original)[:,4:].sum(1),1))

    def test_gradients(self):
        x=np.random.default_rng(31).normal(size=(4,L,7))
        p={k:v.astype(float) for k,v in init().items()}
        for head in ['token','head']:
            y=np.eye(7)[[0,2,4,5]] if head=='token' else labels(self.b)[0][:4]
            g=model(p,x,y,head)
            def loss():
                z=model(p,x,head=head)
                if head=='token':
                    return np.mean(np.log(np.exp(z).sum(1))-(z*y).sum(1))
                a=probabilities(z)
                return -np.mean((y*np.log(a)).sum(1)+((1-y[:,:4])*np.log(1-a[:,:4])).sum(1))
            for name,grad in g.items():
                k=np.unravel_index(abs(grad).argmax(),grad.shape)
                p[name][k]+=1e-5
                high=loss()
                p[name][k]-=2e-5
                low=loss()
                p[name][k]+=1e-5
                self.assertAlmostEqual(grad[k],(high-low)/2e-5,places=6)

    def test_nonoverlap(self):
        p=np.tile([1,0,1,0,1,0,0,0],(20,1))
        self.assertEqual(replay(p,p,np.arange(20),np.array([19])),[[4,4],[2,2],[4,4]])

if __name__=='__main__':
    unittest.main()
