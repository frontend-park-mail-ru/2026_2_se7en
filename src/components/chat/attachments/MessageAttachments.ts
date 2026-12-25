import './MessageAttachments.scss';
import type { Attachment } from '@/api/chats/attachments/AttachmentsApi.ts';
import { BYTES_IN_MIB } from '@/constants/Bytes.ts';
import { Button } from '@/components/core/Button.ts';
import type { MediaGeometry } from './AttachmentMediaLayout.ts';
import { attachmentIcon } from './AttachmentIcons.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { eventBus } from '@/helpers/EventBus.ts';
import { formatDurationFromMilliseconds } from '@/helpers/Time.ts';
import { formatFileSize } from '@/helpers/FileSize.ts';
import {
  ATTACHMENT_DOCUMENT_WIDTH,
  ATTACHMENT_VOICE_WIDTH,
  FALLBACK_DIMENSIONS,
  attachmentRowGeometry,
  layoutAttachmentAlbum,
  mediaGeometry,
} from './AttachmentMediaLayout.ts';
import {
  VoiceMessage,
  bindVoiceTranscriptions,
  releaseVoiceTranscriptions,
} from '@/components/chat/VoiceTranscription.ts';
import {
  attachmentCacheGeneration,
  attachmentSource,
  cachedAttachmentBlob,
  createAttachmentObjectUrl,
  getAttachmentBlob,
  onAttachmentChatInvalidated,
  releaseAttachmentObjectUrl,
  retainAttachmentImageUrl,
} from './AttachmentMediaCache.ts';
import { bindVoicePlayers, releaseVoicePlayers } from '@/components/chat/VoicePlayer.ts';

import { closeAttachmentViewer, openAttachmentImage } from './AttachmentImageViewer.ts';

type MediaAttachment = Extract<Attachment, { kind: 'image' | 'video' }>;
type MediaTile = { item: MediaAttachment; dimensions?: MediaGeometry };
type AttachmentRow = { file: Attachment } | { tiles: MediaTile[]; album: boolean };
interface PreviewLease {
  url: string;
  source: string;
  bytes: number;
}
interface TransferStatus {
  loaded: number;
  total: number | null;
}

export { closeAttachmentViewer };

const INTRINSIC_ASPECT_RATIO_RELATIVE_TOLERANCE = 0.03;

function fileAttachment(item: Attachment): string {
  const url = escapeHtml(attachmentSource(item.url) ?? '');
  const name = escapeHtml(item.name);
  const extension = item.name.match(/\.([^./]+)$/)?.[1]?.toUpperCase();
  const format = extension || item.mime_type?.split('/')[1]?.toUpperCase();
  const details = [formatFileSize(item.size_bytes), format].filter(Boolean).join(' · ');
  return `<a class="attachment-file" href="${url || '#'}" data-download-attachment="${url}" download="${name}" aria-label="Скачать ${name}">
    <span class="attachment-file-icon">${attachmentIcon('file')}</span>
    <span class="attachment-file-copy"><strong title="${name}">${name}</strong><small>${escapeHtml(details)}</small></span>
    <span class="attachment-file-download" data-attachment-indicator>${attachmentIcon('fileDownload')}<small data-attachment-progress hidden></small></span>
  </a>`;
}

