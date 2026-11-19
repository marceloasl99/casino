const API_BASE = '/api';

export class ApiError extends Error {
  constructor(public status: number, public data: Record<string, any>) {
    super(data.error || `Falha na solicitação (HTTP ${status}).`);
  }
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  } else if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('matrix_auth_token');
    if (saved) {
      headers['Authorization'] = `Bearer ${saved}`;
    }
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new ApiError(response.status, data);
  }

  return data as T;
}

export default apiRequest;
