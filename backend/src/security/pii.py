def mask_cccd(cccd: str | None) -> str | None:
    if not cccd:
        return None
    clean = cccd.strip()
    if len(clean) <= 4:
        return "*" * len(clean)
    return ("*" * (len(clean) - 4)) + clean[-4:]


def mask_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    clean = phone.strip()
    if len(clean) <= 4:
        return "*" * len(clean)
    if len(clean) <= 6:
        return ("*" * (len(clean) - 2)) + clean[-2:]
    return clean[:3] + ("*" * (len(clean) - 6)) + clean[-3:]


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return email
    local, domain = email.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"
