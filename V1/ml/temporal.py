"""V1-S4. Three independent sequence classifiers for A+, A-, B+, B-, C."""
from array import array
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F


class Recurrent(nn.Module):
    def __init__(self, cell):
        super().__init__()
        self.cell = cell(8, 16, batch_first=True)
        self.head = nn.Linear(16, 5)

    def forward(self, x):
        sequence, _ = self.cell(x)
        return self.head(sequence[:, -1])


class CausalCNN(nn.Module):
    def __init__(self):
        super().__init__()
        self.start = nn.Conv1d(8, 16, 1)
        # Four left-padded convolutions reach all 16 sessions.
        self.layers = nn.ModuleList(nn.Conv1d(16, 16, 2, dilation=d) for d in (1, 2, 4, 8))
        self.head = nn.Linear(16, 5)

    def encode(self, x):
        h = self.start(x.transpose(1, 2))
        for layer in self.layers:
            h = h + F.silu(layer(F.pad(h, (layer.dilation[0], 0))))
        return h

    def forward(self, x):
        return self.head(self.encode(x)[:, :, -1])


def _features(values):
    data = np.asarray(values, dtype=np.float32)
    if data.ndim != 3 or data.shape[1:] != (16, 8) or not np.isfinite(data).all():
        raise ValueError('S4 expects finite (N, 16, 8) features')
    return data


def fit_predict(x, y, query, seed=314, device='cpu', guard=None):
    """Train on completed labels only. Query batches arrive once, in origin order."""
    device = torch.device(device)
    x = _features(x)
    y = np.asarray(y, dtype=np.float32)
    if not len(x) or y.shape != (len(x), 5) or not np.all((y == 0) | (y == 1)):
        raise ValueError('S4 expects one nonempty five-head binary target per training row')
    checked = None

    def poll():
        nonlocal checked
        if guard is not None and (checked is None or time.monotonic() - checked >= 10):
            guard()
            checked = time.monotonic()

    poll()
    # Initialize on CPU and shuffle with a private generator. Inference is deterministic.
    rng = torch.Generator().manual_seed(seed)
    with torch.random.fork_rng(devices=[]):
        torch.random.default_generator.manual_seed(seed)
        models = {'S4-lstm': Recurrent(nn.LSTM), 'S4-gru': Recurrent(nn.GRU), 'S4-tcn': CausalCNN()}

    # Estimate all input scales and priors from training data only.
    mu = x.mean(axis=(0, 1), dtype=np.float64).astype(np.float32)
    scale = np.maximum(x.std(axis=(0, 1), dtype=np.float64).astype(np.float32), 1e-6)
    positives = torch.from_numpy(y.sum(0))
    log_odds = torch.log((positives + 1) / (len(y) - positives + 1))

    def tensor(batch):
        z = np.clip((batch - mu) / scale, -8, 8)
        return torch.from_numpy(np.ascontiguousarray(z)).to(device)

    threads = torch.get_num_threads()
    try:
        if threads > 3:
            torch.set_num_threads(3)
        features = tensor(x)
        targets = torch.tensor(y, device=device)
        for model in models.values():
            with torch.no_grad():
                model.head.bias.copy_(log_odds)
            model.to(device)
        # The three disjoint parameter sets share batches and optimizer settings.
        params = [p for model in models.values() for p in model.parameters()]
        opt = torch.optim.AdamW(params, lr=0.004, weight_decay=0.005)
        steps = (len(y) + 511) // 512
        epochs = max(3, min(30, (100 + steps - 1) // steps))
        for _ in range(epochs):
            order = torch.randperm(len(y), generator=rng).to(device)
            for ids in order.split(512):
                poll()
                xb, yb = features[ids], targets[ids]
                opt.zero_grad(set_to_none=True)
                for model in models.values():
                    F.binary_cross_entropy_with_logits(model(xb), yb).backward()
                    nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
        for model in models.values():
            model.eval()
        # Grow only the output buffers. Avoid concatenating a second 3 x M x 5 copy.
        output = {key: array('f') for key in models}
        with torch.inference_mode():
            for values in query:
                batch = _features(values)
                for start in range(0, len(batch), 8192):
                    poll()
                    chunk = tensor(batch[start:start + 8192])
                    for key, model in models.items():
                        p = torch.sigmoid(model(chunk)).cpu().numpy()
                        if not np.isfinite(p).all():
                            raise ArithmeticError(f'{key} produced invalid probabilities')
                        output[key].frombytes(p.tobytes())
        return {key: np.frombuffer(buf, np.float32).reshape(-1, 5) for key, buf in output.items()}
    finally:
        if threads > 3:
            torch.set_num_threads(threads)
