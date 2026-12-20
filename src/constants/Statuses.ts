type Statuses =
  | 'OK'
  | 'CREATED'
  | 'NO_CONTENT'
  | 'PARTIAL_CONTENT'
  | 'MULTIPLE_CHOICES'
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL_SERVER_ERROR';
export const STATUSES: Record<Statuses, number> = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  PARTIAL_CONTENT: 206,
  MULTIPLE_CHOICES: 300,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL_SERVER_ERROR: 500,
};

export function isSuccessfulHttpStatus(status: number): boolean {
  return status >= STATUSES.OK && status < STATUSES.MULTIPLE_CHOICES;
}
