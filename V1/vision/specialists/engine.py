"""CPU-only paper experiments on the frozen V1-I candle images."""
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

os.environ["CUDA_VISIBLE_DEVICES"] = ""
for name in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[name] = "2"

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

VISION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(VISION))
from model import HEADS, Net, labels, raster, sample, validate_screen


CHOICES = {
    "I1": ("geom10", "geom20", "geom40", "geom60"),
    "I2": ("cnn10", "cnn20", "cnn20ma", "cnn40"),
    "I3": ("vit10", "vit20", "vit20ma", "vit40"),
    "I4": ("near32", "near64", "near128", "near256"),
    "I5": ("twin5x20", "twin5x60", "twin10x40", "twin20x60"),
    "I6": ("edge10", "edge20", "edge40", "edge60"),
}
BATCH = 128


def validate(request):
    if not isinstance(request, dict) or set(request) != {"day", "seed", "jobs"}:
        raise ValueError("Expected day, seed and jobs")
    day, seed, jobs = request["day"], request["seed"], request["jobs"]
    if not isinstance(day, str) or date.fromisoformat(day).isoformat() != day:
        raise ValueError("Expected ISO date")
    if type(seed) is not int or not 0 <= seed < 2**63:
        raise ValueError("Invalid seed")
    if not isinstance(jobs, list) or not 1 <= len(jobs) <= len(CHOICES):
        raise ValueError("Expected one to six jobs")
    seen = set()
    for job in jobs:
        if not isinstance(job, dict) or set(job) != {"id", "choice"}:
            raise ValueError("Expected specialist id and choice")
        role = job["id"]
        if (not isinstance(role, str) or role in seen or
                job["choice"] not in CHOICES.get(role, ())):
            raise ValueError("Unknown or duplicate specialist, or invalid configuration")
        seen.add(role)


def inputs(root, day):
    info = json.loads((root / "input.json").read_text(encoding="utf-8-sig"))
    if not isinstance(info, dict) or info.get("day") != day:
        raise ValueError("Vision input day mismatch")
    included = info.get("included")
    if not isinstance(included, list) or not included:
        raise ValueError("No vision input symbols")
    sizes = {}
    for item in included:
        if not isinstance(item, list) or len(item) != 2:
            raise ValueError("Invalid vision input entry")
        symbol, count = item
        if (not isinstance(symbol, str) or not re.fullmatch(r"[A-Z]+(?:[.-][A-Z]+)*", symbol)
                or symbol in sizes or type(count) is not int or count < 60):
            raise ValueError("Invalid symbol or insufficient history")
        sizes[symbol] = count
    path = root / "bars.bin"
    if path.stat().st_size != sum(sizes.values()) * 48:
        raise ValueError("Vision bar count mismatch")
    ends = np.cumsum(list(sizes.values()), dtype=np.int64)
    data = np.memmap(path, dtype="<f8", mode="r").reshape(-1, 6)
    if not np.all(data[ends - 1, 0] == int(day.replace("-", ""))):
        raise ValueError("Stale vision bars")
    validate_screen(info, data, ends)
    start = 0
    for end in ends:
        bars = data[start:end]
        t, o, h, l, c, v = bars.T
        if (not np.isfinite(bars).all() or np.any(t != np.floor(t)) or np.any(t[1:] <= t[:-1])
                or np.any(l <= 0) or np.any(h < l) or np.any(np.minimum(o, c) < l - .001)
                or np.any(np.maximum(o, c) > h + .001) or np.any(v < 0)):
            raise ValueError("Invalid or unordered vision bars")
        start = end
    return data, ends, list(sizes)


def splits(data, ends):
    # V1-I's sample RNG advances while drawing the training set. Truncating
    # after the original draw reproduces its exact validation and replay rows.
    train, validation, replay = sample(data, ends, 24576, 381)
    return train[:4096], validation, replay


def geometry(image):
    """Body direction, position, wicks, height and volume from pixels only."""
    price = image[:, :2, :32].sum(1)
    body, wick = price[:, :, ::3], price[:, :, 1::3]
    rows = torch.arange(32)[None, :, None]
    def bounds(mask):
        return (rows + 32 * (1 - mask)).amin(1), (rows * mask).amax(1)
    top, bottom = bounds(body)
    high, low = bounds(wick)
    signed = (image[:, 0, :, ::3] - image[:, 1, :, ::3]).sum(1)
    volume = image[:, 2, 33:, ::3].sum(1)
    return torch.stack((signed / 30, (top + bottom) / 60, (top - high) / 30,
                        (low - bottom) / 30, (low - high) / 30, volume / 7), 2).flatten(1)


def views(data, indices, job):
    role, choice = job["id"], job["choice"]
    widths = [20] if role == "I4" else [int(w) for w in re.findall(r"\d+", choice)]
    # Twin images are separately rescaled to the high and low in each window.
    for width in widths:
        x = data[indices[:, None] + np.arange(1 - width, 1), 1:].astype("f")
        image = raster(torch.from_numpy(x), True, choice.endswith("ma"))
        if role == "I1":
            yield geometry(image)
        elif role == "I4":
            yield F.normalize(F.avg_pool2d(image, (5, 6)).flatten(1), dim=1)
        else:
            yield image


