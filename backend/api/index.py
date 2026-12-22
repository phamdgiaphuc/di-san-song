"""Vercel Python Zero-Config FastAPI entrypoint (Root Directory: backend).

Vercel routes all requests directly to `api/index.py` (no catch-all `rewrites`
needed in `backend/vercel.json`); `app` is the public API. Set `SERVERLESS=true`
in the API project env so lifespan skips the in-process scheduler and local-disk
uploads.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.main_api import app  # noqa: E402,F401
