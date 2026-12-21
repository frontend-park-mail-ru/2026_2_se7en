import urls from 'virtual:public-art';

export function publicArt(path: string): string {
  if (import.meta.env.DEV) return path;
  const url = urls[path];
  if (!url) throw new Error(`Unknown public image: ${path}`);
  return url;
}

export const APP_LOGO_URL = publicArt('/pictures/icon.png');

export function designAsset(name: string): string {
  return publicArt(`/design-assets/${name}`);
}
