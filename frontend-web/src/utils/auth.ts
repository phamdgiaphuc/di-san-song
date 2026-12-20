import type { UserRole } from '../types/domain';

export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  const digitsOnly = trimmed.replace(/[\s().-]/g, '');
  if (digitsOnly.startsWith('+84')) {
    return '0' + digitsOnly.slice(3);
  }
  if (digitsOnly.startsWith('84') && digitsOnly.length >= 10) {
    return '0' + digitsOnly.slice(2);
  }
  return digitsOnly;
}

export function normalizeCccd(raw: string): string {
  return raw.replace(/[\s.-]/g, '').trim();
}

export function validateCccd(
  raw: string,
  options: { required?: boolean } = { required: true }
): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeCccd(raw);
  if (!normalized) {
    if (options.required === false) {
      return { valid: true, normalized: '' };
    }
    return {
      valid: false,
      normalized,
      error: 'Vui lòng nhập số Căn cước công dân (CCCD).',
    };
  }
  if (!/^\d{12}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Số CCCD phải gồm đúng 12 chữ số.',
    };
  }
  if (/^(\d)\1{11}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Số CCCD không hợp lệ (không được gồm 12 chữ số giống nhau).',
    };
  }
  return { valid: true, normalized };
}

export function validatePhoneInput(
  raw: string,
  options: { allowEmail?: boolean } = { allowEmail: true }
): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizePhone(raw);
  if (!normalized) {
    return { valid: false, normalized, error: 'Vui lòng nhập số điện thoại.' };
  }
  if (options.allowEmail !== false && normalized.includes('@')) {
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
    return emailOk
      ? { valid: true, normalized }
      : { valid: false, normalized, error: 'Email không hợp lệ.' };
  }
  const phoneOk = /^0\d{9,10}$/.test(normalized);
  if (!phoneOk) {
    return {
      valid: false,
      normalized,
      error: 'Số điện thoại cần bắt đầu bằng 0 hoặc +84 và gồm 10–11 chữ số.',
    };
  }
  return { valid: true, normalized };
}

export function getRoleLandingRoute(role: UserRole): string {
  return role === 'provider' ? '/provider' : '/journey';
}
