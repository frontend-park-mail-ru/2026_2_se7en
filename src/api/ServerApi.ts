import { BASE_URL } from '@/api/api.constants.ts';
import { STATUSES } from '@/constants/Statuses';
import { eventBus } from '@/helpers/EventBus';
import { ApiError, type ApiResult, ApiSuccess, type ErrorData } from '@/api/ApiResponse.ts';
import { CSRF_HEADER, CSRF_URL, SAFE_METHODS } from '@/api/csrf.constants.ts';
import { ERROR_CODES, ERROR_MESSAGES } from '@/api/error.constants.ts';
import { LOGIN_URL, REGISTER_URL } from '@/api/auth/auth.constants.ts';

interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'headers' | 'credentials'> {
  body?: unknown;
  headers?: HeadersInit;
  contentType?: string;
  skipAuthRedirect?: boolean;
  skipCsrf?: boolean;
}

/** Формат ответа GET /csrf. */
interface CSRFTokenResponse {
  csrf_token: string;
}

/**
 * Базовый класс для выполнения HTTP-запросов к серверу.
 */
export class ServerApi {
  private static readonly requestTimeoutMs = 30_000;
  private static csrfToken: string | null = null;
  private static csrfTokenExpiresAt = 0;
  private static csrfTokenRequest: Promise<string | null> | null = null;
  private static csrfGeneration = 0;

  static clearCsrfToken(): void {
    this.csrfGeneration += 1;
    this.csrfToken = null;
    this.csrfTokenExpiresAt = 0;
    this.csrfTokenRequest = null;
  }

  private static async withRequestTimeout<T>(
    request: (signal: AbortSignal) => Promise<T>,
    externalSignal?: AbortSignal | null,
  ): Promise<T> {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), this.requestTimeoutMs);
    const abortFromExternalSignal = (): void => controller.abort();

    if (externalSignal?.aborted) {
      controller.abort();
    } else {
      externalSignal?.addEventListener('abort', abortFromExternalSignal, { once: true });
    }

    try {
      return await request(controller.signal);
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', abortFromExternalSignal);
    }
  }

  private static async getCsrfToken(): Promise<string | null> {
    if (this.csrfToken && Date.now() < this.csrfTokenExpiresAt) return this.csrfToken;
    if (this.csrfTokenRequest) return this.csrfTokenRequest;

    const generation = this.csrfGeneration;
    const request = (async () => {
      try {
        return await this.withRequestTimeout(async (signal) => {
          const response = await fetch(`${BASE_URL}${CSRF_URL}`, {
            credentials: 'include',
            cache: 'no-store',
            signal,
          });
          if (!response.ok) return null;
          const data = (await response.json()) as Partial<CSRFTokenResponse> | null;
          if (!data || typeof data.csrf_token !== 'string') {
            return null;
          }
          if (generation !== this.csrfGeneration) return null;
          this.csrfToken = data.csrf_token;
          // Токен backend действует 24 часа; обновляем его с запасом.
          this.csrfTokenExpiresAt = Date.now() + 23 * 60 * 60 * 1000;
          return this.csrfToken;
        });
      } catch {
        return null;
      }
    })();
    this.csrfTokenRequest = request;

    try {
      return await request;
    } finally {
      if (this.csrfTokenRequest === request) this.csrfTokenRequest = null;
    }
  }

  /**
   * Выполняет запрос и возвращает успешный результат
   * либо объект ошибки.
   */
  static async _request<T = unknown>(
    endpoint: string,
    options: ApiRequestOptions = {},
  ): Promise<ApiResult<T>> {
    const url = `${BASE_URL}${endpoint}`;

    const headers = new Headers(options.headers);

    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

    if (!headers.has('Content-Type') && !isFormData) {
      headers.set('Content-Type', options.contentType ?? 'application/json');
    }

    const { body, skipAuthRedirect, skipCsrf, ...restOptions } = options;

    const config: RequestInit = {
      ...restOptions,
      headers,
      credentials: 'include',
      cache: 'no-store',
    };

    if (options.body !== undefined) {
      config.body = isFormData ? <FormData>options.body : JSON.stringify(options.body);
    }

    try {
      const method = (options.method ?? 'GET').toUpperCase();
      const isPublicAuthRequest =
        method === 'POST' && (endpoint === LOGIN_URL || endpoint === REGISTER_URL);
      const requiresCsrf = !SAFE_METHODS.includes(method) && !isPublicAuthRequest;
      const sessionGeneration = ServerApi.csrfGeneration;
      if (requiresCsrf) {
        const csrf = await ServerApi.getCsrfToken();
        if (!csrf || sessionGeneration !== ServerApi.csrfGeneration) {
          return new ApiError(
            ERROR_CODES.UNKNOWN_ERROR,
            ERROR_MESSAGES[ERROR_CODES.UNKNOWN_ERROR],
            STATUSES.INTERNAL_SERVER_ERROR,
          );
        }
        headers.set(CSRF_HEADER, csrf);
      }

      const send = (): Promise<{ response: Response; data: unknown }> =>
        ServerApi.withRequestTimeout(async (signal) => {
          const response = await fetch(url, { ...config, signal });
          const data =
            response.headers.get('content-type')?.includes('application/json') &&
            response.status !== STATUSES.NO_CONTENT
              ? await response.json().catch(() => null)
              : null;
          return { response, data };
        }, config.signal);

      let { response, data: responseData } = await send();
      if (
        requiresCsrf &&
        response.status === 403 &&
        (responseData as ErrorData | null)?.message === 'Invalid CSRF token' &&
        sessionGeneration === ServerApi.csrfGeneration
      ) {
        if (ServerApi.csrfToken === headers.get(CSRF_HEADER)) {
          ServerApi.csrfToken = null;
        }
        const csrf = await ServerApi.getCsrfToken();
        if (csrf && sessionGeneration === ServerApi.csrfGeneration) {
          headers.set(CSRF_HEADER, csrf);
          ({ response, data: responseData } = await send());
        }
      }

      if (response.ok) {
        return new ApiSuccess<T>(responseData as T, response.status);
      }

      const errorData: ErrorData =
        responseData && typeof responseData === 'object' ? (responseData as ErrorData) : {};

      if (
        response.status === STATUSES.UNAUTHORIZED &&
        sessionGeneration === ServerApi.csrfGeneration
      ) {
        this.clearCsrfToken();
        if (!skipAuthRedirect) eventBus.emit('auth:unauthorized');
      }

      return new ApiError(
        errorData.code ?? ERROR_CODES.UNKNOWN_ERROR,
        errorData.message ?? ERROR_MESSAGES[ERROR_CODES.UNKNOWN_ERROR],
        response.status,
        errorData.details,
      );
    } catch {
      return new ApiError(ERROR_CODES.NETWORK_ERROR, ERROR_MESSAGES[ERROR_CODES.NETWORK_ERROR], 0);
    }
  }
}