class Specialist(nn.Module):
    def __init__(self, job):
        super().__init__()
        self.role = job["id"]
        width = int(re.search(r"\d+", job["choice"]).group())
        if self.role == "I1":
            self.encoder = nn.Sequential(nn.Linear(width * 6, 48), nn.ReLU(), nn.Linear(48, 32), nn.ReLU())
        elif self.role in ("I2", "I3"):
            self.encoder = Net("cnn" if self.role == "I2" else "vit", width)
            if job["choice"] == "cnn20ma":
                self.encoder.body[2] = nn.Conv2d(12, 24, 3, stride=2, padding=2, dilation=2)
            elif job["choice"] == "cnn40":
                self.encoder.body[0] = nn.Conv2d(3, 12, (5, 9), stride=2, padding=(2, 4))
            elif job["choice"] == "vit20ma":
                self.encoder.body = nn.Sequential(self.encoder.body,
                    nn.TransformerEncoderLayer(32, 4, 64, .1, batch_first=True))
            elif job["choice"] == "vit40":
                self.encoder.patch = nn.Conv2d(3, 32, (8, 30), (8, 30))
                self.encoder.pos = nn.Parameter(torch.randn(1, width // 2, 32) * .03)
            return
        else:
            channels = 6 if self.role == "I6" else 3
            self.encoder = nn.Sequential(
                nn.Conv2d(channels, 12, 3, stride=(2, 1), padding=1), nn.ReLU(),
                nn.Conv2d(12, 16, 3, stride=2, padding=1), nn.ReLU(),
                nn.AdaptiveAvgPool2d((2, 3)), nn.Flatten(), nn.Linear(96, 32), nn.ReLU())
        self.head = nn.Linear(64 if self.role == "I5" else 32, 5)

    def forward(self, *images):
        if self.role in ("I2", "I3"):
            return self.encoder(images[0])[0]
        if self.role == "I5":
            both = [self.encoder(F.avg_pool2d(x, (2, 3))) for x in images]
            return self.head(torch.cat(both, 1))
        x = images[0]
        if self.role == "I6":
            # Signed candle and volume intensity plus horizontal/vertical edges.
            x = F.avg_pool2d(x, (2, 3))
            x = torch.cat((x[:, :1] - x[:, 1:2], x[:, 2:]), 1)
            horizontal = torch.diff(x, dim=3, prepend=x[:, :, :, :1])
            vertical = torch.diff(x, dim=2, prepend=x[:, :, :1])
            x = torch.cat((x, horizontal, vertical), 1)
        return self.head(self.encoder(x))


def train_predictor(data, indices, targets, job, seed):
    # Retain just one specialist's training images, compressed to binary bytes.
    torch.random.default_generator.manual_seed(seed)
    rng = np.random.default_rng(seed)
    cache = []
    for start in range(0, len(indices), BATCH):
        for i, x in enumerate(views(data, indices[start:start+BATCH], job)):
            if i == len(cache):
                dtype = x.dtype if x.ndim == 2 else torch.uint8
                cache.append(torch.empty((len(indices), *x.shape[1:]), dtype=dtype))
            cache[i][start:start+len(x)].copy_(x)
    if job["id"] == "I4":
        # The neighbor bank contains training examples only.
        bank = cache[0].T.contiguous()
        k = int(job["choice"][4:])
        def neighbors(features):
            nearest = (features @ bank).topk(k, dim=1).indices
            return targets[nearest].mean(1)
        return neighbors

    net = Specialist(job)
    with torch.no_grad():
        head = getattr(net, "head", None) or net.encoder.head
        head.bias.copy_(torch.logit((targets.sum(0) + .5) / (len(targets) + 1)))
    opt = torch.optim.AdamW(net.parameters(), lr=.002)
    for _ in range(2):
        order = torch.from_numpy(rng.permutation(len(indices)))
        for rows in order.split(BATCH):
            logits = net(*(x.index_select(0, rows).float() for x in cache))
            loss = F.binary_cross_entropy_with_logits(logits, targets[rows])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
    net.eval()
    return lambda *args: net(*args).sigmoid()


@torch.no_grad()
def predict(data, indices, job, predictor):
    parts = [predictor(*views(data, indices[i:i+BATCH], job)) for i in range(0, len(indices), BATCH)]
    result = torch.cat(parts).numpy()
    if (result.shape != (len(indices), 5) or not np.isfinite(result).all()
            or (result < 0).any() or (result > 1).any()):
        raise ValueError("Invalid specialist predictions")
    return result


def run(request, output, root=VISION / "work"):
    validate(request)
    torch.set_num_threads(2)
    day, seed = request["day"], request["seed"]
    data, ends, names = inputs(root, day)
    train, validation, replay = splits(data, ends)
    train_y = torch.from_numpy(labels(data, train))
    val_y, replay_y = labels(data, validation), labels(data, replay)
    output.mkdir(parents=True, exist_ok=True)
    for job in request["jobs"]:
        predictor = train_predictor(data, train, train_y, job, seed)
        val = predict(data, validation, job, predictor)
        diag = predict(data, replay, job, predictor)
        latest = predict(data, ends - 1, job, predictor)
        result = dict(**job, day=day, seed=seed, heads=HEADS,
                      trainingN=len(train), validationN=len(validation), replayN=len(replay),
                      validation=((val - val_y) ** 2).mean(0).tolist(),
                      replay=((diag - replay_y) ** 2).mean(0).tolist(),
                      scores={s: [float(data[e-1, 4]), *p.tolist()] for s, e, p in zip(names, ends, latest)})
        target = output / (job["id"] + ".json")
        temp = target.with_suffix(".tmp")
        temp.write_text(json.dumps(result, allow_nan=False), encoding="utf-8")
        temp.replace(target)
        print(job["id"], job["choice"], len(names), "scores", flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python engine.py <jobs.json> <output-dir>")
    torch.set_num_interop_threads(1)
    run(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")), Path(sys.argv[2]))