function mediaTile({ item, dimensions }: MediaTile): string {
  const original = attachmentSource(item.url);
  const url = escapeHtml(original ?? '');
  const name = escapeHtml(item.name);
  const preview =
    attachmentSource(item.preview_url || '') || (item.kind === 'image' ? original : undefined);
  const fallbackSource = item.kind === 'image' && preview !== original ? original : undefined;
  const { width, height } = dimensions ?? FALLBACK_DIMENSIONS;
  const tileClass = `attachment-tile${preview ? ' is-preview-loading' : ' is-preview-missing'}`;
  const ratio = `style="--attachment-ratio:${width} / ${height}"${dimensions ? ` data-media-width="${width}" data-media-height="${height}"` : ''}`;
  const sizeAttrs = dimensions ? ` width="${width}" height="${height}"` : '';
  const picture = preview
    ? `<img class="attachment-picture" data-attachment-preview${fallbackSource ? ` data-attachment-fallback="${escapeHtml(fallbackSource)}"` : ''} decoding="async" data-attachment-source="${escapeHtml(preview)}" alt="${name}"${sizeAttrs}>`
    : '';
  const fallback = `<span class="attachment-media-fallback" aria-hidden="true">${attachmentIcon(item.kind)}</span>`;

  if (item.kind === 'image') {
    return `<a class="${tileClass}" ${ratio} href="${url || '#'}" data-open-attachment="${url}" data-attachment-image-type="${escapeHtml(item.mime_type)}" data-attachment-name="${name}" aria-label="Открыть ${name}">${picture}${fallback}</a>`;
  }

  const runtime = formatDurationFromMilliseconds(item.duration_ms);
  const size = formatFileSize(item.size_bytes);
  const badge = runtime
    ? `<span>${runtime}</span><span class="attachment-video-size"> · ${size}</span>`
    : `<span>${size}</span>`;
  return `<div class="${tileClass}" ${ratio} data-attachment-video="${escapeHtml(item.id)}">
    ${picture}
    ${fallback}
    ${Button({
      mode: 'unstyled',
      className: 'attachment-play',
      attrs: { 'data-play-attachment': original ?? '' },
      ariaLabel: `Воспроизвести ${item.name}`,
      text: `<span class="attachment-play-icon" data-attachment-indicator>${attachmentIcon('play')}<small data-attachment-progress hidden></small></span>`,
    })}
    <small class="attachment-video-badge">${badge}</small>
    <a class="attachment-download" href="${url ? `${url}?download=1` : '#'}" data-download-attachment="${url}" data-attachment-indicator aria-label="Скачать ${name}" download="${name}">${attachmentIcon('download')}<small data-attachment-progress hidden></small></a>
  </div>`;
}

function attachmentRows(items: Attachment[]): AttachmentRow[] {
  const rows: AttachmentRow[] = [];
  let media: MediaTile[] = [];
  const flush = (): void => {
    const album = media.length > 1;
    for (const tiles of layoutAttachmentAlbum(media)) rows.push({ tiles, album });
    media = [];
  };
  for (const item of items) {
    if (item.kind === 'document' || item.kind === 'voice') {
      flush();
      rows.push({ file: item });
    } else {
      media.push({ item, dimensions: mediaGeometry(item.width, item.height) });
    }
  }
  flush();
  return rows;
}

function preferredAttachmentWidth(rows: AttachmentRow[]): number {
  return Math.max(
    0,
    ...rows.map((row) =>
      'file' in row
        ? row.file.kind === 'voice'
          ? ATTACHMENT_VOICE_WIDTH
          : ATTACHMENT_DOCUMENT_WIDTH
        : attachmentRowGeometry(
            row.tiles.map((tile) => tile.dimensions),
            row.album,
          ).width,
    ),
  );
}

export function attachmentMessageWidth(items: Attachment[]): number {
  return preferredAttachmentWidth(attachmentRows(items));
}

export function MessageAttachments(items: Attachment[], gallery = false): string {
  if (!items.length) return '';
  const rows = attachmentRows(items);
  const onlyFiles = items.every((item) => item.kind === 'document');
  const mode = `${onlyFiles ? ' files' : items.length === 1 ? ' single' : ''}${gallery ? ' gallery' : ''}`;
  const preferred = preferredAttachmentWidth(rows);
  const body = rows
    .map((row) => {
      if ('file' in row) {
        if (row.file.kind !== 'voice') return fileAttachment(row.file);
        const source = attachmentSource(row.file.url) ?? '';
        return VoiceMessage(source, row.file.duration_ms);
      }
      const { width, columns } = attachmentRowGeometry(
        row.tiles.map((tile) => tile.dimensions),
        row.album,
      );
      return `<div class="attachment-row"${row.album ? ' data-attachment-album' : ''} style="--attachment-row-width:${width}px;grid-template-columns:${columns}">${row.tiles.map(mediaTile).join('')}</div>`;
    })
    .join('');
  const key = escapeHtml(
    JSON.stringify(
      items.map((item) => [
        item.id,
        item.kind,
        item.url,
        item.name,
        item.mime_type,
        item.size_bytes,
        ...(item.kind === 'image' || item.kind === 'video'
          ? [item.preview_url, item.width, item.height]
          : []),
        ...(item.kind === 'video' || item.kind === 'voice' ? [item.duration_ms] : []),
      ]),
    ),
  );
  return `<div class="message-attachments${mode}" data-attachment-render-key="${key}" style="--attachment-width:${preferred}px">${body}</div>`;
}

