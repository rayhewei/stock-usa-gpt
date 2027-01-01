import unittest
from unittest.mock import patch
from network import Transformer,CONFIGS,CONTEXT,loss,torch,np,calibrate,reference
from train import guard

class TestGPU(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(0)
        torch.set_num_threads(2)

    def test_future(self):
        x=torch.randn(2,CONTEXT,3,7)
        net=Transformer().eval()
        with torch.no_grad():
            before=net(x,True)
            x[:,64:]*=3
            after=net(x,True)
        torch.testing.assert_close(before[:,:64],after[:,:64])

    def test_missing_peer(self):
        x=torch.randn(2,CONTEXT,3,7)
        x[:,:,1:,-1]=0
        net=Transformer().eval()
        with torch.no_grad():
            before=net(x)
            x[:,:,1:,:6]+=20
            torch.testing.assert_close(net(x),before)

    def test_heads(self):
        for config in CONFIGS.values():
            net=Transformer(*config)
            x=torch.randn(2,CONTEXT,3,7)
            for pre in [True,False]:
                net.zero_grad()
                target=torch.ones(2,CONTEXT,dtype=torch.long) if pre else torch.eye(8)[4:6]
                error=loss(net,x,target,pre)
                error.backward()
                self.assertTrue(torch.isfinite(error))
                self.assertGreater(net.embed.weight.grad.norm().item(),0)
            p=reference.probabilities(net(x).detach().numpy())
            self.assertTrue(np.allclose(p[:,4:].sum(1),1))
            self.assertTrue((p>=0).all() and (p<=1).all())

    def test_gpu_guard(self):
        with patch('train.monitor',return_value=(84,5000,1)):
            with self.assertRaises(SystemExit):
                guard()
        with patch('train.monitor',return_value=(40,400,1)):
            with self.assertRaises(SystemExit):
                guard()

    def test_calibrate(self):
        temp,stats=calibrate(np.eye(8)[4:],np.zeros((4,8)))
        self.assertEqual(len(stats),3)
        self.assertTrue(np.isfinite(temp).all())

if __name__=='__main__':
    unittest.main()
