/** Положение картинки внутри области кадрирования. */
export interface CropState {
  /** Во сколько раз display-ширина картинки больше её натуральной. */
  scale: number;
  /** Смещение левого края картинки относительно области, в пикселях. */
  offsetX: number;
  /** Смещение верхнего края картинки относительно области, в пикселях. */
  offsetY: number;
}

const AVATAR_OUTPUT_SIZE = 256;

/**
 * Вырезает видимую область кадрирования из исходной картинки и собирает
 * из неё квадратный JPEG-файл для отправки на сервер. Кружок на экране
 * только направляющая: экспортируется квадрат, в который он вписан.
 */
export async function cropAvatarFile(
  image: HTMLImageElement,
  viewSize: number,
  state: CropState,
  sourceName: string,
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_OUTPUT_SIZE;
  canvas.height = AVATAR_OUTPUT_SIZE;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Не удалось подготовить кадрирование');
  }

  // Если подтвердить до загрузки картинки, drawImage молча нарисует чёрный квадрат.
  if (!image.complete || !image.naturalWidth) {
    await new Promise<void>((resolve, reject) => {
      image.addEventListener('load', () => resolve(), { once: true });
      image.addEventListener('error', () => reject(new Error('Не удалось загрузить изображение')), { once: true });
    });
  }

  const sourceSide = viewSize / state.scale;
  const sourceX = -state.offsetX / state.scale;
  const sourceY = -state.offsetY / state.scale;

  context.drawImage(
    image,
    sourceX,
    sourceY,
    sourceSide,
    sourceSide,
    0,
    0,
    AVATAR_OUTPUT_SIZE,
    AVATAR_OUTPUT_SIZE,
  );

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.9);
  });

  if (!blob) {
    throw new Error('Не удалось обработать изображение');
  }

  const baseName = sourceName.replace(/\.[^.]+$/, '') || 'avatar';
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
}
