export const PROVIDER_REJECT_LOCKED_REASON =
  'Hồ sơ đã phê duyệt không thể từ chối — vui lòng dùng Khóa hoặc Xóa tài khoản tại mục Người dùng.';

export function canRejectProviderVerification(verificationStatus?: string): boolean {
  return verificationStatus !== 'approved';
}

export function getProviderApproveLabel(
  verificationStatus?: string,
  isModal: boolean = false
): string {
  if (verificationStatus === 'approved') {
    return 'Lưu chiết khấu';
  }
  return isModal ? 'Duyệt hồ sơ' : 'Duyệt';
}
