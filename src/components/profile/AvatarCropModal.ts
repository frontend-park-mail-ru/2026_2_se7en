import './AvatarCropModal.scss';
import { Button } from '@/components/core/Button.ts';
import { Image } from '@/components/core/Image.ts';

export interface AvatarCropModalParams {
  /** Ссылка на выбранную пользователем картинку. */
  src: string;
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
