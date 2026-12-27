import logging
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
STRICT_ENVS = ("staging", "production")
SECRET_FIELDS = ("JWT_SECRET_KEY", "ADMIN_JWT_SECRET_KEY", "REFUND_PREVIEW_SECRET", "MOCK_GATEWAY_SECRET")
MIN_SECRET_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8-sig",
        extra="ignore",
    )

    APP_ENV: Literal["dev", "staging", "production", "test"] = "production"
    DATABASE_URL: str = f"sqlite:///{(BACKEND_ROOT / 'disansong.db').as_posix()}"
    # Stage 1 & 2: Optional Read Replica & dedicated Admin DB role URLs.
    # Leave empty to fall back cleanly to DATABASE_URL (with isolated Postgres pools).
    DATABASE_READ_URL: str = ""
    DATABASE_ADMIN_URL: str = ""

    # Stage 1: Per-role pool limits & statement timeouts (ms, Postgres only).
    # Unset pool size/overflow fields auto-select SERVERLESS vs long-lived defaults.
    DB_OLTP_POOL_SIZE: int = 5
    DB_OLTP_MAX_OVERFLOW: int = 10
    DB_OLTP_STATEMENT_TIMEOUT_MS: int = 5000
    DB_READ_POOL_SIZE: int = 3
    DB_READ_MAX_OVERFLOW: int = 5
    DB_READ_STATEMENT_TIMEOUT_MS: int = 15000
    DB_ADMIN_POOL_SIZE: int = 2
    DB_ADMIN_MAX_OVERFLOW: int = 2
    DB_ADMIN_STATEMENT_TIMEOUT_MS: int = 15000
    DB_POOL_TIMEOUT_SECONDS: float = 3.0

    # Stage 2: Optional Redis / Upstash REST cache & distributed rate limiting
    REDIS_URL: str = ""
    UPSTASH_REDIS_REST_URL: str = ""
    UPSTASH_REDIS_REST_TOKEN: str = ""
    KV_REST_API_URL: str = ""
    KV_REST_API_TOKEN: str = ""
    CACHE_ENABLED: bool = True
    CACHE_PUBLIC_TTL_SECONDS: int = 30
    CACHE_ANALYTICS_TTL_SECONDS: int = 45

    # Housekeeping & Observability
    # None -> auto: True on local/test (immediate consistency), False on serverless (offloaded to /internal/run-jobs).
    SYNC_HOUSEKEEPING_ON_READ: bool | None = None
    # None -> auto: True in dev/test, False in staging (override explicitly for benchmarks), always False in production.
    TIMING_HEADERS_ENABLED: bool | None = None
    SLOW_REQUEST_THRESHOLD_MS: int = 500
    SLOW_QUERY_COUNT_THRESHOLD: int = 25
    # None -> auto: True in production (fail closed with 503 if distributed limiter fails), False elsewhere.
    RATE_LIMIT_FAIL_CLOSED: bool | None = None

    PAYMENT_GATEWAY: Literal["mock", "momo", "zalopay", "vnpay"] = "mock"
    # None -> auto: allowed in dev/test/staging when PAYMENT_GATEWAY='mock'; always False in production.
    # Set ALLOW_DEMO_PAY=false on staging to disable the demo-pay shortcut explicitly.
    ALLOW_DEMO_PAY: bool | None = None

    # Serverless (e.g. Vercel): no in-process scheduler and no local-disk uploads.
    # Jobs are triggered externally via POST /internal/run-jobs (X-Jobs-Secret).
    SERVERLESS: bool = False
    BACKGROUND_SCHEDULER_ENABLED: bool = True
    JOBS_SECRET: str = ""
    BLOB_STORE_ID: str = ""
    BLOB_READ_WRITE_TOKEN: str = ""

    # Separate secrets per domain (Architecture §9.2)
    JWT_SECRET_KEY: str = "dev-public-jwt-secret-change-in-production-32bytes"
    ADMIN_JWT_SECRET_KEY: str = "dev-admin-jwt-secret-change-in-production-32bytes"
    REFUND_PREVIEW_SECRET: str = "dev-refund-preview-hmac-secret-change-in-prod"
    MOCK_GATEWAY_SECRET: str = "dev-mock-gateway-webhook-hmac-secret"
    # Dedicated key (>= 32 chars) for AES-256-GCM PII encryption at rest (decoupled from JWT_SECRET_KEY).
    # Comma-separated PII_PREVIOUS_ENCRYPTION_KEYS allows zero-downtime key rotation.
    PII_ENCRYPTION_KEY: str = ""
    PII_PREVIOUS_ENCRYPTION_KEYS: str = ""
    # None -> auto: True in staging/production (mandatory Admin TOTP MFA), False in dev/test unless set.
    ADMIN_MFA_REQUIRED: bool | None = None

    CHECKIN_KEY_ID: str = "checkin-key-v1"
    CHECKIN_SIGNING_PRIVATE_KEY_PEM: str = ""

    ADMIN_ALLOWED_CIDRS: str = "127.0.0.1/32,::1/128"
    TRUSTED_PROXY_CIDRS: str = "127.0.0.1/32,::1/128"
    # Comma-separated platform-sanitized IP headers trusted when SERVERLESS=true.
    # Excludes spoofable x-real-ip by default; set empty to fail closed to peer IP.
    SERVERLESS_TRUSTED_IP_HEADERS: str = "x-vercel-forwarded-for"

    PUBLIC_WEB_URL: str = "http://localhost:3000"
    ADMIN_WEB_URL: str = "http://localhost:3001"
    UPLOADS_DIR: str = str(BACKEND_ROOT / "uploads")

    # AI Assistant (provider-neutral OpenAI-compatible; default Vercel AI Gateway free tier)
    AI_ENABLED: bool = False
    AI_BASE_URL: str = "https://ai-gateway.vercel.sh/v1"
    AI_API_KEY: str = ""
    AI_GATEWAY_API_KEY: str = ""
    AI_CHAT_MODEL: str = ""
    AI_FALLBACK_MODELS: str = ""
    AI_EMBED_MODEL: str = ""
    AI_EMBED_DIM: int = 1536
    AI_DAILY_TOKEN_LIMIT_PER_USER: int = 20000
    AI_ANONYMOUS_DAILY_TOKEN_LIMIT: int = 40000
    AI_ANONYMOUS_IP_DAILY_SEARCH_LIMIT: int = 60
    AI_GLOBAL_DAILY_TOKEN_LIMIT: int = 400000
    AI_TIMEOUT_SECONDS: int = 25

    @property
    def ai_fallback_models_list(self) -> list[str]:
        return [m.strip() for m in self.AI_FALLBACK_MODELS.split(",") if m.strip()]

    @property
    def sync_housekeeping_on_read(self) -> bool:
        if self.SYNC_HOUSEKEEPING_ON_READ is not None:
            return bool(self.SYNC_HOUSEKEEPING_ON_READ)
        return not self.SERVERLESS

    @property
    def timing_headers_enabled(self) -> bool:
        if self.APP_ENV == "production":
            return False
        if self.TIMING_HEADERS_ENABLED is not None:
            return bool(self.TIMING_HEADERS_ENABLED)
        return self.APP_ENV in ("dev", "test")

    @property
    def rate_limit_fail_closed(self) -> bool:
        if self.RATE_LIMIT_FAIL_CLOSED is not None:
            return bool(self.RATE_LIMIT_FAIL_CLOSED)
        return self.APP_ENV == "production"

    @property
    def admin_mfa_required(self) -> bool:
        if self.ADMIN_MFA_REQUIRED is not None:
            return bool(self.ADMIN_MFA_REQUIRED)
        return self.APP_ENV in STRICT_ENVS

    @property
    def demo_pay_allowed(self) -> bool:
        if self.APP_ENV == "production" or self.PAYMENT_GATEWAY != "mock":
            return False
        if self.ALLOW_DEMO_PAY is not None:
            return bool(self.ALLOW_DEMO_PAY)
        return self.APP_ENV in ("dev", "test", "staging")

    @field_validator("CHECKIN_SIGNING_PRIVATE_KEY_PEM")
    @classmethod
    def _unescape_pem_newlines(cls, v: str) -> str:
        # Env UIs / .env files often hold the PEM on one line with literal "\n".
        return v.replace("\\n", "\n") if "\\n" in v and "\n" not in v else v

    @model_validator(mode="after")
    def validate_prod_safety(self) -> "Settings":
        if self.DB_POOL_TIMEOUT_SECONDS <= 0:
            raise ValueError("DB_POOL_TIMEOUT_SECONDS must be > 0.")
        pool_defaults = (
            {
                "DB_OLTP_POOL_SIZE": 2,
                "DB_OLTP_MAX_OVERFLOW": 3,
                "DB_READ_POOL_SIZE": 1,
                "DB_READ_MAX_OVERFLOW": 1,
                "DB_ADMIN_POOL_SIZE": 1,
                "DB_ADMIN_MAX_OVERFLOW": 1,
            }
            if self.SERVERLESS
            else {
                "DB_OLTP_POOL_SIZE": 5,
                "DB_OLTP_MAX_OVERFLOW": 10,
                "DB_READ_POOL_SIZE": 3,
                "DB_READ_MAX_OVERFLOW": 5,
                "DB_ADMIN_POOL_SIZE": 2,
                "DB_ADMIN_MAX_OVERFLOW": 2,
            }
        )
        for field_name, default_val in pool_defaults.items():
            if field_name not in self.model_fields_set:
                object.__setattr__(self, field_name, default_val)
        if self.APP_ENV == "production" and self.PAYMENT_GATEWAY == "mock":
            raise ValueError("PAYMENT_GATEWAY='mock' is forbidden in production.")
        if self.APP_ENV in STRICT_ENVS:
            self._require_strong_secrets()
            self._validate_cors_origins()
            if self.SERVERLESS and len(self.JOBS_SECRET) < MIN_SECRET_LENGTH:
                raise ValueError(
                    f"JOBS_SECRET is required (>= {MIN_SECRET_LENGTH} chars) when SERVERLESS=true in {self.APP_ENV}."
                )
            if not self.CHECKIN_SIGNING_PRIVATE_KEY_PEM:
                raise ValueError(
                    f"CHECKIN_SIGNING_PRIVATE_KEY_PEM is required when APP_ENV={self.APP_ENV}."
                )
        elif not self.CHECKIN_SIGNING_PRIVATE_KEY_PEM:
            self.CHECKIN_SIGNING_PRIVATE_KEY_PEM = _load_or_create_dev_ec_key()
        if not self.AI_API_KEY and self.AI_GATEWAY_API_KEY:
            self.AI_API_KEY = self.AI_GATEWAY_API_KEY
        if not self.UPSTASH_REDIS_REST_URL and self.KV_REST_API_URL:
            self.UPSTASH_REDIS_REST_URL = self.KV_REST_API_URL
        if not self.UPSTASH_REDIS_REST_TOKEN and self.KV_REST_API_TOKEN:
            self.UPSTASH_REDIS_REST_TOKEN = self.KV_REST_API_TOKEN
        if self.AI_ENABLED:
            missing: list[str] = []
            if not self.AI_API_KEY.strip():
                missing.append("AI_API_KEY / AI_GATEWAY_API_KEY")
            if not self.AI_CHAT_MODEL.strip():
                missing.append("AI_CHAT_MODEL")
            if not self.AI_EMBED_MODEL.strip():
                missing.append("AI_EMBED_MODEL")
            if self.AI_EMBED_DIM <= 0:
                missing.append("AI_EMBED_DIM (> 0)")
            if missing:
                raise ValueError(
                    "AI_ENABLED=true requires valid AI configuration: " + ", ".join(missing)
                )
        return self

    def _require_strong_secrets(self) -> None:
        """Fail closed: staging/production must not run on repo defaults or weak/reused secrets."""
        problems: list[str] = []
        for name in SECRET_FIELDS:
            value = getattr(self, name)
            if value == type(self).model_fields[name].default or len(value) < MIN_SECRET_LENGTH:
                problems.append(f"{name} is a default value or shorter than {MIN_SECRET_LENGTH} chars")
        if self.JWT_SECRET_KEY == self.ADMIN_JWT_SECRET_KEY:
            problems.append("ADMIN_JWT_SECRET_KEY must differ from JWT_SECRET_KEY")
        pii_key = (self.PII_ENCRYPTION_KEY or "").strip()
        if pii_key:
            if len(pii_key) < MIN_SECRET_LENGTH or pii_key.startswith("replace-with-"):
                problems.append(
                    f"PII_ENCRYPTION_KEY is a placeholder or shorter than {MIN_SECRET_LENGTH} chars"
                )
        else:
            logging.getLogger("disansong.security").warning(
                "security_event action=PII_KEY_FALLBACK env=%s msg='PII_ENCRYPTION_KEY is unset; set a dedicated key so rotating JWT_SECRET_KEY never breaks PII decryption'",
                self.APP_ENV,
            )
        if problems:
            raise ValueError(f"Unsafe secrets for APP_ENV={self.APP_ENV}: " + "; ".join(problems))

    def _validate_cors_origins(self) -> None:
        """Reject wildcard, malformed, or non-HTTPS public origins in staging/production."""
        problems: list[str] = []
        localhost_hosts = {"localhost", "127.0.0.1", "::1"}
        for name in ("PUBLIC_WEB_URL", "ADMIN_WEB_URL"):
            raw = (getattr(self, name) or "").strip()
            if not raw or "*" in raw:
                problems.append(f"{name} must not be empty or contain wildcards")
                continue
            parsed = urlparse(raw)
            if (
                parsed.scheme not in ("http", "https")
                or not parsed.netloc
                or not parsed.hostname
                or parsed.path not in ("", "/")
                or parsed.params
                or parsed.query
                or parsed.fragment
            ):
                problems.append(f"{name} must be an exact origin (http(s)://host[:port])")
                continue
            if parsed.hostname not in localhost_hosts and parsed.scheme != "https":
                problems.append(f"{name} must use https in APP_ENV={self.APP_ENV}")
                continue
            setattr(self, name, f"{parsed.scheme}://{parsed.netloc}")
        if problems:
            raise ValueError(f"Unsafe CORS origins for APP_ENV={self.APP_ENV}: " + "; ".join(problems))


def _load_or_create_dev_ec_key() -> str:
    key_path = BACKEND_ROOT / ".dev_checkin_key.pem"
    if key_path.exists():
        return key_path.read_text(encoding="utf-8")
    private_key = ec.generate_private_key(ec.SECP256R1())
    pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    key_path.write_text(pem, encoding="utf-8")
    return pem


@lru_cache
def get_settings() -> Settings:
    return Settings()