function currentGeometry(tile: HTMLElement): MediaGeometry | undefined {
  return mediaGeometry(Number(tile.dataset.mediaWidth), Number(tile.dataset.mediaHeight));
}

function applyIntrinsicGeometry(tile: HTMLElement, width: number, height: number): void {
  if (!mediaGeometry(width, height)) return;
  const row = tile.closest<HTMLElement>('.attachment-row');
  if (!row) return;
  const previous = currentGeometry(tile);
  const ratio = width / height;
  if (
    previous &&
    Math.abs(ratio / (previous.width / previous.height) - 1) <=
      INTRINSIC_ASPECT_RATIO_RELATIVE_TOLERANCE
  ) {
    return;
  }
  if (previous) {
    const longEdge = Math.max(previous.width, previous.height);
    width = Math.max(1, Math.round(ratio >= 1 ? longEdge : longEdge * ratio));
    height = Math.max(1, Math.round(ratio >= 1 ? longEdge / ratio : longEdge));
  }

  const history = row.closest<HTMLElement>('[data-message-history]');
  const bounds = history?.getBoundingClientRect();
  const pinned =
    history &&
    history.dataset.hasNewer !== 'true' &&
    history.scrollHeight - history.clientHeight - history.scrollTop <= 2;
  const anchor =
    history && bounds && !pinned
      ? [...history.querySelectorAll<HTMLElement>('[data-scroll-row]')].find((item) => {
          const rect = item.getBoundingClientRect();
          return rect.bottom > bounds.top && rect.top < bounds.bottom;
        })
      : undefined;
  const anchorTop = anchor?.getBoundingClientRect().top;

  tile.dataset.mediaWidth = String(width);
  tile.dataset.mediaHeight = String(height);
  tile.style.setProperty('--attachment-ratio', `${width} / ${height}`);
  const sizes = Array.from(row.querySelectorAll<HTMLElement>('.attachment-tile'), currentGeometry);
  const { width: rowWidth, columns } = attachmentRowGeometry(
    sizes,
    row.hasAttribute('data-attachment-album'),
  );
  row.style.setProperty('--attachment-row-width', `${rowWidth}px`);
  row.style.gridTemplateColumns = columns;

  const root = row.closest<HTMLElement>('.message-attachments');
  if (!root) return;
  const widths = Array.from(root.querySelectorAll<HTMLElement>('.attachment-row')).map((child) =>
    Number.parseFloat(child.style.getPropertyValue('--attachment-row-width')),
  );
  const resolvedWidth = `${Math.max(root.querySelector('.attachment-file') ? ATTACHMENT_DOCUMENT_WIDTH : 0, ...widths)}px`;
  root.style.setProperty('--attachment-width', resolvedWidth);
  root
    .closest<HTMLElement>('.chat-area__message_attachments')
    ?.style.setProperty('--attachment-width', resolvedWidth);

  if (history && pinned) history.scrollTop = history.scrollHeight;
  else if (history && anchor && anchorTop !== undefined)
    history.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
}

const previewUrls = new WeakMap<HTMLImageElement, PreviewLease>();
const mountedPreviews = new Set<HTMLImageElement>();
const loadingPreviews = new WeakSet<HTMLImageElement>();
const nonRetainablePreviews = new WeakSet<HTMLImageElement>();
const restartInvalidatedLoads = new WeakSet<HTMLImageElement>();
const retainedPreviews = new Map<
  string,
  { image: HTMLImageElement; expires: number; bytes: number }
