import { BASE_URL } from '@/api/api.constants.ts';
import { BYTES_IN_MIB } from '@/constants/Bytes.ts';
import { STATUSES } from '@/constants/Statuses.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { GET_CHATS_URL, chatAttachmentsUrl } from '@/api/chats/chats.constants.ts';
import { MS_IN_SECOND, SECONDS_IN_MINUTE } from '@/constants/Time.ts';

interface AttachmentProgress {
  loaded: number;
  total: number | null;
}

type ProgressListener = (progress: AttachmentProgress) => void;

interface PendingAttachment {
  abort: AbortController;
  progress: AttachmentProgress;
  listeners: Set<ProgressListener>;
  result: Promise<Blob>;
}

type ChatPreviewInvalidator = (prefix: string, accessLost: boolean) => void;

const MAX_FILE_BYTES = 110 * BYTES_IN_MIB;
const MAX_CACHE_BYTES = 160 * BYTES_IN_MIB;
const CACHE_LIFETIME_MS = 5 * SECONDS_IN_MINUTE * MS_IN_SECOND;
const DOWNLOAD_TIMEOUT_MS = 5 * SECONDS_IN_MINUTE * MS_IN_SECOND;
const MAX_ENTRIES = 96;
const CHAT_API_PATH_PREFIX = `${BASE_URL}${GET_CHATS_URL}/`;
const ATTACHMENT_PATH_PATTERN = /^[^/]+\/attachments\/[^/]+(?:\/preview)?$/;
const entries = new Map<string, { blob: Blob; expires: number }>();
const pending = new Map<string, PendingAttachment>();
const objectUrls = new Set<string>();
const sharedUrls = new WeakMap<Blob, string>();
let cachedBlobs = new WeakSet<Blob>();
const sharedLeases = new Map<string, { blob: Blob; refs: number }>();
let storedBytes = 0;
let cacheTimer: number | undefined;
let cacheGeneration = 0;
let accountId = '';

export function attachmentSource(source: string): string | undefined {
  try {
    const url = new URL(source, window.location.origin);
    if (
      url.origin !== window.location.origin ||
      !url.pathname.startsWith(CHAT_API_PATH_PREFIX) ||
      !ATTACHMENT_PATH_PATTERN.test(url.pathname.slice(CHAT_API_PATH_PREFIX.length))
    )
      return;
    return url.pathname;
  } catch {
    return;
  }
}

function forget(source: string): void {
  const item = entries.get(source);
  if (!item) return;
  storedBytes -= item.blob.size;
  entries.delete(source);
  cachedBlobs.delete(item.blob);
  const url = sharedUrls.get(item.blob);
  if (url && sharedLeases.get(url)?.refs === 0) revokeAttachmentObjectUrl(url);
}

function scheduleCacheCleanup(): void {
  window.clearTimeout(cacheTimer);
  const next = Math.min(...Array.from(entries.values(), (entry) => entry.expires));
  cacheTimer = Number.isFinite(next)
    ? window.setTimeout(
        () => {
          for (const [source, entry] of entries) if (entry.expires <= Date.now()) forget(source);
          scheduleCacheCleanup();
        },
        Math.max(0, next - Date.now()),
      )
    : undefined;
}

function remember(source: string, blob: Blob): void {
  forget(source);
  entries.set(source, { blob, expires: Date.now() + CACHE_LIFETIME_MS });
  cachedBlobs.add(blob);
  storedBytes += blob.size;
  while (entries.size > MAX_ENTRIES || storedBytes > MAX_CACHE_BYTES) {
    const first = entries.keys().next().value;
    if (first === undefined) break;
    forget(first);
  }
  scheduleCacheCleanup();
}

const chatPreviewInvalidators = new Set<ChatPreviewInvalidator>();

export function onAttachmentChatInvalidated(callback: ChatPreviewInvalidator): void {
  chatPreviewInvalidators.add(callback);
}

export function forgetChatAttachmentCache(chatId: string, accessLost = false): void {
  const prefix = `${BASE_URL}${chatAttachmentsUrl(chatId)}/`;
  for (const source of entries.keys()) if (source.startsWith(prefix)) forget(source);
  for (const [source, item] of pending)
    if (source.startsWith(prefix)) {
      pending.delete(source);
      item.abort.abort();
    }
  for (const invalidate of chatPreviewInvalidators) invalidate(prefix, accessLost);
  scheduleCacheCleanup();
}

export function createAttachmentObjectUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  objectUrls.add(url);
  return url;
}

/**
 * Rendering the same Blob at the same URL allows the browser to reuse its
 * decoded image across the chat, profile and full-size viewer. Each view holds
 * its own lease. Downloads and video playback still use independent URLs.
 */
export function retainAttachmentImageUrl(blob: Blob): string {
  const existing = sharedUrls.get(blob);
  const lease = existing ? sharedLeases.get(existing) : undefined;
  if (existing && lease) {
    lease.refs += 1;
    return existing;
  }

  const url = createAttachmentObjectUrl(blob);
  sharedUrls.set(blob, url);
  sharedLeases.set(url, { blob, refs: 1 });
  return url;
}

function revokeAttachmentObjectUrl(url: string): void {
  const lease = sharedLeases.get(url);
  if (lease) {
    sharedLeases.delete(url);
    sharedUrls.delete(lease.blob);
  }
  if (objectUrls.delete(url)) URL.revokeObjectURL(url);
}

