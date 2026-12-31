import hashlib
import hmac
import logging
import re
import secrets
from collections import defaultdict
from datetime import datetime, timedelta
from functools import lru_cache
from typing import Any

import bcrypt

from sqlalchemy import inspect as sa_inspect, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.common.config import get_settings
from src.common.errors import AppError
from src.common.models import get_config_value
from src.common.rate_limit import rate_limiter
from src.common.telemetry import get_correlation_id, trace_span
from src.common.time_utils import ensure_utc, to_utc_iso, utc_now
from src.security.jwt_tokens import (
    ADMIN_SESSION_HOURS,
    PUBLIC_REFRESH_DAYS,
    create_admin_access_token,
    create_public_access_token,
    generate_refresh_token,
    hash_refresh_token,
)
from src.security.passwords import hash_password, verify_password
from src.security.totp import build_totp_uri, generate_totp_secret, verify_totp

from .models import AuthSession, OtpCode, Role, User, UserRole

ADMIN_ROLES = {"super_admin"}
PUBLIC_LOGIN_ROLES = ("customer", "provider")
INVALID_LOGIN_MESSAGE = "Tên tài khoản hoặc mật khẩu không hợp lệ"
OTP_TTL_MINUTES = 10


@lru_cache(maxsize=2)
def _get_dummy_password_hash(rounds: int) -> str:
    return bcrypt.hashpw(
        b"disansong-dummy-login-timing-guard",
        bcrypt.gensalt(rounds=rounds),
    ).decode("utf-8")
OTP_MAX_ATTEMPTS = 5
PUBLIC_LOGIN_MAX_FAILS = 8
PUBLIC_LOGIN_IP_MAX_FAILS = 25
PUBLIC_LOGIN_ACCT_MAX_FAILS = 15
ADMIN_LOGIN_MAX_FAILS = 5
ADMIN_LOGIN_IP_MAX_FAILS = 10
ADMIN_LOGIN_ACCT_MAX_FAILS = 10
LOGIN_WINDOW_SECONDS = 300
REGISTER_MAX_PER_IP = 20
REGISTER_WINDOW_SECONDS = 600

logger = logging.getLogger("disansong.otp")
security_logger = logging.getLogger("disansong.security")


def normalize_phone(raw: str) -> str:
    trimmed = raw.strip()
    if not trimmed:
        return ""
    if "@" in trimmed:
        return trimmed.lower()
    digits = re.sub(r"[\s().-]", "", trimmed)
    if digits.startswith("+84"):
        rest = digits[3:]
        return rest if rest.startswith("0") else "0" + rest
    if digits.startswith("84") and len(digits) >= 10:
        rest = digits[2:]
        return rest if rest.startswith("0") else "0" + rest
    return digits


