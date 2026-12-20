export interface UserProfile {
  id: string;
  nickname: string;
}

export interface User {
  id: string;
  email: string;
  phone_number: string | null;
  profile: UserProfile;
}

export interface RegisterData {
  email: string;
  password: string;
  nickname: string;
  first_name: string;
  phone_number?: string | null;
}

export interface LoginData {
  email: string;
  password: string;
}

export interface CurrentUser {
  id: string;
  name: string;
}

export interface LoginFieldConfig {
  id: string;
  name: string;
  type: keyof LoginData;
  label: string;
  placeholder: string;
  value: string;
  error: string;
}

export type LoginFieldErrors = Partial<Record<keyof LoginData, string>>;

export interface RegisterFormData {
  first_name: string;
  nickname: string;
  email: string;
  password: string;
}

export type RegisterField = keyof RegisterFormData;

export type RegisterFieldErrors = Partial<Record<RegisterField, string>>;

export type LoginField = keyof LoginData;

export interface RegistrationChallenge {
  registration_id: string;
  email: string;
  expires_at: string;
  resend_at: string;
}
