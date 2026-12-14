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

  async function login(email, password) {
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { email, password });
      localStorage.setItem('templeos_token', res.token);
      localStorage.setItem('templeos_user', JSON.stringify(res.user));
      setUser(res.user);
      return res.user;
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('templeos_token');
    localStorage.removeItem('templeos_user');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
