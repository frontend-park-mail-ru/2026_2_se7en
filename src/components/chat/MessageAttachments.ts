import './MessageAttachments.scss';
import type { Attachment } from '@/api/chats/AttachmentsApi.ts';
import { Button } from '@/components/core/Button.ts';
import type { MediaGeometry } from '@/components/chat/AttachmentMediaLayout.ts';
import { attachmentIcon } from '@/components/chat/AttachmentIcons.ts';
import { attachmentSource } from '@/components/chat/AttachmentMediaCache.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { formatDurationFromMilliseconds } from '@/helpers/Time.ts';
import { formatFileSize } from '@/helpers/FileSize.ts';
import {
  ATTACHMENT_DOCUMENT_WIDTH,
  FALLBACK_DIMENSIONS,
  attachmentRowGeometry,
  layoutAttachmentAlbum,
  mediaGeometry,
} from '@/components/chat/AttachmentMediaLayout.ts';
type MediaAttachment = Extract<Attachment, { kind: 'image' | 'video' }>;
type MediaTile = { item: MediaAttachment; dimensions?: MediaGeometry };
type AttachmentRow = { file: Attachment } | { tiles: MediaTile[]; album: boolean };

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
    if (item.kind === 'document') {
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
        ? ATTACHMENT_DOCUMENT_WIDTH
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
      if ('file' in row) return fileAttachment(row.file);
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
        ...(item.kind !== 'document' ? [item.preview_url, item.width, item.height] : []),
        ...(item.kind === 'video' ? [item.duration_ms] : []),
      ]),
    ),
  );
  return `<div class="message-attachments${mode}" data-attachment-render-key="${key}" style="--attachment-width:${preferred}px">${body}</div>`;
}
