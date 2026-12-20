import { BYTES_IN_KIB, BYTES_IN_MIB } from '@/constants/Bytes.ts';

export function formatFileSize(bytes: number): string {
  const size = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  return size >= BYTES_IN_MIB
    ? `${(size / BYTES_IN_MIB).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ`
    : `${Math.ceil(size / BYTES_IN_KIB)} КБ`;
}