def normalize_cccd(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = re.sub(r"[\s.-]", "", raw.strip())
    return cleaned or None


def is_plausible_cccd(cccd: str | None) -> bool:
    """Validate a 12-digit CCCD number and reject trivial all-identical-digit placeholders."""
    if not cccd or not re.fullmatch(r"\d{12}", cccd):
        return False
    return len(set(cccd)) > 1


def get_user_roles(db: Session, user_id: str) -> list[str]:
    rows = (
        db.query(Role.code)
        .join(UserRole, UserRole.role_id == Role.id)
        .filter(UserRole.user_id == user_id)
        .all()
    )
    return [r[0] for r in rows]


def assign_role(db: Session, user_id: str, role_code: str, granted_by: str | None = None) -> None:
    role = db.query(Role).filter(Role.code == role_code).first()
    if not role:
        raise AppError(500, "INTERNAL_ERROR", f"Vai trò {role_code} chưa được khởi tạo.")
    exists = (
        db.query(UserRole)
        .filter(UserRole.user_id == user_id, UserRole.role_id == role.id)
        .first()
    )
    if not exists:
        db.add(UserRole(user_id=user_id, role_id=role.id, granted_by=granted_by))
        db.flush()


def build_user_profiles_batch(db: Session, users: list[User]) -> list[dict[str, Any]]:
    """Build user profile dicts for N users in 2 SQL queries (eliminates 2N N+1)."""
    if not users:
        return []
    from src.tour.models import Provider

    with trace_span("build_user_profiles_batch", desc=f"{len(users)} users", count=len(users)):
        user_ids = [u.id for u in users]
        roles_by_user: dict[str, list[str]] = defaultdict(list)
        for uid, role_code in (
            db.query(UserRole.user_id, Role.code)
            .join(Role, Role.id == UserRole.role_id)
            .filter(UserRole.user_id.in_(user_ids))
            .all()
        ):
            roles_by_user[uid].append(role_code)

        provider_id_by_user: dict[str, str] = {}
        for uid, pid in (
            db.query(Provider.user_id, Provider.id)
            .filter(Provider.user_id.in_(user_ids))
            .all()
        ):
            provider_id_by_user.setdefault(uid, pid)

        return [
            {
                "id": user.id,
                "email": user.email,
                "phone": user.phone,
                "full_name": user.full_name,
                "cccd": user.cccd,
                "roles": roles_by_user[user.id],
                "provider_id": provider_id_by_user.get(user.id),
                "status": user.status,
                "email_verified": user.email_verified,
                "mfa_enabled": bool(user.mfa_enabled),
                "created_at": to_utc_iso(user.created_at),
            }
            for user in users
        ]


_UNSET: Any = object()


def _attach_user(db: Session, user: User) -> User:
    if sa_inspect(user).session is db:
        return user
    persistent = db.get(User, user.id)
    if persistent is None:
        raise AppError(401, "UNAUTHORIZED", "Tài khoản không tồn tại hoặc đã bị khóa.")
    return persistent


def build_user_profile(
    db: Session,
    user: User,
    *,
    roles: list[str] | None = None,
    provider_id: str | None = _UNSET,
) -> dict[str, Any]:
    if roles is None and provider_id is _UNSET:
        return build_user_profiles_batch(db, [user])[0]
    from src.tour.models import Provider

    resolved_roles = get_user_roles(db, user.id) if roles is None else roles
    if provider_id is _UNSET:
        if "provider" in resolved_roles:
            row = db.query(Provider.id).filter(Provider.user_id == user.id).first()
            resolved_provider_id = row[0] if row else None
        else:
            resolved_provider_id = None
    else:
        resolved_provider_id = provider_id

    return {
        "id": user.id,
        "email": user.email,
        "phone": user.phone,
        "full_name": user.full_name,
        "cccd": user.cccd,
        "roles": resolved_roles,
        "provider_id": resolved_provider_id,
        "status": user.status,
        "email_verified": user.email_verified,
        "mfa_enabled": bool(user.mfa_enabled),
        "created_at": to_utc_iso(user.created_at),
    }


def register_public_user(
    db: Session,
    *,
    role: str,
    name: str,
    phone: str,
    password: str,
    email: str | None = None,
    cccd: str | None = None,
    craft: str | None = None,
    address: str | None = None,
    artisan_name: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    from src.tour.models import Provider

    rate_limiter.hit(
        f"pub_reg:{ip_address or 'unknown'}",
        limit=REGISTER_MAX_PER_IP,
        window_seconds=REGISTER_WINDOW_SECONDS,
        message="Quá nhiều yêu cầu đăng ký từ địa chỉ IP này. Vui lòng thử lại sau ít phút.",
    )

    clean_name = name.strip()
    if len(clean_name) < 2:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Tên làng nghề / xưởng cần có ít nhất 2 ký tự."
            if role == "provider"
            else "Họ và tên cần có ít nhất 2 ký tự.",
        )

    if len(password) < 8:
        raise AppError(422, "VALIDATION_ERROR", "Mật khẩu cần có ít nhất 8 ký tự.")

    clean_phone = normalize_phone(phone)
    if not re.match(r"^0\d{9,10}$", clean_phone):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Số điện thoại cần bắt đầu bằng 0 hoặc +84 và gồm 10–11 chữ số.",
        )

    raw_email = (email or "").strip().lower()
    if raw_email and not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", raw_email):
        raise AppError(422, "VALIDATION_ERROR", "Email không hợp lệ.")
    clean_email = raw_email or f"{clean_phone}@users.disansong.vn"

    clean_cccd = normalize_cccd(cccd)
    if clean_cccd and not is_plausible_cccd(clean_cccd):
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Số CCCD không hợp lệ (cần đúng 12 chữ số, không được gồm 12 chữ số giống nhau).",
        )

    if db.query(User).filter(User.phone == clean_phone, User.deleted_at.is_(None)).first():
        raise AppError(409, "CONFLICT", "Số điện thoại này đã được đăng ký.")
    if db.query(User).filter(User.email == clean_email, User.deleted_at.is_(None)).first():
        raise AppError(409, "CONFLICT", "Email này đã được đăng ký.")

    if role == "provider":
        clean_addr = (address or "").strip()
        if len(clean_addr) < 4:
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "Vui lòng nhập địa chỉ làng nghề hoặc xưởng (tối thiểu 4 ký tự).",
            )

    settings = get_settings()
    user = User(
        email=clean_email,
        phone=clean_phone,
        password_hash=hash_password(password),
        full_name=clean_name,
        cccd=clean_cccd,
        status="active",
        # In non-production demo, verify immediately for seamless onboarding; OTP endpoint also available
        email_verified=(settings.APP_ENV != "production"),
        phone_verified=(settings.APP_ENV != "production"),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CONFLICT", "Số điện thoại hoặc email đã được đăng ký.") from exc
    assign_role(db, user.id, role)

    created_provider_id: str | None = None
    if role == "provider":
        clean_addr = (address or "").strip()
        province = clean_addr.split(",")[-1].strip() or "Việt Nam"
        clean_craft = (craft or "Gốm").strip()
        provider = Provider(
            user_id=user.id,
            business_name=clean_name,
            artisan_name=(artisan_name or "").strip() or clean_name,
            craft=clean_craft,
            address=clean_addr,
            province=province,
            phone=clean_phone,
            bio=f"Xưởng trải nghiệm nghề {clean_craft.lower()} truyền thống tại {clean_addr}.",
            # Fix Review.md #3: Do NOT auto-grant 85/88 scores or auto-approve providers!
            verification_status="pending",
            community_score=0,
            experience_score=0,
            commission_rate=int(get_config_value(db, "default_commission_rate", 10)),
            stamp_title=clean_name,
            stamp_location=clean_addr.split(",")[0].strip() or clean_addr,
        )
        db.add(provider)
        db.flush()
        created_provider_id = provider.id

    issue_otp(db, user, "email")

    security_logger.info(
        "security_event action=USER_REGISTER actor_id=%s role=%s ip=%s",
        user.id,
        role,
        ip_address or "-",
    )

    tokens = _issue_public_session(
        db, user, ip_address=ip_address, user_agent=user_agent, roles=[role]
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CONFLICT", "Số điện thoại hoặc email đã được đăng ký.") from exc
    return {
        **tokens,
        "user": build_user_profile(
            db, user, roles=[role], provider_id=created_provider_id
        ),
        "redirect_to": "/provider" if role == "provider" else "/journey",
    }


def _hash_otp(user_id: str, channel: str, code: str) -> str:
    """Keyed hash using a domain-separated subkey derived from JWT_SECRET_KEY."""
    key = hashlib.sha256(
        f"{get_settings().JWT_SECRET_KEY}:otp-hmac:v1".encode("utf-8")
    ).digest()
    return hmac.new(key, f"{user_id}:{channel}:{code}".encode("utf-8"), hashlib.sha256).hexdigest()


def issue_otp(db: Session, user: User, channel: str = "email") -> str:
    """Create a random 6-digit OTP (TTL + attempt limit), invalidating prior unconsumed OTPs."""
    now = utc_now()
    db.execute(
        update(OtpCode)
        .where(
            OtpCode.user_id == user.id,
            OtpCode.channel == channel,
            OtpCode.consumed_at.is_(None),
        )
        .values(consumed_at=now)
        .execution_options(synchronize_session=False)
    )
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        OtpCode(
            user_id=user.id,
            channel=channel,
            code_hash=_hash_otp(user.id, channel, code),
            expires_at=now + timedelta(minutes=OTP_TTL_MINUTES),
        )
    )
    db.flush()
    if get_settings().APP_ENV in ("dev", "test"):
        logger.info("DEV OTP user=%s channel=%s code=%s", user.id, channel, code)
    return code


def verify_otp_code(db: Session, user: User, channel: str, code: str) -> None:
    now = utc_now()
    otp = (
        db.query(OtpCode)
        .filter(OtpCode.user_id == user.id, OtpCode.channel == channel, OtpCode.consumed_at.is_(None))
        .order_by(OtpCode.created_at.desc())
        .first()
    )
    invalid = AppError(400, "VALIDATION_ERROR", "Mã OTP không hợp lệ hoặc đã hết hạn.")
    if not otp or otp.attempts >= OTP_MAX_ATTEMPTS or ensure_utc(otp.expires_at) < now:
        if otp and otp.attempts >= OTP_MAX_ATTEMPTS:
            security_logger.warning(
                "security_event action=OTP_LOCKED user_id=%s channel=%s attempts=%d corr_id=%s",
                user.id,
                channel,
                otp.attempts,
                get_correlation_id() or "-",
            )
        raise invalid
    if not hmac.compare_digest(otp.code_hash, _hash_otp(user.id, channel, code)):
        db.execute(
            update(OtpCode)
            .where(OtpCode.id == otp.id, OtpCode.consumed_at.is_(None))
            .values(attempts=OtpCode.attempts + 1)
            .execution_options(synchronize_session=False)
        )
        new_attempts = int(otp.attempts) + 1
        db.commit()  # persist the failed attempt atomically before raising
        security_logger.warning(
            "security_event action=%s user_id=%s channel=%s attempts=%d corr_id=%s",
            "OTP_LOCKED" if new_attempts >= OTP_MAX_ATTEMPTS else "OTP_FAILED",
            user.id,
            channel,
            new_attempts,
            get_correlation_id() or "-",
        )
        raise invalid
    claim = db.execute(
        update(OtpCode)
        .where(
            OtpCode.id == otp.id,
            OtpCode.consumed_at.is_(None),
            OtpCode.attempts < OTP_MAX_ATTEMPTS,
        )
        .values(consumed_at=now)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        raise invalid
    target = _attach_user(db, user)
    if channel == "email":
        target.email_verified = True
        user.email_verified = True
    else:
        target.phone_verified = True
        user.phone_verified = True
        if not target.email:
            target.email_verified = True
            user.email_verified = True
    db.commit()


def _issue_public_session(
    db: Session,
    user: User,
    *,
    ip_address: str | None = None,
    user_agent: str | None = None,
    roles: list[str] | None = None,
) -> dict[str, Any]:
    resolved_roles = get_user_roles(db, user.id) if roles is None else roles
    refresh_raw = generate_refresh_token()
    session = AuthSession(
        user_id=user.id,
        kind="user",
        refresh_hash=hash_refresh_token(refresh_raw),
        ip_address=ip_address,
        user_agent=(user_agent or "")[:255] or None,
        expires_at=utc_now() + timedelta(days=PUBLIC_REFRESH_DAYS),
    )
    db.add(session)
    db.flush()
    access_token, expires_in = create_public_access_token(user.id, resolved_roles, session.id)
    return {
        "access_token": access_token,
        "refresh_token": refresh_raw,
        "token_type": "Bearer",
        "expires_in": expires_in,
    }


def revoke_user_sessions(
    db: Session, user_id: str, *, now: datetime | None = None
) -> int:
    """Immediately revoke all active sessions (access/refresh) and unconsumed OTPs for a user."""
    ts = now or utc_now()
    active_sessions = (
        db.query(AuthSession)
        .filter(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
        .all()
    )
    for sess in active_sessions:
        sess.revoked_at = ts
        sess.refresh_hash = None

    pending_otps = (
        db.query(OtpCode)
        .filter(OtpCode.user_id == user_id, OtpCode.consumed_at.is_(None))
        .all()
    )
    for otp in pending_otps:
        otp.consumed_at = ts

    db.flush()
    return len(active_sessions)


def login_public_user(
    db: Session,
    *,
    identifier: str,
    password: str,
    role: str = "customer",
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    if not identifier.strip() or not password:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "Vui lòng nhập đầy đủ số điện thoại/email và mật khẩu.",
        )
    if role not in PUBLIC_LOGIN_ROLES:
        raise AppError(422, "VALIDATION_ERROR", "Phân vùng đăng nhập không hợp lệ.")
    clean = normalize_phone(identifier)
    ip_tag = ip_address or "unknown"
    rl_key = f"pub_login:{ip_tag}:{clean}"
    rl_ip_key = f"pub_login_ip:{ip_tag}"
    rate_limiter.hit(
        rl_key,
        limit=PUBLIC_LOGIN_MAX_FAILS,
        window_seconds=LOGIN_WINDOW_SECONDS,
        message="Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 5 phút.",
    )
    rate_limiter.hit(
        rl_ip_key,
        limit=PUBLIC_LOGIN_IP_MAX_FAILS,
        window_seconds=LOGIN_WINDOW_SECONDS,
        message="Quá nhiều lần đăng nhập thất bại từ địa chỉ IP này. Vui lòng thử lại sau 5 phút.",
    )
    user_rows = (
        db.query(User, Role.code)
        .outerjoin(UserRole, UserRole.user_id == User.id)
        .outerjoin(Role, Role.id == UserRole.role_id)
        .filter(
            (User.email == clean) | (User.phone == clean),
            User.status != "deleted",
            User.deleted_at.is_(None),
        )
        .all()
    )
    user = user_rows[0][0] if user_rows else None
    roles = (
        list(dict.fromkeys(r for _, r in user_rows if r is not None))
        if user_rows
        else []
    )
    if user is not None:
        pw_ok = verify_password(password, user.password_hash)
    else:
        dummy_rounds = 12 if get_settings().APP_ENV == "production" else 10
        verify_password(password, _get_dummy_password_hash(dummy_rounds))
        pw_ok = False

    role_ok = (
        user is not None
        and not any(r in ADMIN_ROLES for r in roles)
        and role in roles
    )
    if not user or not pw_ok or not role_ok:
        fail_reason = (
            "role_mismatch" if (user is not None and pw_ok and not role_ok) else "bad_credentials"
        )
        security_logger.warning(
            "security_event action=USER_LOGIN_FAILED actor_id=%s expected_role=%s reason=%s identifier_type=%s ip=%s",
            user.id if user else "-",
            role,
            fail_reason,
            "email" if "@" in clean else "phone",
            ip_address or "-",
        )
        raise AppError(401, "UNAUTHORIZED", INVALID_LOGIN_MESSAGE)

    rate_limiter.clear(rl_key, window_seconds=LOGIN_WINDOW_SECONDS)
    rate_limiter.release(rl_ip_key, window_seconds=LOGIN_WINDOW_SECONDS)

    if user.status != "active" or user.deleted_at is not None:
        raise AppError(403, "FORBIDDEN", "Tài khoản đang bị khóa hoặc đã xóa.")
    if not user.email_verified:
        raise AppError(403, "NOT_VERIFIED", "Tài khoản chưa xác thực email/OTP.")

    provider_id: str | None = None
    if role == "provider":
        from src.tour.models import Provider

        prov_row = db.query(Provider.id).filter(Provider.user_id == user.id).first()
        provider_id = prov_row[0] if prov_row else None

    user.last_login_at = utc_now()
    tokens = _issue_public_session(
        db, user, ip_address=ip_address, user_agent=user_agent, roles=roles
    )
    security_logger.info(
        "security_event action=USER_LOGIN actor_id=%s role=%s ip=%s",
        user.id,
        role,
        ip_address or "-",
    )
    db.commit()
    landing = "/provider" if role == "provider" else "/journey"
    return {
        **tokens,
        "user": build_user_profile(db, user, roles=roles, provider_id=provider_id),
        "redirect_to": landing,
    }


def refresh_public_session(
    db: Session,
    *,
    refresh_token: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    r_hash = hash_refresh_token(refresh_token)
    session = (
        db.query(AuthSession)
        .filter(
            AuthSession.refresh_hash == r_hash,
            AuthSession.kind == "user",
        )
        .first()
    )
    if not session:
        raise AppError(401, "UNAUTHORIZED", "Refresh token không hợp lệ hoặc đã bị thu hồi.")
    if session.revoked_at is not None:
        # Refresh-token replay detected: revoke the entire session family for this user.
        revoke_user_sessions(db, session.user_id)
        write_audit_log(
            db,
            actor_id=session.user_id,
            action="REFRESH_TOKEN_REPLAY",
            entity_type="auth_session",
            entity_id=session.id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        db.commit()
        raise AppError(
            401,
            "UNAUTHORIZED",
            "Phát hiện dùng lại refresh token đã thu hồi. Toàn bộ phiên đăng nhập đã bị khóa.",
        )
    if ensure_utc(session.expires_at) < utc_now():
        raise AppError(401, "UNAUTHORIZED", "Refresh token đã hết hạn.")

    user = (
        db.query(User)
        .filter(User.id == session.user_id, User.status == "active", User.deleted_at.is_(None))
        .first()
    )
    if not user:
        session.revoked_at = utc_now()
        session.refresh_hash = None
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "Tài khoản không khả dụng.")

    if get_settings().APP_ENV == "production" and not user.email_verified:
        raise AppError(
            403,
            "NOT_VERIFIED",
            "Vui lòng xác thực tài khoản qua mã OTP trước khi làm mới phiên đăng nhập.",
        )

    roles = get_user_roles(db, user.id)
    if any(r in ADMIN_ROLES for r in roles):
        session.revoked_at = utc_now()
        session.refresh_hash = None
        db.commit()
        raise AppError(
            403,
            "FORBIDDEN",
            "Tài khoản quản trị chỉ được phép làm việc qua cổng Admin.",
            details={"reason": "admin_account"},
        )

    # Rotate refresh token atomically so concurrent refresh calls cannot mint duplicate sessions.
    # Keep refresh_hash on the rotated row so subsequent replay can trigger family revocation.
    now = utc_now()
    claim = db.execute(
        update(AuthSession)
        .where(AuthSession.id == session.id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    if claim.rowcount != 1:
        db.rollback()
        revoke_user_sessions(db, session.user_id)
        write_audit_log(
            db,
            actor_id=session.user_id,
            action="REFRESH_TOKEN_REPLAY",
            entity_type="auth_session",
            entity_id=session.id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "Refresh token đã được sử dụng hoặc đã bị thu hồi.")
    provider_id: str | None = None
    if "provider" in roles:
        from src.tour.models import Provider

        prov_row = db.query(Provider.id).filter(Provider.user_id == user.id).first()
        provider_id = prov_row[0] if prov_row else None
    tokens = _issue_public_session(
        db, user, ip_address=ip_address, user_agent=user_agent, roles=roles
    )
    db.commit()
    return {
        **tokens,
        "user": build_user_profile(db, user, roles=roles, provider_id=provider_id),
    }


def logout_session(db: Session, session_id: str, actor_id: str, is_admin: bool = False) -> None:
    session = db.query(AuthSession).filter(AuthSession.id == session_id).first()
    if session and session.revoked_at is None:
        session.revoked_at = utc_now()
    if is_admin:
        write_audit_log(
            db,
            actor_id=actor_id,
            action="ADMIN_LOGOUT",
            entity_type="auth_session",
            entity_id=session_id,
        )
    db.commit()


def setup_admin_mfa(
    db: Session,
    user: User,
    *,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    target = _attach_user(db, user)
    if target.mfa_enabled:
        raise AppError(409, "BAD_STATE", "MFA đã được bật trên tài khoản Admin này.")
    secret = generate_totp_secret()
    target.mfa_secret = secret
    user.mfa_secret = secret
    write_audit_log(
        db,
        actor_id=target.id,
        action="ADMIN_MFA_SETUP",
        entity_type="user",
        entity_id=target.id,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {
        "secret": secret,
        "otpauth_uri": build_totp_uri(secret, target.email),
    }


def enable_admin_mfa(
    db: Session,
    user: User,
    *,
    code: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    target = _attach_user(db, user)
    if not target.mfa_secret:
        raise AppError(409, "BAD_STATE", "Vui lòng gọi thiết lập MFA trước khi xác nhận.")
    if not verify_totp(target.mfa_secret, code):
        raise AppError(400, "MFA_INVALID", "Mã xác thực 2 bước (MFA) không hợp lệ.")
    target.mfa_enabled = True
    user.mfa_enabled = True
    write_audit_log(
        db,
        actor_id=target.id,
        action="ADMIN_MFA_ENABLED",
        entity_type="user",
        entity_id=target.id,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {"mfa_enabled": True}


def disable_admin_mfa(
    db: Session,
    user: User,
    *,
    password: str,
    code: str,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    if getattr(get_settings(), "admin_mfa_required", False):
        raise AppError(
            403,
            "MFA_REQUIRED_POLICY",
            "Chính sách bảo mật bắt buộc duy trì MFA cho tài khoản Super Admin.",
        )
    target = _attach_user(db, user)
    if not target.mfa_enabled:
        raise AppError(409, "BAD_STATE", "MFA hiện chưa được bật.")
    if not verify_password(password, target.password_hash):
        raise AppError(401, "UNAUTHORIZED", "Mật khẩu xác nhận không đúng.")
    if not target.mfa_secret or not verify_totp(target.mfa_secret, code):
        raise AppError(400, "MFA_INVALID", "Mã xác thực 2 bước (MFA) không hợp lệ.")
    target.mfa_enabled = False
    target.mfa_secret = None
    user.mfa_enabled = False
    user.mfa_secret = None
    write_audit_log(
        db,
        actor_id=target.id,
        action="ADMIN_MFA_DISABLED",
        entity_type="user",
        entity_id=target.id,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.commit()
    return {"mfa_enabled": False}


def login_admin_user(
    db: Session,
    *,
    email: str,
    password: str,
    mfa_code: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    clean_email = email.strip().lower()
    if not clean_email or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", clean_email):
        raise AppError(422, "VALIDATION_ERROR", "Email quản trị không hợp lệ.")
    if not password:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập mật khẩu quản trị.")
    ip_tag = ip_address or "unknown"
    rl_key = f"adm_login:{ip_tag}:{clean_email}"
    rl_ip_key = f"adm_login_ip:{ip_tag}"
    rate_limiter.hit(
        rl_key,
        limit=ADMIN_LOGIN_MAX_FAILS,
        window_seconds=LOGIN_WINDOW_SECONDS,
        message="Đăng nhập Admin thất bại quá nhiều lần. Vui lòng thử lại sau 5 phút.",
    )
    rate_limiter.hit(
        rl_ip_key,
        limit=ADMIN_LOGIN_IP_MAX_FAILS,
        window_seconds=LOGIN_WINDOW_SECONDS,
        message="Quá nhiều lần đăng nhập Admin thất bại từ IP này. Vui lòng thử lại sau 5 phút.",
    )
    user_rows = (
        db.query(User, Role.code)
        .outerjoin(UserRole, UserRole.user_id == User.id)
        .outerjoin(Role, Role.id == UserRole.role_id)
        .filter(
            User.email == clean_email,
            User.status != "deleted",
            User.deleted_at.is_(None),
        )
        .all()
    )
    user = user_rows[0][0] if user_rows else None
    roles = (
        list(dict.fromkeys(r for _, r in user_rows if r is not None))
        if user_rows
        else []
    )
    if user is not None:
        pw_ok = verify_password(password, user.password_hash)
    else:
        dummy_rounds = 12 if get_settings().APP_ENV == "production" else 10
        verify_password(password, _get_dummy_password_hash(dummy_rounds))
        pw_ok = False

    role_ok = user is not None and any(r in ADMIN_ROLES for r in roles)
    if not user or not pw_ok or not role_ok:
        fail_reason = (
            "not_admin_role" if (user is not None and pw_ok and not role_ok) else "bad_credentials"
        )
        write_audit_log(
            db,
            actor_id=user.id if user else None,
            action="ADMIN_LOGIN_FAILED",
            entity_type="auth_session",
            ip_address=ip_address,
            user_agent=user_agent,
            metadata_json={"reason": fail_reason},
        )
        db.commit()
        raise AppError(401, "UNAUTHORIZED", INVALID_LOGIN_MESSAGE)

    if user.status != "active" or user.deleted_at is not None:
        raise AppError(403, "FORBIDDEN", "Tài khoản Admin đang bị khóa.")

    if get_settings().APP_ENV == "production" and not user.email_verified:
        raise AppError(403, "NOT_VERIFIED", "Tài khoản Admin chưa xác thực email.")

    if user.mfa_enabled:
        if not mfa_code or not mfa_code.strip():
            rate_limiter.release(rl_key, window_seconds=LOGIN_WINDOW_SECONDS)
            rate_limiter.release(rl_ip_key, window_seconds=LOGIN_WINDOW_SECONDS)
            raise AppError(
                401,
                "MFA_REQUIRED",
                "Tài khoản Admin yêu cầu mã xác thực 2 bước (MFA).",
            )
        if not user.mfa_secret or not verify_totp(user.mfa_secret, mfa_code.strip()):
            write_audit_log(
                db,
                actor_id=user.id,
                action="ADMIN_LOGIN_FAILED",
                entity_type="auth_session",
                ip_address=ip_address,
                user_agent=user_agent,
                metadata_json={"reason": "invalid_mfa"},
            )
            db.commit()
            raise AppError(
                401,
                "MFA_INVALID",
                "Mã xác thực 2 bước (MFA) không hợp lệ hoặc đã hết hạn.",
            )

    rate_limiter.clear(rl_key, window_seconds=LOGIN_WINDOW_SECONDS)
    rate_limiter.release(rl_ip_key, window_seconds=LOGIN_WINDOW_SECONDS)

    now = utc_now()
    # Architecture §11: Serialize concurrent admin logins and revoke prior active admin sessions atomically
    if db.get_bind().dialect.name == "postgresql":
        db.query(User.id).filter(User.id == user.id).with_for_update().first()
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.user_id == user.id,
            AuthSession.kind == "admin",
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )

    session = AuthSession(
        user_id=user.id,
        kind="admin",
        refresh_hash=None,
        ip_address=ip_address,
        user_agent=(user_agent or "")[:255] or None,
        expires_at=now + timedelta(hours=ADMIN_SESSION_HOURS),
    )
    db.add(session)
    db.flush()

    user.last_login_at = now
    access_token = create_admin_access_token(user.id, roles, session.id)
    write_audit_log(
        db,
        actor_id=user.id,
        action="ADMIN_LOGIN",
        entity_type="auth_session",
        entity_id=session.id,
        ip_address=ip_address,
        user_agent=user_agent,
        new_value={"roles": roles},
    )
    db.commit()
    return {
        "access_token": access_token,
        "token_type": "Bearer",
        "mfa_enabled": bool(user.mfa_enabled),
        "mfa_setup_required": bool(getattr(get_settings(), "admin_mfa_required", False) and not user.mfa_enabled),
        "user": build_user_profile(db, user),
    }
