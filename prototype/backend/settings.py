import os
from pathlib import Path

DEMO_PASSWORD = "demo-toe"


def enabled(name: str) -> bool:
    return os.getenv(name, "0").lower() in {"1", "true", "yes"}


def materials_root() -> Path:
    return Path(os.getenv("TOE_MATERIALS_DIR", Path(__file__).resolve().parents[1] / "materials"))
