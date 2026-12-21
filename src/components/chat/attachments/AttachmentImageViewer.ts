import './AttachmentImageViewer.scss';
import { attachmentIcon } from './AttachmentIcons.ts';
import {
  attachmentCacheGeneration,
  cachedAttachmentBlob,
  getAttachmentBlob,
  releaseAttachmentObjectUrl,
  retainAttachmentImageUrl,
} from './AttachmentMediaCache.ts';

let activeViewer: HTMLDialogElement | undefined;

export function closeAttachmentViewer(sourcePrefix?: string): void {
  if (!sourcePrefix || activeViewer?.dataset.attachmentViewerSource?.startsWith(sourcePrefix))
    activeViewer?.close();
}

function snapshot(
  image: HTMLImageElement,
  alt: string,
  width: string,
): HTMLCanvasElement | undefined {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, 1800 / Math.max(naturalWidth, naturalHeight));
  const preview = document.createElement('canvas');
  preview.width = Math.max(1, Math.round(naturalWidth * scale));
  preview.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = preview.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, preview.width, preview.height);
  preview.className = 'attachment-image-viewer__photo attachment-image-viewer__photo_preview';
  preview.setAttribute('role', 'img');
  preview.setAttribute('aria-label', alt);
  preview.style.setProperty('--image-viewer-preview-width', width);
  preview.style.setProperty('--image-viewer-preview-ratio', String(naturalWidth / naturalHeight));
  return preview;
}

function viewerPreview(
  link: HTMLElement,
  source: string,
  alt: string,
): HTMLCanvasElement | undefined {
  const thumb = link.querySelector<HTMLImageElement>('img[data-attachment-preview]');
  if (!thumb?.complete || !thumb.naturalWidth || !thumb.naturalHeight) return;

  if (
    link.dataset.attachmentImageType !== 'image/jpeg' &&
    thumb.dataset.attachmentSource !== source
  )
    return;

  const originalWidth = Number(link.dataset.mediaWidth);
  const width =
    Number.isSafeInteger(originalWidth) && originalWidth > 0 ? originalWidth : thumb.naturalWidth;
  return snapshot(thumb, alt, `${width}px`);
}

function openViewer(
  link: HTMLElement,
  source: string,
  label: string,
  onClose?: () => void,
): HTMLDialogElement {
  closeAttachmentViewer();
  const dialog = document.createElement('dialog');
  dialog.className = 'attachment-image-viewer';
  dialog.dataset.attachmentViewerSource = source;
  dialog.setAttribute('aria-label', label);

  const close = document.createElement('button');
  close.className = 'attachment-image-viewer__close';
  close.type = 'button';
  close.autofocus = true;
  close.setAttribute('aria-label', 'Закрыть фотографию');
  close.innerHTML = attachmentIcon('close');

  dialog.append(close);
  dialog.addEventListener(
    'close',
    () => {
      onClose?.();
      const shouldRestoreFocus = activeViewer === dialog;
      if (shouldRestoreFocus) activeViewer = undefined;
      dialog.remove();
      if (!shouldRestoreFocus) return;
      const ownerId = link.dataset.viewProfileAvatar;
      const trigger = link.isConnected
        ? link
        : ownerId
          ? document.querySelector<HTMLElement>(
              `[data-view-profile-avatar="${CSS.escape(ownerId)}"]`,
            )
          : null;
      trigger?.focus({ preventScroll: true });
    },
    { once: true },
  );
  close.addEventListener('click', () => dialog.close());
  let beganOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    beganOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (beganOnBackdrop && event.target === dialog) dialog.close();
    beganOnBackdrop = false;
  });

  activeViewer = dialog;
  document.body.append(dialog);
  dialog.showModal();
  close.focus({ preventScroll: true });

  return dialog;
}

export function openRenderedProfileAvatar(link: HTMLButtonElement, image: HTMLImageElement): void {
  if (!image.complete || !image.naturalWidth || !image.naturalHeight || !link.contains(image))
    return;
  const canvas = snapshot(image, 'Фото профиля', '100vw');
  if (!canvas) return;
  const dialog = openViewer(
    link,
    `profile-avatar:${link.dataset.viewProfileAvatar}`,
    'Просмотр фото профиля',
  );
  dialog.append(canvas);
}

export function openAttachmentImage(link: HTMLElement, source: string): void {
  const generation = attachmentCacheGeneration();
  let objectUrl: string | undefined;
  const dialog = openViewer(link, source, 'Просмотр фотографии', () => {
    if (objectUrl) releaseAttachmentObjectUrl(objectUrl);
  });
  const alt = link.dataset.attachmentName || 'Фотография';
  const preview = viewerPreview(link, source, alt);
  if (preview) dialog.append(preview);
  const isCurrent = () =>
    dialog.open && activeViewer === dialog && generation === attachmentCacheGeneration();

  const showError = () => {
    if (!isCurrent()) return;
    if (objectUrl) {
      releaseAttachmentObjectUrl(objectUrl);
      objectUrl = undefined;
    }
    const status = document.createElement('p');
    status.className = `attachment-image-viewer__status${preview ? ' attachment-image-viewer__status_with-preview' : ''}`;
    status.setAttribute('role', 'status');
    status.textContent = preview
      ? 'Не удалось открыть оригинал.'
      : 'Не удалось открыть фотографию.';
    dialog.append(status);
  };
  const showOriginal = async (blob: Blob, warm = false): Promise<void> => {
    if (!isCurrent()) return;
    if (!blob.type.startsWith('image/')) {
      showError();
      return;
    }
    objectUrl = retainAttachmentImageUrl(blob);
    const image = new Image();
    image.className = 'attachment-image-viewer__photo';
    image.alt = alt;
    image.draggable = false;
    if (warm) image.decoding = 'sync';
    image.src = objectUrl;
    if (!image.complete || !image.naturalWidth) await image.decode();
    if (!isCurrent()) return;
    if (preview) preview.replaceWith(image);
    else dialog.append(image);
  };

  const warm = cachedAttachmentBlob(source);
  if (warm) {
    void showOriginal(warm, true).catch(showError);
  } else {
    void getAttachmentBlob(source)
      .then((blob) => showOriginal(blob))
      .catch(showError);
  }
}