>();
const PREVIEW_RETENTION_MS = 5 * 60 * 1000;
const MAX_RETAINED_PREVIEW_BYTES = 48 * BYTES_IN_MIB;
const MAX_RETAINED_PREVIEWS = 80;
let retainedBytes = 0;
let releaseTimer: number | undefined;
let viewportPreviewObserver: IntersectionObserver | undefined;
let visibleOriginalObserver: IntersectionObserver | undefined;
const scrollerPreviewObservers = new WeakMap<Element, IntersectionObserver>();
const observedPreviews = new Map<HTMLImageElement, IntersectionObserver>();
const previewScrollers =
  '.public-profile-modal__dialog, .group-view__content, [data-message-history]';

function unobservePreview(image: HTMLImageElement): void {
  observedPreviews.get(image)?.unobserve(image);
  observedPreviews.delete(image);
}

function previewObserverFor(image: HTMLImageElement): IntersectionObserver {
  const thumbnail = image.dataset.attachmentSource?.endsWith('/preview') === true;
  const scroller = thumbnail ? image.closest(previewScrollers) : null;
  const known = scroller
    ? scrollerPreviewObservers.get(scroller)
    : thumbnail
      ? viewportPreviewObserver
      : visibleOriginalObserver;
  if (known) return known;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const image = entry.target;
        if (
          !entry.isIntersecting ||
          !(image instanceof HTMLImageElement) ||
          observedPreviews.get(image) !== observer
        )
          continue;
        unobservePreview(image);
        void loadPreview(image);
      }
    },
    { root: scroller, rootMargin: thumbnail ? (scroller ? '480px 0px' : '240px 0px') : '0px' },
  );
  if (scroller) scrollerPreviewObservers.set(scroller, observer);
  else if (thumbnail) viewportPreviewObserver = observer;
  else visibleOriginalObserver = observer;
  return observer;
}

function watchPreview(image: HTMLImageElement): void {
  if (!('IntersectionObserver' in window)) {
    void loadPreview(image);
    return;
  }
  const observer = previewObserverFor(image);
  if (observedPreviews.get(image) === observer) return;
  unobservePreview(image);
  observedPreviews.set(image, observer);
  observer.observe(image);
}

function releasePreview(image: HTMLImageElement): void {
  unobservePreview(image);
  mountedPreviews.delete(image);
  const lease = previewUrls.get(image);
  if (!lease) return;
  previewUrls.delete(image);
  image.removeAttribute('src');
  releaseAttachmentObjectUrl(lease.url);
}

function removeRetainedPreview(key: string, dispose = true): HTMLImageElement | undefined {
  const entry = retainedPreviews.get(key);
  if (!entry) return;
  retainedPreviews.delete(key);
  retainedBytes -= entry.bytes;
  if (dispose) releasePreview(entry.image);
  return entry.image;
}

function schedulePreviewExpiry(): void {
  window.clearTimeout(releaseTimer);
  const next = retainedPreviews.values().next().value;
  releaseTimer = next
    ? window.setTimeout(
        () => {
          for (const [key, entry] of retainedPreviews) {
            if (entry.expires > Date.now()) break;
            removeRetainedPreview(key);
          }
          schedulePreviewExpiry();
        },
        Math.max(0, next.expires - Date.now()),
      )
    : undefined;
}

function previewKey(image: HTMLImageElement): string | undefined {
  return (
    image.dataset.attachmentPreviewKey || attachmentSource(image.dataset.attachmentSource ?? '')
  );
}

