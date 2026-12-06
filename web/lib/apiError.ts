export function extractApiErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }

  const record = payload as { error?: unknown; message?: unknown };
  if (typeof record.error === 'string' && record.error.trim().length > 0) {
    return record.error;
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as { message?: unknown };
    if (typeof nested.message === 'string' && nested.message.trim().length > 0) {
      return nested.message;
    }
  }
  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message;
  }
  return fallback;
}
