import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, clearStoredSession } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('templeos_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    function handleAuthExpired() {
      setUser(null);
    }
    window.addEventListener('templeos:auth-expired', handleAuthExpired);

    const token = localStorage.getItem('templeos_token');
    if (token) {
      api
        .get('/auth/me')
        .then((res) => {
          if (res?.user) {
            // Preserve support-session metadata across reloads: /auth/me returns the
            // base user row, while the support grant lives on the JWT + stored user.
            let merged = res.user;
            try {
              const stored = JSON.parse(localStorage.getItem('templeos_user') || 'null');
              if (stored && stored.id === res.user.id && stored.impersonated_by) {
                merged = {
                  ...res.user,
                  impersonated_by: stored.impersonated_by,
                  impersonation_reason: stored.impersonation_reason,
                  impersonation_expires_at:
                    stored.impersonation_expires_at ||
                    localStorage.getItem('templeos_impersonation_expires_at'),
                };
              }
            } catch {}
            setUser(merged);
            localStorage.setItem('templeos_user', JSON.stringify(merged));
          }
        })
        .catch(() => {
          // Handled by apiRequest 401 cleanup if token is invalid/expired
        });
    } else if (user) {
      clearStoredSession();
      setUser(null);
    }

    return () => {
      window.removeEventListener('templeos:auth-expired', handleAuthExpired);
    };
  }, []);

  async function login(email, password, totp_code) {
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { email, password, totp_code });
      if (res.requires2FA) {
        return { requires2FA: true };
      }
      localStorage.setItem('templeos_token', res.token);
      if (res.refreshToken) {
        localStorage.setItem('templeos_refresh_token', res.refreshToken);
      } else {
        localStorage.removeItem('templeos_refresh_token');
      }
      localStorage.setItem('templeos_user', JSON.stringify(res.user));
      setUser(res.user);
      return res.user;
    } finally {
      setLoading(false);
    }
  }

  function startImpersonation(token, impUser, expiresAt) {
    const parentToken = localStorage.getItem('templeos_token');
    const parentRefreshToken = localStorage.getItem('templeos_refresh_token');
    const parentUser = localStorage.getItem('templeos_user');
    if (parentToken && parentUser) {
      localStorage.setItem(
        'templeos_parent_session',
        JSON.stringify({ token: parentToken, refreshToken: parentRefreshToken, user: JSON.parse(parentUser) })
      );
    }
    const expiresIso = expiresAt || null;
    const enrichedUser = expiresIso
      ? { ...impUser, impersonation_expires_at: expiresIso }
      : { ...impUser };
    localStorage.setItem('templeos_token', token);
    localStorage.removeItem('templeos_refresh_token');
    if (expiresIso) localStorage.setItem('templeos_impersonation_expires_at', expiresIso);
    else localStorage.removeItem('templeos_impersonation_expires_at');
    localStorage.setItem('templeos_user', JSON.stringify(enrichedUser));
    setUser(enrichedUser);
  }

  function exitImpersonation() {
    api.post('/auth/logout', {}).catch(() => {});
    const saved = localStorage.getItem('templeos_parent_session');
    if (saved) {
      const { token, refreshToken, user: parentUser } = JSON.parse(saved);
      localStorage.setItem('templeos_token', token);
      if (refreshToken) {
        localStorage.setItem('templeos_refresh_token', refreshToken);
      }
      localStorage.setItem('templeos_user', JSON.stringify(parentUser));
      localStorage.removeItem('templeos_parent_session');
      localStorage.removeItem('templeos_impersonation_expires_at');
      setUser(parentUser);
    } else {
      logout();
    }
  }

  function logout() {
    if (localStorage.getItem('templeos_token')) {
      api.post('/auth/logout', {}).catch(() => {});
    }
    clearStoredSession();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, startImpersonation, exitImpersonation }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
