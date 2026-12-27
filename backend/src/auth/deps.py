import ipaddress
import logging
from dataclasses import dataclass
from functools import lru_cache

import anyio
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from src.common import db as db_mod
from src.common.config import get_settings
from src.common.errors import AppError
from src.common.rate_limit import rate_limiter
from src.common.telemetry import get_correlation_id
from src.common.time_utils import ensure_utc, utc_now

security_logger = logging.getLogger("disansong.security")
from src.security.jwt_tokens import decode_admin_access_token, decode_public_access_token
from src.tour.models import Provider

from .models import AuthSession, Role, User, UserRole
from .service import ADMIN_ROLES

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthPrincipal:
    user: User
    roles: list[str]
    session_id: str
    ip_address: str | None
    user_agent: str | None


@lru_cache(maxsize=16)
def _parse_cidrs(
    raw: str,
) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    return tuple(
        ipaddress.ip_network(c.strip(), strict=False)
        for c in raw.split(",")
        if c.strip()
    )


def extract_client_ip(request: Request) -> str:
    settings = get_settings()
    if settings.SERVERLESS:
        # Trust only explicitly configured platform-sanitized headers (default: x-vercel-forwarded-for).
        # If empty or absent, fall through to peer_ip / TRUSTED_PROXY_CIDRS (fail closed).
        trusted_headers = [
            h.strip().lower()
            for h in settings.SERVERLESS_TRUSTED_IP_HEADERS.split(",")
            if h.strip()
        ]
        for hdr in trusted_headers:
            raw = (request.headers.get(hdr) or "").strip()
            if raw:
                candidate = raw.split(",")[0].strip()
                try:
                    ipaddress.ip_address(candidate)
                    return candidate
                except ValueError:
                    pass

    peer_ip = request.client.host if request.client else "127.0.0.1"
    trusted = _parse_cidrs(settings.TRUSTED_PROXY_CIDRS)
    try:
        peer_obj = ipaddress.ip_address(peer_ip)
        is_trusted = any(peer_obj in net for net in trusted)
    except ValueError:
        is_trusted = False

    if is_trusted:
        xff = request.headers.get("X-Forwarded-For")
        if xff:
            return _client_from_forwarded_chain(xff, trusted) or peer_ip
    return peer_ip


def guard_public_fresh_bypass(request: Request, fresh: bool) -> None:
    """Rate-limit `?fresh=1` cache-busting bypass on public endpoints per client IP."""
    if not fresh:
        return
    client_ip = extract_client_ip(request)
    rate_limiter.hit(
        f"pub_fresh:{client_ip}",
        limit=30,
        window_seconds=60,
        message="Bạn làm mới dữ liệu quá nhanh. Vui lòng thử lại sau giây lát.",
    )


def _client_from_forwarded_chain(xff: str, trusted: tuple | list) -> str | None:
    """Walk X-Forwarded-For right-to-left and return the first hop that is not a trusted proxy.

    The leftmost entries are client-controlled and spoofable, so they are never trusted on their
    own. A malformed chain returns None (caller falls back to the TCP peer).
    """
    hops = [h.strip() for h in xff.split(",") if h.strip()]
    for hop in reversed(hops):
        try:
            hop_ip = ipaddress.ip_address(hop)
        except ValueError:
            return None
        if not any(hop_ip in net for net in trusted):
            return hop
    return hops[0] if hops else None


