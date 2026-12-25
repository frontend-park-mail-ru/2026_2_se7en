export type MediaGeometry = { width: number; height: number };
type SizedTile = { dimensions?: MediaGeometry };

export const ATTACHMENT_ALBUM_GAP = 6;
export const ATTACHMENT_DOCUMENT_WIDTH = 240;
export const ATTACHMENT_VOICE_WIDTH = 226;
const SINGLE_MEDIA_WIDTH = 322;
const ALBUM_MEDIA_WIDTH = 396;
const MAX_MEDIA_HEIGHT = 320;
export const FALLBACK_DIMENSIONS: MediaGeometry = { width: 322, height: 204 };
const MAX_ALBUM_TILES_PER_ROW = 3;
const GRID_TRACK_TOTAL_FR = 2;

const MIN_ALBUM_TILE_WIDTH = 52;
const MIN_ALBUM_ROW_WIDTH = 260;
const MIN_ALBUM_ROW_HEIGHT = 58;
const TARGET_ALBUM_ROW_HEIGHT = 156;
const TARGET_ALBUM_TILE_WIDTH = 94;
const ALBUM_ROW_BASE_COST = 0.27;
const ALBUM_UNUSED_WIDTH_WEIGHT = 3.2;
const ALBUM_NARROW_TILE_WEIGHT = 1.4;
const ALBUM_SINGLE_TILE_PENALTY = 0.4;

export function mediaGeometry(width: number, height: number): MediaGeometry | undefined {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
    ? { width, height }
    : undefined;
}

function rowGeometry(sizes: readonly (MediaGeometry | undefined)[], album: boolean) {
  const resolved = sizes.map((size) => size ?? FALLBACK_DIMENSIONS);
  const ratios = resolved.map(({ width, height }) => width / height);
  if (!ratios.length) return { width: 0, height: 0, ratios, gap: 0 };
  const totalRatio = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const gap = ATTACHMENT_ALBUM_GAP * (ratios.length - 1);
  const cap = album ? ALBUM_MEDIA_WIDTH : SINGLE_MEDIA_WIDTH;
  const height = Math.min(
    MAX_MEDIA_HEIGHT,
    (cap - gap) / totalRatio,
    ...resolved.map((size) => size.height),
  );
  return { width: Math.max(1, height * totalRatio + gap), height, ratios, gap };
}

export function attachmentRowGeometry(
  sizes: readonly (MediaGeometry | undefined)[],
  album: boolean,
): { width: number; columns: string } {
  const { width, ratios } = rowGeometry(sizes, album);
  const totalRatio = ratios.reduce((sum, ratio) => sum + ratio, 0);
  return {
    width,
    columns: ratios
      .map((ratio) => `minmax(0,${(GRID_TRACK_TOTAL_FR * ratio) / totalRatio}fr)`)
      .join(' '),
  };
}

function rowCost(sizes: readonly (MediaGeometry | undefined)[]): number {
  const count = sizes.length;
  const { width, height, ratios } = rowGeometry(sizes, true);
  const smallestTile = Math.min(...ratios) * height;
  if (
    count > 1 &&
    (sizes.some((size) => !size) ||
      smallestTile < MIN_ALBUM_TILE_WIDTH ||
      width < MIN_ALBUM_ROW_WIDTH ||
      height < MIN_ALBUM_ROW_HEIGHT)
  ) {
    return Infinity;
  }

  const missingWidth = 1 - width / ALBUM_MEDIA_WIDTH;
  const distanceToTarget = (height - TARGET_ALBUM_ROW_HEIGHT) / TARGET_ALBUM_ROW_HEIGHT;
  const narrowTileShortfall =
    Math.max(0, TARGET_ALBUM_TILE_WIDTH - smallestTile) / TARGET_ALBUM_TILE_WIDTH;
  return (
    ALBUM_ROW_BASE_COST +
    distanceToTarget ** 2 +
    ALBUM_UNUSED_WIDTH_WEIGHT * missingWidth ** 2 +
    ALBUM_NARROW_TILE_WEIGHT * narrowTileShortfall ** 2 +
    (count === 1 ? ALBUM_SINGLE_TILE_PENALTY : 0)
  );
}

export function layoutAttachmentAlbum<T extends SizedTile>(tiles: readonly T[]): T[][] {
  const length = tiles.length;
  const costs = new Array<number>(length + 1).fill(Infinity);
  const rowLengths = new Array<number>(length).fill(1);
  costs[length] = 0;
  for (let start = length - 1; start >= 0; start -= 1) {
    for (let size = Math.min(MAX_ALBUM_TILES_PER_ROW, length - start); size >= 1; size -= 1) {
      const row = tiles.slice(start, start + size);
      const cost = rowCost(row.map((tile) => tile.dimensions)) + costs[start + size];
      if (cost < costs[start]) {
        costs[start] = cost;
        rowLengths[start] = size;
      }
    }
  }

  const rows: T[][] = [];
  for (let start = 0; start < length; start += rowLengths[start]) {
    rows.push(tiles.slice(start, start + rowLengths[start]));
  }
  return rows;
}
