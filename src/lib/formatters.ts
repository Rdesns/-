export function timestampToMs(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object') {
    const obj = ts as { seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') {
      return obj.toMillis();
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export function formatArabicDateTime(ts: unknown): string {
  const ms = timestampToMs(ts);
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('ar-EG');
  }
}

export function formatArabicTimeOnly(ts: unknown): string {
  const ms = timestampToMs(ts);
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString('ar-EG');
  }
}
