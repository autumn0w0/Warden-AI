const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';

export class MlServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'MlServiceError';
  }
}

export async function fetchMlService<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 10000,
): Promise<T> {
  if (typeof window !== 'undefined') {
    throw new Error('fetchMlService must only be called from server-side code.');
  }

  const url = `${ML_SERVICE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const apiKey = process.env.ML_SERVICE_API_KEY?.trim();

  if (apiKey && !headers.has('X-API-Key')) {
    headers.set('X-API-Key', apiKey);
  }

  if (isFormData) {
    headers.delete('Content-Type');
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers,
    });

    clearTimeout(id);

    if (!response.ok) {
      const responseText = await response.text();
      let detail = responseText;

      try {
        const body: unknown = JSON.parse(responseText);
        if (typeof body === 'object' && body !== null && 'detail' in body) {
          const responseDetail = body.detail;
          detail = typeof responseDetail === 'string' ? responseDetail : JSON.stringify(responseDetail);
        }
      } catch {
        detail = responseText;
      }

      const suffix = detail ? `: ${detail.slice(0, 500)}` : '';
      throw new MlServiceError(
        `ML service returned ${response.status} ${response.statusText}${suffix}`,
        response.status,
      );
    }

    return response.json() as Promise<T>;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}
