from hashlib import sha256
import json
from random import Random

GENERATOR_VERSION = 1


def variants():
    rng = Random(20261116)
    seen = set()
    while len(seen) < 24:
        parameters = {
            "line_voltage": rng.choice([220, 380]),
            "neutral_resistance": rng.choice([1, 2, 4]),
            "phases": {
                "A": {"r": rng.randrange(16, 29, 2), "xl": 0, "xc": rng.randrange(4, 13, 2)},
                "B": {"r": rng.randrange(16, 29, 2), "xl": 0, "xc": 0},
                "C": {"r": rng.randrange(16, 29, 2), "xl": rng.randrange(4, 13, 2), "xc": 0},
            },
        }
        digest = sha256(json.dumps(parameters, sort_keys=True).encode()).hexdigest()
        if digest not in seen:
            seen.add(digest)
            yield len(seen), digest, parameters
