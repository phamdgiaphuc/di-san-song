"""Vercel Python entrypoint (Root Directory: backend).

`backend/vercel.json` rewrites all traffic to this module; `app` is the
public API. Set SERVERLESS=true in the API project env so lifespan skips the
in-process scheduler/local-disk uploads.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.main_api import app  # noqa: E402,F401
