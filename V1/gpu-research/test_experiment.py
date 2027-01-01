import unittest
from experiment import GRID,make,torch

class Trial(unittest.TestCase):
    def test_future_and_shapes(self):
        torch.set_num_threads(2)
        torch.manual_seed(7)
        for name,(_,length,*_) in GRID.items():
            with self.subTest(model=name), torch.no_grad():
                model=make(name).eval()
                x=torch.randn(1,length,3,7)
                old=model(x,True)
                self.assertEqual(list(old.shape),[1,length,7])
                self.assertEqual(list(model(x).shape),[1,8])
                for split in (7, length//2+3,length-1):
                    alt=x.clone()
                    alt[:,split:]+=15
                    torch.testing.assert_close(old[:,:split],model(alt,True)[:,:split])
if __name__=='__main__':
    unittest.main()