function parkPreview(image: HTMLImageElement): void {
  unobservePreview(image);
  const lease = previewUrls.get(image);
  const key = previewKey(image);
  if (
    !key ||
    !lease ||
    nonRetainablePreviews.has(image) ||
    !image.complete ||
    !image.naturalWidth ||
    !image.naturalHeight
  ) {
    releasePreview(image);
    return;
  }
  const bytes = lease.bytes + image.naturalWidth * image.naturalHeight * 4;
  if (bytes > MAX_RETAINED_PREVIEW_BYTES) {
    releasePreview(image);
    return;
  }
  if (retainedPreviews.get(key)?.image === image) return;
  mountedPreviews.delete(image);
  removeRetainedPreview(key);
  retainedPreviews.set(key, { image, expires: Date.now() + PREVIEW_RETENTION_MS, bytes });
  retainedBytes += bytes;
  while (
    retainedPreviews.size > MAX_RETAINED_PREVIEWS ||
    retainedBytes > MAX_RETAINED_PREVIEW_BYTES
  ) {
    const oldest = retainedPreviews.keys().next().value;
    if (oldest === undefined) break;
    removeRetainedPreview(oldest);
  }
  schedulePreviewExpiry();
}

function restorePreview(image: HTMLImageElement): boolean {
  const key = previewKey(image);
  const entry = key ? retainedPreviews.get(key) : undefined;
  if (!key || !entry || entry.image.isConnected) return false;
  if (entry.expires <= Date.now()) {
    removeRetainedPreview(key);
    schedulePreviewExpiry();
    return false;
  }
  const previous = removeRetainedPreview(key, false);
  if (!previous) return false;
  const source = previewUrls.get(previous)?.source ?? key;
  for (const name of previous.getAttributeNames()) {
    if (name !== 'src' && !image.hasAttribute(name)) previous.removeAttribute(name);
  }
  for (const name of image.getAttributeNames()) {
    if (name !== 'src') previous.setAttribute(name, image.getAttribute(name) ?? '');
  }
  previous.dataset.attachmentPreviewKey = key;
  previous.dataset.attachmentSource = source;
  if (source !== key) delete previous.dataset.attachmentFallback;
  releasePreview(image);
  image.replaceWith(previous);
  mountedPreviews.add(previous);
  markPreviewReady(previous);
  schedulePreviewExpiry();
  return true;
}

onAttachmentChatInvalidated((prefix, accessLost) => {
  for (const key of retainedPreviews.keys()) {
    if (key.startsWith(prefix)) removeRetainedPreview(key);
  }
  const active = accessLost
    ? new Set([...mountedPreviews, ...observedPreviews.keys()])
    : mountedPreviews;
  for (const image of active) {
    if (!previewKey(image)?.startsWith(prefix)) continue;
    if (!accessLost) {
      if (previewUrls.has(image)) nonRetainablePreviews.add(image);
      else if (loadingPreviews.has(image)) restartInvalidatedLoads.add(image);
      continue;
    }
    releasePreview(image);
    image.dataset.attachmentUnavailable = 'true';
    image
      .closest('.attachment-tile')
      ?.classList.replace('is-preview-loading', 'is-preview-missing');
  }
  if (accessLost) {
    closeAttachmentViewer(prefix);
    for (const video of document.querySelectorAll<HTMLVideoElement>('video.attachment-player')) {
      if (!video.dataset.attachmentPlayerSource?.startsWith(prefix)) continue;
      video.removeAttribute('poster');
      releaseAttachmentPlayer(video);
    }
  }
  schedulePreviewExpiry();
});

export function releaseAttachmentImages(root: ParentNode): void {
  for (const image of root.querySelectorAll<HTMLImageElement>('img[data-attachment-source]'))
    parkPreview(image);
}

export function releaseAttachmentBranch(root: Element): void {
  releaseVoicePlayers(root);
  releaseVoiceTranscriptions(root);
  if (root instanceof HTMLImageElement && root.hasAttribute('data-attachment-source'))
    parkPreview(root);
  if (root instanceof HTMLVideoElement) releaseAttachmentPlayer(root);
  releaseAttachmentImages(root);
  for (const video of root.querySelectorAll<HTMLVideoElement>('video.attachment-player'))
    releaseAttachmentPlayer(video);
}

