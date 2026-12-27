"""Generate the production secrets once, into a local file (values are never printed).

    python -m src.gen_secrets            # writes backend/.secrets/secrets.env (mode 600)

Use the SAME values in the Vercel API project and in the local backend/.env (Admin).
Keep CHECKIN_SIGNING_PRIVATE_KEY_PEM fixed: rotating it invalidates every issued QR.
"""
import secrets
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from src.common.config import BACKEND_ROOT

SECRET_NAMES = (
    "JWT_SECRET_KEY",
    "ADMIN_JWT_SECRET_KEY",
    "REFUND_PREVIEW_SECRET",
    "MOCK_GATEWAY_SECRET",
    "JOBS_SECRET",
    "PII_ENCRYPTION_KEY",
)
OUT_FILE = BACKEND_ROOT / ".secrets" / "secrets.env"


def generate() -> dict[str, str]:
    values = {name: secrets.token_urlsafe(48) for name in SECRET_NAMES}  # 64 chars each, all distinct
    pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    values["CHECKIN_SIGNING_PRIVATE_KEY_PEM"] = pem.strip().replace("\n", "\\n")
    return values


def main() -> int:
    if OUT_FILE.exists():
        print(f"refusing to overwrite {OUT_FILE} (delete it first if you really want new secrets)", file=sys.stderr)
        return 1
    OUT_FILE.parent.mkdir(mode=0o700, exist_ok=True)
    lines = [f'{k}="{v}"' if "\\n" in v else f"{k}={v}" for k, v in generate().items()]
    OUT_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    OUT_FILE.chmod(0o600)
    print(f"wrote {OUT_FILE}")
    print("Copy these variables into the Vercel API project AND backend/.env (Admin). Never commit this file.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