def check_admin_source_ip(request: Request) -> str:
    """Architecture §9.3: Enforce ADMIN_ALLOWED_CIDRS before authentication."""
    settings = get_settings()
    client_ip = extract_client_ip(request)
    if settings.APP_ENV in ("dev", "test") and client_ip in ("testclient", "localhost"):
        return "127.0.0.1"

    allowed = _parse_cidrs(settings.ADMIN_ALLOWED_CIDRS)
    req_path = request.scope.get("path", "-") if hasattr(request, "scope") else "-"
    try:
        ip_obj = ipaddress.ip_address(client_ip)
    except ValueError as exc:
        security_logger.warning(
            "security_event action=ADMIN_IP_DENIED ip=%s path=%s corr_id=%s",
            client_ip,
            req_path,
            get_correlation_id() or "-",
        )
        raise AppError(403, "FORBIDDEN", "Địa chỉ IP không nằm trong danh sách cho phép Admin.") from exc

    if not any(ip_obj in net for net in allowed):
        security_logger.warning(
            "security_event action=ADMIN_IP_DENIED ip=%s path=%s corr_id=%s",
            client_ip,
            req_path,
            get_correlation_id() or "-",
        )
        raise AppError(403, "FORBIDDEN", "Địa chỉ IP không nằm trong danh sách cho phép Admin.")
    return client_ip


def _load_principal_from_db(
    *, session_id: str, user_id: str, kind: str
) -> tuple[AuthSession | None, User | None, list[str]]:
    open_sess = db_mod.open_admin_session if kind == "admin" else db_mod.open_oltp_session
    with open_sess(mark_route=False) as auth_db:
        rows = (
            auth_db.query(AuthSession, User, Role.code)
            .outerjoin(
                User,
                (User.id == AuthSession.user_id)
                & (User.status == "active")
                & (User.deleted_at.is_(None)),
            )
            .outerjoin(UserRole, UserRole.user_id == User.id)
            .outerjoin(Role, Role.id == UserRole.role_id)
            .filter(
                AuthSession.id == session_id,
                AuthSession.user_id == user_id,
                AuthSession.kind == kind,
                AuthSession.revoked_at.is_(None),
            )
            .all()
        )
        if not rows:
            return None, None, []
        session = rows[0][0]
        user = rows[0][1]
        roles = list(dict.fromkeys(r for _, _, r in rows if r is not None))
        return session, user, roles


def _load_provider_by_user(user_id: str) -> Provider | None:
    with db_mod.open_oltp_session(mark_route=False) as prov_db:
        return prov_db.query(Provider).filter(Provider.user_id == user_id).first()