function showPreviewFailure(image: HTMLImageElement): void {
  if (!image.isConnected) return;
  releasePreview(image);
  image.removeAttribute('src');
  const alternate = image.dataset.attachmentFallback;
  delete image.dataset.attachmentFallback;
  if (alternate) {
    image.dataset.attachmentSource = alternate;
    watchPreview(image);
    return;
  }
  image.closest('.attachment-tile')?.classList.replace('is-preview-loading', 'is-preview-missing');
  image.closest('.attachment-tile')?.classList.add('is-preview-missing');
  image.dataset.attachmentUnavailable = 'true';
}

function usePreviewBlob(image: HTMLImageElement, source: string, blob: Blob, warm = false): void {
  if (!blob.type.startsWith('image/')) throw new Error('Предпросмотр недоступен');
  const url = retainAttachmentImageUrl(blob);
  const key = previewKey(image);
  if (key) image.dataset.attachmentPreviewKey = key;
  previewUrls.set(image, { url, source, bytes: blob.size });
  mountedPreviews.add(image);
  if (warm) image.decoding = 'sync';
  image.src = url;
  if (image.complete && image.naturalWidth) markPreviewReady(image);
}

async function loadPreview(image: HTMLImageElement): Promise<void> {
  const source = image.dataset.attachmentSource;
  if (!source || loadingPreviews.has(image) || previewUrls.has(image) || !image.isConnected) return;
  const generation = attachmentCacheGeneration();
  const key = previewKey(image);
  if (key) image.dataset.attachmentPreviewKey = key;
  loadingPreviews.add(image);
  mountedPreviews.add(image);
  image.closest('.attachment-tile')?.classList.add('is-preview-loading');
  let failed = false;
  let restart = false;
  try {
    const blob = await getAttachmentBlob(source);
    if (
      !image.isConnected ||
      image.dataset.attachmentUnavailable ||
      previewUrls.has(image) ||
      generation !== attachmentCacheGeneration()
    )
      return;
    usePreviewBlob(image, source, blob);
  } catch (error) {
    restart =
      restartInvalidatedLoads.has(image) &&
      error instanceof DOMException &&
      error.name === 'AbortError';
    failed = !restart;
  } finally {
    loadingPreviews.delete(image);
    restartInvalidatedLoads.delete(image);
    if (!image.isConnected && !previewUrls.has(image)) mountedPreviews.delete(image);
  }
  if (
    restart &&
    image.isConnected &&
    !image.dataset.attachmentUnavailable &&
    generation === attachmentCacheGeneration()
  ) {
    queueMicrotask(() => {
      if (!image.dataset.attachmentUnavailable && generation === attachmentCacheGeneration())
        void loadPreview(image);
    });
  }
  if (failed && !image.dataset.attachmentUnavailable && generation === attachmentCacheGeneration())
    showPreviewFailure(image);
}

export function hydrateAttachmentMedia(root: ParentNode): void {
  bindVoicePlayers(root);
  bindVoiceTranscriptions(root);
  for (const image of root.querySelectorAll<HTMLImageElement>('img[data-attachment-source]')) {
    if (
      !image.dataset.attachmentSource ||
      image.dataset.attachmentUnavailable ||
      previewUrls.has(image)
    )
      continue;
    if (restorePreview(image)) continue;
    const source = image.dataset.attachmentSource;
    const warm = cachedAttachmentBlob(source);
    if (warm?.type.startsWith('image/')) {
      unobservePreview(image);
      usePreviewBlob(image, source, warm, true);
    } else watchPreview(image);
  }
  for (const [source, progress] of transferProgress) updateTransfer(source, progress, root);
}

export function handleAttachmentMediaEvent(event: Event): void {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.hasAttribute('data-attachment-source')) return;
  if (event.type === 'error') {
    if (image.hasAttribute('src')) showPreviewFailure(image);
    return;
  }
  markPreviewReady(image);
}

function markPreviewReady(image: HTMLImageElement): void {
  const tile = image.closest<HTMLElement>('.attachment-tile');
  if (!tile) return;
  tile.classList.remove('is-preview-loading', 'is-preview-missing');
  if (!tile.classList.contains('is-playing'))
    applyIntrinsicGeometry(tile, image.naturalWidth, image.naturalHeight);
}

