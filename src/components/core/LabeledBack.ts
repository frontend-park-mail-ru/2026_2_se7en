import './LabeledBack.scss';
import { Button } from './Button';
import { designAsset } from '@/helpers/PublicArt';
import { escapeHtml } from '@/helpers/EscapeHtml';

type BackTarget = { href: string } | { attrs: Record<string, string> };

export function LabeledBack(label: string, target: BackTarget, className = ''): string {
  const icon = `<span class="labeled-back__icon" aria-hidden="true"><img src="${designAsset('63b18.svg')}" width="20" height="20" alt=""></span>`;
  const content = `${icon}<span>${escapeHtml(label)}</span>`;
  const classes = `labeled-back ${className}`.trim();
  return 'href' in target
    ? `<a class="${escapeHtml(classes)}" href="${escapeHtml(target.href)}">${content}</a>`
    : Button({ text: content, mode: 'unstyled', className: classes, attrs: target.attrs });
}
