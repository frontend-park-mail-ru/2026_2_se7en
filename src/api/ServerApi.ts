import { PUBLIC_AUTH_URLS } from '@/api/auth/auth.constants.ts';
import { eventBus } from '@/helpers/EventBus';
import { ApiError, type ApiResult, ApiSuccess, type ErrorData } from '@/api/ApiResponse.ts';
import { BASE_URL, REQUEST_TIMEOUT_MS } from '@/api/api.constants.ts';
import {
  CSRF_HEADER,
  CSRF_TOKEN_REFRESH_MS,
  CSRF_URL,
  SAFE_METHODS,
} from '@/api/csrf.constants.ts';
import { ERROR_CODES, ERROR_MESSAGES } from '@/api/error.constants.ts';
import { STATUSES, isSuccessfulHttpStatus } from '@/constants/Statuses.ts';

interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'headers' | 'credentials'> {
  body?: unknown;
  headers?: HeadersInit;
  contentType?: string;
  skipAuthRedirect?: boolean;
  timeoutMs?: number;
  onUploadProgress?: (loaded: number, total: number) => void;
}

/** Формат ответа GET /csrf. */
interface CSRFTokenResponse {
  csrf_token: string;
}

/**
 * Базовый класс для выполнения HTTP-запросов к серверу.
 */
export class ServerApi {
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
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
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
          this.csrfTokenExpiresAt = Date.now() + CSRF_TOKEN_REFRESH_MS;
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

  private static sendUpload(
    url: string,
    method: string,
    headers: Headers,
    body: FormData,
    signal: AbortSignal,
    onProgress: (loaded: number, total: number) => void,
  ): Promise<{ response: Pick<Response, 'ok' | 'status'>; data: unknown }> {
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));

    const xhr = new XMLHttpRequest();
    const abort = (): void => xhr.abort();
    return new Promise<{ response: Pick<Response, 'ok' | 'status'>; data: unknown }>(
      (resolve, reject) => {
        xhr.upload.onprogress = (event): void =>
          onProgress(event.loaded, event.lengthComputable ? event.total : 0);
        xhr.onload = (): void => {
          let data: unknown = null;
          if (
            xhr.status !== STATUSES.NO_CONTENT &&
            xhr.getResponseHeader('content-type')?.includes('application/json')
          ) {
            try {
              data = JSON.parse(xhr.responseText);
            } catch {
              data = null;
            }
          }
          resolve({
            response: { ok: isSuccessfulHttpStatus(xhr.status), status: xhr.status },
            data,
          });
        };
        xhr.onerror = (): void => reject(new TypeError('Network error'));
        xhr.onabort = (): void => reject(new DOMException('Aborted', 'AbortError'));

        xhr.open(method, url);
        xhr.withCredentials = true;
        headers.forEach((value, name) => xhr.setRequestHeader(name, value));
        signal.addEventListener('abort', abort, { once: true });
        onProgress(0, 0);
        if (signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        xhr.send(body);
      },
    ).finally(() => signal.removeEventListener('abort', abort));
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

    const { body, skipAuthRedirect, timeoutMs, onUploadProgress, ...restOptions } = options;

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
      const isPublicAuthRequest = method === 'POST' && PUBLIC_AUTH_URLS.includes(endpoint);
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

      const send = (): Promise<{ response: Pick<Response, 'ok' | 'status'>; data: unknown }> =>
        ServerApi.withRequestTimeout(
          async (signal) => {
            if (isFormData && onUploadProgress) {
              return ServerApi.sendUpload(
                url,
                method,
                headers,
                body as FormData,
                signal,
                onUploadProgress,
              );
            }
            const response = await fetch(url, { ...config, signal });
            const data =
              response.headers.get('content-type')?.includes('application/json') &&
              response.status !== STATUSES.NO_CONTENT
                ? await response.json().catch(() => null)
                : null;
            return { response, data };
          },
          config.signal,
          timeoutMs,
        );

      let { response, data: responseData } = await send();
      if (
        requiresCsrf &&
        response.status === STATUSES.FORBIDDEN &&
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