export function releaseAttachmentObjectUrl(url: string): void {
  const lease = sharedLeases.get(url);
  if (lease) {
    if (lease.refs > 0) lease.refs -= 1;
    if (lease.refs > 0 || cachedBlobs.has(lease.blob)) return;
  }
  revokeAttachmentObjectUrl(url);
}

export function clearAttachmentCache(): void {
  cacheGeneration += 1;
  for (const item of pending.values()) item.abort.abort();
  pending.clear();
  entries.clear();
  cachedBlobs = new WeakSet<Blob>();
  storedBytes = 0;
  window.clearTimeout(cacheTimer);
  cacheTimer = undefined;
  for (const url of objectUrls) revokeAttachmentObjectUrl(url);
}

export function attachmentCacheGeneration(): number {
  return cacheGeneration;
}

eventBus.on('user:logout', () => {
  accountId = '';
  clearAttachmentCache();
});
eventBus.on('user:login', ({ id }) => {
  accountId = id;
  clearAttachmentCache();
});
eventBus.on('auth:unauthorized', clearAttachmentCache);
eventBus.on('ws:event', ({ type, payload }) => {
  if (!payload || typeof payload !== 'object' || !('chat_id' in payload)) return;
  if (typeof payload.chat_id !== 'string') return;
  const member =
    'member' in payload && payload.member && typeof payload.member === 'object'
      ? payload.member
      : payload;
  const isRemoved =
    type === 'member.deleted' &&
    'user_id' in member &&
    member.user_id === accountId &&
    Boolean(accountId);
  if (type === 'chat.deleted' || type === 'message.deleted' || isRemoved)
    forgetChatAttachmentCache(payload.chat_id, type === 'chat.deleted' || isRemoved);
});
window.addEventListener('pagehide', clearAttachmentCache);

function emit(item: PendingAttachment, progress: AttachmentProgress): void {
  item.progress = progress;
  for (const listener of item.listeners) listener(progress);
}

async function download(source: string, item: PendingAttachment): Promise<Blob> {
  const response = await fetch(source, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: item.abort.signal,
  });
  if (response.status === STATUSES.UNAUTHORIZED) eventBus.emit('auth:unauthorized');
  if (response.status === STATUSES.FORBIDDEN) {
    const chat = source.slice(CHAT_API_PATH_PREFIX.length).split('/', 1)[0];
    if (chat) forgetChatAttachmentCache(decodeURIComponent(chat), true);
  }
  if (!response.ok || response.status === STATUSES.PARTIAL_CONTENT)
    throw new Error('Вложение недоступно');
  const length = response.headers.get('content-length');
  const encoding = response.headers.get('content-encoding');
  const declared = Number(length);
  const total =
    (!encoding || encoding === 'identity') && Number.isSafeInteger(declared) && declared > 0
      ? declared
      : null;
  if (total !== null && total > MAX_FILE_BYTES) throw new Error('Вложение слишком большое');
  emit(item, { loaded: 0, total });

  let blob: Blob;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        if (loaded > MAX_FILE_BYTES) {
          await reader.cancel();
          throw new Error('Вложение слишком большое');
        }
        chunks.push(value);
        emit(item, { loaded, total: total !== null && loaded <= total ? total : null });
      }
    } finally {
      reader.releaseLock();
    }
    blob = new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
  } else {
    blob = await response.blob();
    if (blob.size > MAX_FILE_BYTES) throw new Error('Вложение слишком большое');
  }

  if (item.abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!blob.size || (total !== null && blob.size !== total)) throw new Error('Неполное вложение');
  emit(item, { loaded: blob.size, total: blob.size });
  return blob;
}

/** Synchronous, in-memory lookup within the current authenticated cache. */
export function cachedAttachmentBlob(rawSource: string): Blob | undefined {
  const source = attachmentSource(rawSource);
  const cached = source && entries.get(source);
  if (!source || !cached) return;
  if (cached.expires <= Date.now()) {
    forget(source);
    return;
  }
  entries.delete(source);
  entries.set(source, cached);
  return cached.blob;
}

export async function getAttachmentBlob(
  rawSource: string,
  onProgress?: ProgressListener,
): Promise<Blob> {
  const source = attachmentSource(rawSource);
  if (!source) throw new Error('Вложение недоступно');

  const cached = cachedAttachmentBlob(source);
  if (cached) {
    onProgress?.({ loaded: cached.size, total: cached.size });
    return cached;
  }
  let item = pending.get(source);
  if (!item) {
    const abort = new AbortController();
    const listeners = new Set<ProgressListener>();
    const timer = window.setTimeout(() => abort.abort(), DOWNLOAD_TIMEOUT_MS);
    const next: PendingAttachment = {
      abort,
      listeners,
      progress: { loaded: 0, total: null },
      result: Promise.resolve().then(async () => {
        try {
          const blob = await download(source, next);
          if (abort.signal.aborted || pending.get(source) !== next)
            throw new DOMException('Aborted', 'AbortError');
          remember(source, blob);
          return blob;
        } finally {
          window.clearTimeout(timer);
          if (pending.get(source) === next) pending.delete(source);
        }
      }),
    };
    item = next;
    pending.set(source, next);
  }
  if (onProgress) {
    item.listeners.add(onProgress);
    onProgress(item.progress);
  }
  try {
    return await item.result;
  } finally {
    if (onProgress) item.listeners.delete(onProgress);
  }
}