const transferProgress = new Map<string, TransferStatus>();
const displayedPercent = (progress?: TransferStatus): number | null =>
  progress?.total ? Math.min(100, Math.floor((100 * progress.loaded) / progress.total)) : null;

function updateTransfer(
  source: string,
  progress?: TransferStatus,
  root: ParentNode = document,
): void {
  const candidates = root.querySelectorAll<HTMLElement>(
    '[data-download-attachment], [data-play-attachment]',
  );
  for (const element of candidates) {
    if ((element.dataset.downloadAttachment ?? element.dataset.playAttachment) !== source) continue;
    const indicator = element.matches('[data-attachment-indicator]')
      ? element
      : element.querySelector<HTMLElement>('[data-attachment-indicator]');
    const label = indicator?.querySelector<HTMLElement>('[data-attachment-progress]');
    if (!indicator || !label) continue;
    if (progress) element.setAttribute('aria-busy', 'true');
    else element.removeAttribute('aria-busy');
    const percent = displayedPercent(progress);
    indicator.classList.toggle('is-transferring', Boolean(progress));
    indicator.classList.toggle('is-transfer-indeterminate', Boolean(progress) && percent === null);
    indicator.style.setProperty('--attachment-progress', `${percent ?? 25}%`);
    label.hidden = !progress;
    label.textContent = percent === null ? '' : `${percent}%`;
  }
}

async function withAttachmentProgress(source: string): Promise<Blob | undefined> {
  if (transferProgress.has(source)) return;
  const generation = attachmentCacheGeneration();
  transferProgress.set(source, { loaded: 0, total: null });
  updateTransfer(source, transferProgress.get(source));
  try {
    const blob = await getAttachmentBlob(source, (progress) => {
      if (generation !== attachmentCacheGeneration()) return;
      const previous = transferProgress.get(source);
      transferProgress.set(source, progress);
      if (displayedPercent(previous) !== displayedPercent(progress))
        updateTransfer(source, progress);
    });
    if (generation === attachmentCacheGeneration()) return blob;
  } catch {
    if (generation === attachmentCacheGeneration())
      eventBus.emit('snackbar:show', {
        text: 'Не удалось загрузить вложение. Попробуйте ещё раз.',
        type: 'error',
      });
  } finally {
    if (generation === attachmentCacheGeneration()) {
      transferProgress.delete(source);
      updateTransfer(source);
    }
  }
}

async function saveAttachment(source: string, filename: string): Promise<void> {
  const generation = attachmentCacheGeneration();
  const blob = await withAttachmentProgress(source);
  if (!blob || generation !== attachmentCacheGeneration()) return;
  const objectUrl = createAttachmentObjectUrl(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'Вложение';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => releaseAttachmentObjectUrl(objectUrl), 30_000);
}

export function handleAttachmentAction(event: MouseEvent, target: HTMLElement): boolean {
  const download = target.closest<HTMLAnchorElement>('[data-download-attachment]');
  const image = target.closest<HTMLAnchorElement>('[data-open-attachment]');
  const player = target.closest<HTMLElement>('[data-play-attachment]');
  if (!download && !image && !player) return false;
  event.preventDefault();
  if (download) {
    const source = download.dataset.downloadAttachment;
    if (source) void saveAttachment(source, download.download);
  } else if (image) {
    const source = image.dataset.openAttachment;
    if (source) openAttachmentImage(image, source);
  } else if (player) {
    void playAttachment(player);
  }
  return true;
}

const playButtons = new WeakMap<HTMLVideoElement, HTMLElement>();

export function restoreAttachmentPlayer(tile: HTMLElement, video: HTMLVideoElement): boolean {
  const button = tile.querySelector<HTMLElement>('.attachment-play');
  if (!button) return false;
  playButtons.set(video, button);
  tile.classList.add('is-playing');
  button.replaceWith(video);
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    applyPlayerGeometry(tile, video);
  }
  return true;
}

