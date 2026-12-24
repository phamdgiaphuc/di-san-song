import assert from 'node:assert/strict';
import test from 'node:test';
import { canRejectProviderVerification, getProviderApproveLabel } from './moderation.ts';

test('approved providers cannot be rejected and show commission-save label instead', () => {
  assert.equal(canRejectProviderVerification('pending'), true);
  assert.equal(canRejectProviderVerification('rejected'), true);
  assert.equal(canRejectProviderVerification('approved'), false);

  assert.equal(getProviderApproveLabel('pending', false), 'Duyệt');
  assert.equal(getProviderApproveLabel('pending', true), 'Duyệt hồ sơ');
  assert.equal(getProviderApproveLabel('approved', false), 'Lưu chiết khấu');
  assert.equal(getProviderApproveLabel('approved', true), 'Lưu chiết khấu');
});
