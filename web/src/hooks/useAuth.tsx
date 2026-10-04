import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface User {
  id: number;
  email: string;
  name: string;
}

interface AuthCtx {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  loading: boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('zizz_token'));
  const [loading, setLoading] = useState(!!localStorage.getItem('zizz_token'));

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    fetch(`${API}/api/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => setUser(data.user))
      .catch(() => { setToken(null); localStorage.removeItem('zizz_token'); })
      .finally(() => setLoading(false));
  }, [token]);

  async function login(email: string, password: string) {
    const r = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(e.message ?? 'Login failed');
    }
    const data = await r.json();
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem('zizz_token', data.token);
  }

  async function register(name: string, email: string, password: string) {
    const r = await fetch(`${API}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(e.message ?? 'Registration failed');
    }
    const data = await r.json();
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem('zizz_token', data.token);
  }

  function logout() {
    setToken(null);
    setUser(null);
    localStorage.removeItem('zizz_token');
  }

  return <Ctx.Provider value={{ user, token, login, register, logout, loading }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
