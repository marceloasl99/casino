import { getClientLocale } from './i18n/client-locale';
import { dictionaries } from './i18n/dictionaries';

const API_BASE = '/api';

export class ApiError extends Error {
  constructor(public status: number, public data: Record<string, any>) {
    super(data.error || `${dictionaries[getClientLocale()].storeToasts.apiFallback} (HTTP ${status}).`);
  }
}

type SessionEnd = (reason: 'blocked' | 'revoked', token: string) => void;
let sessionEnd: SessionEnd | null = null;

/** Registra quem deve ser avisado quando o servidor recusa a sessão em uso: conta bloqueada ou sessões encerradas. */
export function onSessionEnd(handler: SessionEnd) {
  sessionEnd = handler;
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
    const sent = headers['Authorization']?.slice('Bearer '.length);
    if (sent && response.status === 403 && data.code === 'ACCOUNT_BLOCKED') sessionEnd?.('blocked', sent);
    if (sent && response.status === 401 && data.code === 'SESSION_REVOKED') sessionEnd?.('revoked', sent);
    throw new ApiError(response.status, data);
  }

  return data as T;
}

export default apiRequest;
