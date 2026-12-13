from fastapi import Response


def apply_public_cache_headers(
    response: Response,
    *,
    fresh: bool = False,
    s_maxage: int = 30,
    swr: int = 300,
) -> None:
    """Apply Vercel Edge CDN cache headers on public read endpoints, or bypass when fresh=True."""
    if fresh:
        response.headers["Cache-Control"] = "no-store"
        return
    response.headers["Cache-Control"] = (
        f"public, max-age=0, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )
    response.headers["CDN-Cache-Control"] = (
        f"public, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )
    response.headers["Vercel-CDN-Cache-Control"] = (
        f"public, s-maxage={s_maxage}, stale-while-revalidate={swr}"
    )
