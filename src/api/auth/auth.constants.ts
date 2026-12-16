const AUTH_URL = '/auth';
export const REGISTER_URL = `${AUTH_URL}/register`;
export const LOGIN_URL = `${AUTH_URL}/login`;
export const LOGOUT_URL = `${AUTH_URL}/logout`;
export const GET_CURRENT_USER_URL = `${AUTH_URL}/me`;

export const REGISTER_VERIFY_URL = `${REGISTER_URL}/verify`;
export const REGISTER_RESEND_URL = `${REGISTER_URL}/resend`;

export const PUBLIC_AUTH_URLS = [LOGIN_URL, REGISTER_URL, REGISTER_VERIFY_URL, REGISTER_RESEND_URL];
