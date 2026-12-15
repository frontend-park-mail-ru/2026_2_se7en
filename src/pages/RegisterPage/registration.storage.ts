import type { RegistrationChallenge } from '@/api/auth/auth.types.ts';

const STORAGE_KEY = 'svyaz:pending-registration';

export function readRegistration(): RegistrationChallenge | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    if (
      value &&
      typeof value.registration_id === 'string' &&
      typeof value.email === 'string' &&
      typeof value.expires_at === 'string' &&
      typeof value.resend_at === 'string' &&
      Number.isFinite(Date.parse(value.expires_at)) &&
      Number.isFinite(Date.parse(value.resend_at))
    )
      return value as RegistrationChallenge;
  } catch {
    return null;
  }
  return null;
}

export function saveRegistration(value: RegistrationChallenge | null): void {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
}