function applyPlayerGeometry(tile: HTMLElement, video: HTMLVideoElement): void {
  applyIntrinsicGeometry(tile, video.videoWidth, video.videoHeight);
}

const playerUrls = new WeakMap<HTMLVideoElement, string>();

export function releaseAttachmentPlayer(video: HTMLVideoElement): void {
  const objectUrl = playerUrls.get(video);
  if (!objectUrl) return;
  playerUrls.delete(video);
  video.pause();
  video.removeAttribute('src');
  video.load();
  releaseAttachmentObjectUrl(objectUrl);
}

export async function playAttachment(button: HTMLElement): Promise<void> {
  const source = button.dataset.playAttachment;
  const tile = button.closest<HTMLElement>('.attachment-tile');
  if (!source || !tile) return;
  const messageId = tile.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
  const generation = attachmentCacheGeneration();
  const blob = await withAttachmentProgress(source);
  if (!blob || generation !== attachmentCacheGeneration()) return;
  const currentButton = button.isConnected
    ? button
    : Array.from(document.querySelectorAll<HTMLElement>('[data-play-attachment]')).find(
        (candidate) =>
          candidate.dataset.playAttachment === source &&
          candidate.closest<HTMLElement>('[data-message-id]')?.dataset.messageId === messageId,
      );
  const currentTile = currentButton?.closest<HTMLElement>('.attachment-tile');
  if (!currentTile || !currentButton) return;

  if (!blob.type.startsWith('video/') && blob.type !== 'application/octet-stream') {
    eventBus.emit('snackbar:show', { text: 'Не удалось воспроизвести это видео.', type: 'error' });
    return;
  }
  const video = document.createElement('video');
  video.className = 'attachment-player';
  video.dataset.attachmentPlayerSource = source;
  video.controls = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute('aria-label', currentButton.getAttribute('aria-label') ?? 'Видео');
  const picture = currentTile.querySelector<HTMLImageElement>('.attachment-picture');
  if (picture?.naturalWidth) video.poster = picture.currentSrc || picture.src;
  video.addEventListener(
    'loadedmetadata',
    () => {
      const activeTile = video.closest<HTMLElement>('.attachment-tile');
      if (activeTile) applyPlayerGeometry(activeTile, video);
    },
    { once: true },
  );
  video.addEventListener(
    'error',
    () => {
      const activeTile = video.closest<HTMLElement>('.attachment-tile');
      const activeButton = playButtons.get(video);
      releaseAttachmentPlayer(video);
      if (!activeTile || !activeButton) return;
      activeTile.classList.remove('is-playing');
      activeTile.classList.add('is-video-error');
      activeButton.setAttribute('aria-label', 'Не удалось воспроизвести. Повторить попытку');
      const icon = activeButton.querySelector('.attachment-play-icon svg');
      if (icon) icon.outerHTML = attachmentIcon('retry');
      video.replaceWith(activeButton);
      activeButton.focus({ preventScroll: true });
    },
    { once: true },
  );
  currentTile.classList.remove('is-video-error');
  if (!restoreAttachmentPlayer(currentTile, video)) return;
  const url = createAttachmentObjectUrl(blob);
  playerUrls.set(video, url);
  video.src = url;
  void video.play().catch(() => undefined);
  video.focus({ preventScroll: true });
}

function clearAttachmentUi(): void {
  transferProgress.clear();
  closeAttachmentViewer();
  for (const key of retainedPreviews.keys()) removeRetainedPreview(key);
  schedulePreviewExpiry();
  for (const image of mountedPreviews) releasePreview(image);
  for (const image of observedPreviews.keys()) unobservePreview(image);
  for (const player of document.querySelectorAll<HTMLVideoElement>('video.attachment-player'))
    releaseAttachmentPlayer(player);
}

eventBus.on('user:logout', clearAttachmentUi);
eventBus.on('user:login', clearAttachmentUi);
eventBus.on('auth:unauthorized', clearAttachmentUi);
window.addEventListener('pagehide', clearAttachmentUi);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) hydrateAttachmentMedia(document);
});
