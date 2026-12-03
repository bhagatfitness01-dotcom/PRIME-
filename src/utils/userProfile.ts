export type UserGender = 'Male' | 'Female' | 'Other';

export type UserStageLabel = 'profile' | 'register' | 'add_balance' | 'result';

export function normalizeUserName(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

export function normalizeGameUid(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean || clean === '0' || clean.toLowerCase() === 'null' || clean.toLowerCase() === 'undefined') {
    return '';
  }
  return clean;
}

export function isVipAzaanXPrime(rawName: string | null | undefined): boolean {
  return normalizeUserName(rawName).toUpperCase() === 'AZAAN X PRIME';
}

export function isVipAzxOwner(rawName: string | null | undefined): boolean {
  return isVipAzaanXPrime(rawName);
}

export function normalizeGender(raw: string | null | undefined): UserGender | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (clean === 'male' || clean === 'm') return 'Male';
  if (clean === 'female' || clean === 'f') return 'Female';
  if (clean === 'other' || clean === 'o') return 'Other';
  return null;
}

export function validateUserProfileInput(input: {
  name?: string | null;
  gender?: string | null;
}):
  | { ok: true; name: string; gender: UserGender; isVipAzxOwner: boolean }
  | { ok: false; error: string } {
  const cleanName = normalizeUserName(input.name);
  if (cleanName.length < 2) {
    return { ok: false, error: 'Please enter your full name (at least 2 characters).' };
  }
  if (cleanName.length > 60) {
    return { ok: false, error: 'Name must be 60 characters or fewer.' };
  }
  const cleanGender = normalizeGender(input.gender);
  if (!cleanGender) {
    return { ok: false, error: 'Please select your gender.' };
  }
  return {
    ok: true,
    name: cleanName,
    gender: cleanGender,
    isVipAzxOwner: isVipAzxOwner(cleanName),
  };
}

export function canAccessGameLogin(
  profile?: { isVipAzxOwner?: boolean; name?: string | null } | null
): boolean {
  if (!profile) return false;
  if (profile.isVipAzxOwner === true) return true;
  return isVipAzxOwner(profile.name);
}
