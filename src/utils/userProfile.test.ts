import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessGameLogin,
  isVipAzxOwner,
  normalizeGameUid,
  normalizeGender,
  normalizeUserName,
  validateUserProfileInput,
} from './userProfile';

test('VIP AZAAN X PRIME detection normalizes spacing and case accurately', () => {
  assert.equal(normalizeUserName('  azaan   x   prime  '), 'azaan x prime');
  assert.equal(isVipAzxOwner('AZAAN X PRIME'), true);
  assert.equal(isVipAzxOwner('  azaan   x   prime '), true);
  assert.equal(isVipAzxOwner('Azaan  X  Prime'), true);
  assert.equal(isVipAzxOwner('AZX OWNER'), false);
  assert.equal(isVipAzxOwner('MANMOHAN SINGH'), false);
  assert.equal(isVipAzxOwner('Rahul Singh'), false);
  assert.equal(isVipAzxOwner('AZAAN'), false);
  assert.equal(isVipAzxOwner(''), false);
});

test('validateUserProfileInput enforces non-empty name, valid gender, and AZAAN X PRIME VIP login gate', () => {
  assert.equal(validateUserProfileInput({ name: 'A', gender: 'Male' }).ok, false);
  assert.equal(validateUserProfileInput({ name: 'Rahul Kumar', gender: '' }).ok, false);
  assert.equal(validateUserProfileInput({ name: 'Rahul Kumar', gender: 'Unknown' }).ok, false);

  const regular = validateUserProfileInput({ name: '  Rahul   Kumar ', gender: 'male' });
  assert.equal(regular.ok, true);
  if (regular.ok) {
    assert.equal(regular.name, 'Rahul Kumar');
    assert.equal(regular.gender, 'Male');
    assert.equal(regular.isVipAzxOwner, false);
  }

  const legacy = validateUserProfileInput({ name: 'AZX OWNER', gender: 'Male' });
  assert.equal(legacy.ok, true);
  if (legacy.ok) {
    assert.equal(legacy.isVipAzxOwner, false);
    assert.equal(canAccessGameLogin(legacy), false);
  }

  const vip = validateUserProfileInput({ name: 'azaan x prime', gender: 'Male' });
  assert.equal(vip.ok, true);
  if (vip.ok) {
    assert.equal(vip.isVipAzxOwner, true);
    assert.equal(canAccessGameLogin(vip), true);
  }
  assert.equal(canAccessGameLogin({ isVipAzxOwner: false, name: 'Rahul Kumar' }), false);
  assert.equal(canAccessGameLogin({ isVipAzxOwner: false, name: 'AZX OWNER' }), false);
  assert.equal(canAccessGameLogin(null), false);
});

test('normalizeGender and normalizeGameUid sanitize values accurately', () => {
  assert.equal(normalizeGender('Male'), 'Male');
  assert.equal(normalizeGender('FEMALE'), 'Female');
  assert.equal(normalizeGender('other'), 'Other');
  assert.equal(normalizeGender('invalid'), null);

  assert.equal(normalizeGameUid(' 8492011 '), '8492011');
  assert.equal(normalizeGameUid('0'), '');
  assert.equal(normalizeGameUid('null'), '');
  assert.equal(normalizeGameUid('undefined'), '');
});
