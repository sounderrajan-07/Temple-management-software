import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('templeos_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('templeos_token');
    if (token && !user) {
      api
        .get('/auth/me')
        .then((res) => {
          setUser(res.user);
          localStorage.setItem('templeos_user', JSON.stringify(res.user));
        })
        .catch(() => {
          localStorage.removeItem('templeos_token');
          localStorage.removeItem('templeos_user');
        });
    }
  }, []);

  async function login(email, password, totp_code) {
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { email, password, totp_code });
      if (res.requires2FA) {
        return { requires2FA: true };
      }
      localStorage.setItem('templeos_token', res.token);
      localStorage.setItem('templeos_user', JSON.stringify(res.user));
      setUser(res.user);
      return res.user;
    } finally {
      setLoading(false);
    }
  }

  function startImpersonation(token, impUser) {
    const parentToken = localStorage.getItem('templeos_token');
    const parentUser = localStorage.getItem('templeos_user');
    if (parentToken && parentUser) {
      localStorage.setItem('templeos_parent_session', JSON.stringify({ token: parentToken, user: JSON.parse(parentUser) }));
    }
    localStorage.setItem('templeos_token', token);
    localStorage.setItem('templeos_user', JSON.stringify(impUser));
    setUser(impUser);
  }

  function exitImpersonation() {
    const saved = localStorage.getItem('templeos_parent_session');
    if (saved) {
      const { token, user: parentUser } = JSON.parse(saved);
      localStorage.setItem('templeos_token', token);
      localStorage.setItem('templeos_user', JSON.stringify(parentUser));
      localStorage.removeItem('templeos_parent_session');
      setUser(parentUser);
    } else {
      logout();
    }
  }

  function logout() {
    localStorage.removeItem('templeos_token');
    localStorage.removeItem('templeos_user');
    localStorage.removeItem('templeos_parent_session');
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