async def get_current_principal(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthPrincipal:
    if not creds or not creds.credentials:
        raise AppError(401, "UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.")
    payload = decode_public_access_token(creds.credentials)
    user_id = payload.get("sub")
    session_id = payload.get("sid")
    session, user, roles = await anyio.to_thread.run_sync(
        lambda: _load_principal_from_db(
            session_id=session_id,
            user_id=user_id,
            kind="user",
        )
    )
    if not session or ensure_utc(session.expires_at) < utc_now():
        raise AppError(401, "UNAUTHORIZED", "Phiên làm việc đã hết hạn hoặc bị thu hồi.")
    if not user:
        raise AppError(401, "UNAUTHORIZED", "Tài khoản không tồn tại hoặc đã bị khóa.")

    return AuthPrincipal(
        user=user,
        roles=roles,
        session_id=session.id,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )


async def get_optional_principal(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthPrincipal | None:
    if not creds or not creds.credentials:
        return None
    return await get_current_principal(request, creds)


def require_verified_principal(
    principal: AuthPrincipal = Depends(get_current_principal),
) -> AuthPrincipal:
    if get_settings().APP_ENV == "production" and not principal.user.email_verified:
        raise AppError(
            403,
            "NOT_VERIFIED",
            "Vui lòng xác thực tài khoản qua mã OTP trước khi thực hiện thao tác này.",
        )
    return principal


def require_customer(principal: AuthPrincipal = Depends(get_current_principal)) -> AuthPrincipal:
    if "customer" not in principal.roles:
        raise AppError(
            403,
            "FORBIDDEN",
            "Chỉ tài khoản Khách hàng (Customer) mới được thực hiện thao tác này.",
        )
    if get_settings().APP_ENV == "production" and not principal.user.email_verified:
        raise AppError(
            403,
            "NOT_VERIFIED",
            "Vui lòng xác thực tài khoản qua mã OTP trước khi thực hiện thao tác này.",
        )
    return principal


async def require_provider(
    principal: AuthPrincipal = Depends(get_current_principal),
) -> tuple[AuthPrincipal, Provider]:
    if "provider" not in principal.roles:
        raise AppError(
            403,
            "FORBIDDEN",
            "Chỉ tài khoản Làng nghề (Provider) mới được phép truy cập.",
        )
    if get_settings().APP_ENV == "production" and not principal.user.email_verified:
        raise AppError(
            403,
            "NOT_VERIFIED",
            "Vui lòng xác thực tài khoản qua mã OTP trước khi thực hiện thao tác này.",
        )
    provider = await anyio.to_thread.run_sync(_load_provider_by_user, principal.user.id)
    if not provider:
        raise AppError(403, "FORBIDDEN", "Không tìm thấy hồ sơ làng nghề cho tài khoản này.")
    if not provider.is_active:
        raise AppError(403, "FORBIDDEN", "Hồ sơ làng nghề đã bị vô hiệu hóa.")
    if provider.verification_status != "approved":
        raise AppError(
            403,
            "PROVIDER_NOT_APPROVED",
            "Hồ sơ làng nghề chưa được duyệt nên chưa thể sử dụng chức năng này.",
        )
    return principal, provider


async def require_provider_profile(
    principal: AuthPrincipal = Depends(get_current_principal),
) -> tuple[AuthPrincipal, Provider]:
    """Like require_provider but ANY verification status: lets pending/rejected providers read their own status."""
    if "provider" not in principal.roles:
        raise AppError(403, "FORBIDDEN", "Chỉ tài khoản Làng nghề (Provider) mới được phép truy cập.")
    provider = await anyio.to_thread.run_sync(_load_provider_by_user, principal.user.id)
    if not provider:
        raise AppError(403, "FORBIDDEN", "Không tìm thấy hồ sơ làng nghề cho tài khoản này.")
    if not provider.is_active:
        raise AppError(403, "FORBIDDEN", "Hồ sơ làng nghề đã bị vô hiệu hóa.")
    return principal, provider


async def get_current_admin_allow_mfa_setup(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthPrincipal:
    client_ip = check_admin_source_ip(request)
    if not creds or not creds.credentials:
        raise AppError(401, "UNAUTHORIZED", "Vui lòng đăng nhập cổng Admin.")
    payload = decode_admin_access_token(creds.credentials)
    user_id = payload.get("sub")
    session_id = payload.get("sid")
    session, user, roles = await anyio.to_thread.run_sync(
        lambda: _load_principal_from_db(
            session_id=session_id,
            user_id=user_id,
            kind="admin",
        )
    )
    if not session or ensure_utc(session.expires_at) < utc_now():
        raise AppError(
            401,
            "UNAUTHORIZED",
            "Phiên Admin đã hết hạn, bị thu hồi hoặc đã có phiên đăng nhập khác.",
        )
    if not user:
        raise AppError(401, "UNAUTHORIZED", "Tài khoản Admin không khả dụng.")

    if not any(r in ADMIN_ROLES for r in roles):
        raise AppError(403, "FORBIDDEN", "Tài khoản không có quyền Admin.")

    return AuthPrincipal(
        user=user,
        roles=roles,
        session_id=session.id,
        ip_address=client_ip,
        user_agent=request.headers.get("User-Agent"),
    )


async def get_current_admin(
    principal: AuthPrincipal = Depends(get_current_admin_allow_mfa_setup),
) -> AuthPrincipal:
    if getattr(get_settings(), "admin_mfa_required", False) and not principal.user.mfa_enabled:
        raise AppError(
            403,
            "MFA_SETUP_REQUIRED",
            "Tài khoản Admin bắt buộc bật xác thực 2 bước (MFA) trước khi thực hiện thao tác quản trị.",
        )
    return principal


def require_admin_roles(*allowed_roles: str):
    def _dep(principal: AuthPrincipal = Depends(get_current_admin)) -> AuthPrincipal:
        if not any(r in allowed_roles for r in principal.roles):
            raise AppError(
                403,
                "FORBIDDEN",
                f"Thao tác yêu cầu quyền: {', '.join(allowed_roles)}.",
            )
        return principal

    return _dep


