const ATTACHMENT_GLYPHS = {
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  document:
    '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7"/>',
  fileDownload: '<path d="M12 4v15m-5-5 5 5 5-5"/>',
  fullscreen: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m3 16 4-4 4 4 5-5 5 5"/>',
  location:
    '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  music:
    '<path d="M10 17V5l10-2v12M10 9l10-2"/><ellipse cx="7" cy="17" rx="3" ry="2.5"/><ellipse cx="17" cy="15" rx="3" ry="2.5"/>',
  mic: '<rect x="9" y="2.5" width="6" height="13" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3.5m-4 0h8"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
  trash: '<path d="M4 6h16M9 6V3.5h6V6M7 6l1 14h8l1-14M10 10v6m4-6v6"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4zm5 4 5 6m0-6-5 6"/>',
  paperclip: '<path d="m16 6-8 8a2 2 0 0 0 3 3l8-8a4 4 0 0 0-6-6l-9 9a6 6 0 0 0 8.5 8.5l8-8"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.5"/>',
  play: '<path d="M8 4.5v15L20 12z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  retry: '<path d="M20 10a8 8 0 1 0-1.6 7.5M20 4v6h-6"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  video: '<rect x="3" y="5" width="14" height="14" rx="3"/><path d="m17 9 4-2v10l-4-2"/>',
  volume: '<path d="M10 5 5 9H2v6h3l5 4zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
} as const;

export type AttachmentIconKind = keyof typeof ATTACHMENT_GLYPHS;

/** Decorative SVG; its enclosing button or link supplies the accessible name. */
export function attachmentIcon(kind: AttachmentIconKind): string {
  return `<svg class="attachment-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ATTACHMENT_GLYPHS[kind]}</svg>`;
}
