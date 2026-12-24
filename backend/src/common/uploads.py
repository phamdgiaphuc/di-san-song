"""Hardened local-disk image serving for `/uploads/{filename}`."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

ALLOWED_UPLOAD_MIMES: dict[str, str] = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def register_uploads_route(
    app: FastAPI,
    uploads_dir: Path,
    *,
    dependencies: Sequence[Any] | None = None,
) -> None:
    """Serve validated image files from `uploads_dir` with strict security headers."""
    uploads_dir.mkdir(parents=True, exist_ok=True)
    resolved_root = uploads_dir.resolve()

    @app.get(
        "/uploads/{filename}",
        dependencies=list(dependencies or []),
        include_in_schema=False,
    )
    def serve_upload(filename: str) -> FileResponse:
        if (
            not filename
            or "\x00" in filename
            or "/" in filename
            or "\\" in filename
            or ".." in filename
        ):
            raise HTTPException(status_code=404, detail="Not Found")

        ext = Path(filename).suffix.lower()
        mime = ALLOWED_UPLOAD_MIMES.get(ext)
        if not mime:
            raise HTTPException(status_code=404, detail="Not Found")

        target = (resolved_root / filename).resolve()
        if target.parent != resolved_root or not target.is_file():
            raise HTTPException(status_code=404, detail="Not Found")

        return FileResponse(
            target,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'",
                "Cache-Control": "public, max-age=604800",
            },
        )
