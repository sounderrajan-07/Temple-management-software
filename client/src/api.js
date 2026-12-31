const API_BASE = import.meta.env.VITE_API_URL || '/api';

let refreshPromise = null;

export function clearStoredSession() {
  localStorage.removeItem('templeos_token');
  localStorage.removeItem('templeos_refresh_token');
  localStorage.removeItem('templeos_user');
  localStorage.removeItem('templeos_parent_session');
  localStorage.removeItem('templeos_impersonation_expires_at');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('templeos:auth-expired'));
  }
}

async function tryRefreshAccessToken() {
  if (refreshPromise) return refreshPromise;

  const refreshToken = localStorage.getItem('templeos_refresh_token');
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data?.token) return null;
      localStorage.setItem('templeos_token', data.token);
      if (data.refreshToken) {
        localStorage.setItem('templeos_refresh_token', data.refreshToken);
      }
      return data.token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiRequest(path, options = {}, _retried = false) {
  const token = localStorage.getItem('templeos_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const isAuthAction =
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/register');

  if (res.status === 401 && !isAuthAction) {
    if (!_retried) {
      const newToken = await tryRefreshAccessToken();
      if (newToken) {
        return apiRequest(path, options, true);
      }
    }
    if (localStorage.getItem('templeos_token') || localStorage.getItem('templeos_user')) {
      clearStoredSession();
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  get: (path, options = {}) => apiRequest(path, options),
  post: (path, body, options = {}) => apiRequest(path, { ...options, method: 'POST', body: JSON.stringify(body) }),
  put: (path, body, options = {}) => apiRequest(path, { ...options, method: 'PUT', body: JSON.stringify(body) }),
  patch: (path, body, options = {}) => apiRequest(path, { ...options, method: 'PATCH', body: JSON.stringify(body) }),
};

export const formatINR = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
