import './AvatarCropModal.scss';
import { Button } from '@/components/core/Button.ts';
import type { CropState } from '@/helpers/ImageCrop.ts';
import { Image } from '@/components/core/Image.ts';
import { cropAvatarFile } from '@/helpers/ImageCrop.ts';

export interface AvatarCropModalParams {
  /** Ссылка на выбранную пользователем картинку. */
  src: string;
}

export type AvatarCropTarget = CropState & { fileName: string };

export interface AvatarCropCallbacks {
  /** Вызывается с готовым квадратным JPEG-файлом после «Подтвердить». */
  onConfirm: (file: File) => void;
  /** Вызывается при отмене — модалку нужно закрыть. */
  onCancel: () => void;
  /** Вызывается, если картинку не удалось обработать. */
  onCropError?: () => void;
}

/**
 * Модальное окно кадрирования аватара: пользователь двигает фото внутри
 * квадратной области и подгоняет его в кружок.
 */
export function AvatarCropModal({ src }: AvatarCropModalParams): string {
  return `
    <div class="avatar-crop" data-avatar-crop role="dialog" aria-modal="true" aria-labelledby="avatar-crop-title">
      <div class="avatar-crop__backdrop" data-avatar-crop-cancel role="presentation"></div>
      <div class="avatar-crop__dialog">
        <h2 id="avatar-crop-title">Кадрирование фото</h2>
        <p class="avatar-crop__hint">Перетащите фото и подгоните его в кружок.</p>
        <div class="avatar-crop__viewport" data-avatar-crop-viewport>
          ${Image({ src, alt: 'Выбранное фото', className: 'avatar-crop__image' })}
          <span class="avatar-crop__circle" aria-hidden="true"></span>
        </div>
        <label class="avatar-crop__zoom">
          Масштаб
          <input type="range" min="100" max="300" value="100" data-avatar-crop-zoom aria-label="Масштаб фото">
        </label>
        <div class="avatar-crop__actions">
          ${Button({ text: 'Отмена', mode: 'secondary', attrs: { 'data-avatar-crop-cancel': '' } })}
          ${Button({ text: 'Подтвердить', attrs: { 'data-avatar-crop-confirm': '' } })}
        </div>
      </div>
    </div>
  `;
}

/**
 * Подключает поведение модалки кадрирования: перетаскивание, зум,
 * «Отмена» и «Подтвердить» (нарезка квадрата в JPEG).
 */
export function bindAvatarCrop(
  container: ParentNode | null,
  crop: AvatarCropTarget | null,
  callbacks: AvatarCropCallbacks,
): void {
  const viewport = container?.querySelector<HTMLElement>('[data-avatar-crop-viewport]');
  const image = container?.querySelector<HTMLImageElement>('.avatar-crop__image');
  const zoomInput = container?.querySelector<HTMLInputElement>('[data-avatar-crop-zoom]');
  if (!viewport || !image || !zoomInput || !crop) return;

  const viewSize = viewport.clientWidth;

  /** Масштаб «обложки» считается по загруженной картинке, поэтому только после load. */
  const getCoverScale = (): number => {
    if (!image.naturalWidth || !image.naturalHeight) return 1;
    return Math.max(viewSize / image.naturalWidth, viewSize / image.naturalHeight);
  };

  const clampOffsets = (scale: number, offsetX: number, offsetY: number) => {
    const displayWidth = image.naturalWidth * scale;
    const displayHeight = image.naturalHeight * scale;
    return {
      offsetX: Math.min(0, Math.max(viewSize - displayWidth, offsetX)),
      offsetY: Math.min(0, Math.max(viewSize - displayHeight, offsetY)),
    };
  };

  const applyFrame = () => {
    image.style.width = `${image.naturalWidth * crop.scale}px`;
    image.style.height = `${image.naturalHeight * crop.scale}px`;
    image.style.left = `${crop.offsetX}px`;
    image.style.top = `${crop.offsetY}px`;
  };

  const centerFrame = () => {
    const centered = clampOffsets(
      crop.scale,
      (viewSize - image.naturalWidth * crop.scale) / 2,
      (viewSize - image.naturalHeight * crop.scale) / 2,
    );
    crop.offsetX = centered.offsetX;
    crop.offsetY = centered.offsetY;
    applyFrame();
  };

  const initFrame = () => {
    crop.scale = getCoverScale();
    centerFrame();
  };

  if (image.complete && image.naturalWidth) {
    initFrame();
  } else {
    image.addEventListener('load', initFrame, { once: true });
  }

  let dragStart: { pointerX: number; pointerY: number; offsetX: number; offsetY: number } | null =
    null;

  viewport.addEventListener('pointerdown', (event) => {
    dragStart = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: crop.offsetX,
      offsetY: crop.offsetY,
    };
    viewport.classList.add('avatar-crop__viewport_dragging');
    viewport.setPointerCapture(event.pointerId);
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!dragStart) return;
    const next = clampOffsets(
      crop.scale,
      dragStart.offsetX + (event.clientX - dragStart.pointerX),
      dragStart.offsetY + (event.clientY - dragStart.pointerY),
    );
    crop.offsetX = next.offsetX;
    crop.offsetY = next.offsetY;
    applyFrame();
  });

  const stopDrag = () => {
    dragStart = null;
    viewport.classList.remove('avatar-crop__viewport_dragging');
  };
  viewport.addEventListener('pointerup', stopDrag);
  viewport.addEventListener('pointercancel', stopDrag);

  zoomInput.addEventListener('input', () => {
    const newScale = getCoverScale() * (Number(zoomInput.value) / 100);
    const ratio = newScale / crop.scale;
    const anchored = clampOffsets(
      newScale,
      viewSize / 2 - (viewSize / 2 - crop.offsetX) * ratio,
      viewSize / 2 - (viewSize / 2 - crop.offsetY) * ratio,
    );
    crop.scale = newScale;
    crop.offsetX = anchored.offsetX;
    crop.offsetY = anchored.offsetY;
    applyFrame();
  });

  container?.querySelectorAll('[data-avatar-crop-cancel]').forEach((button) => {
    button.addEventListener('click', () => callbacks.onCancel());
  });

  container?.querySelector('[data-avatar-crop-confirm]')?.addEventListener('click', () => {
    void cropAvatarFile(image, viewSize, crop, crop.fileName)
      .then(callbacks.onConfirm)
      .catch(() => callbacks.onCropError?.());
  });
}
