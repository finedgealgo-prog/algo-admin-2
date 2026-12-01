import type React from "react";
import { createContext, useState, useContext, useEffect } from "react";

// Login/register are served by algo-2_0's algo.trade (:8010, /algo/auth/*).
// Same JWT secret as the old :8000 services, so the token works everywhere.
const API_BASE =
  ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";
// Exported so authGuard.ts (the shared authFetch/forceLogout used project-wide)
// reads/clears the exact same storage this context does — a duplicated key
// string here would silently desync the two.
export const TOKEN_KEY = "algoadmin_access_token";
export const USER_KEY = "algoadmin_user";

export interface AuthUser {
  id: string;
  mobile: string;
  name: string;
  email: string;
  referral_code: string | null;
  created_at: string;
  is_admin?: boolean;
  // "subadmin" manages investors; "investor" only sees PnL Analysis + Positions for one account
  role?: "subadmin" | "investor" | "";
  pnl_account_id?: string;
  algotest_broker_id?: string;
  telegram_username?: string;
  telegram_linked?: boolean;
}

interface RegisterPayload {
  mobile: string;
  name: string;
  email: string;
  password: string;
  referral_code?: string;
}

type AuthContextType = {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  login: (mobile: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body.detail || "Something went wrong";
  } catch {
    return "Something went wrong";
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Session restore used to call GET /auth/me here to re-validate the token
  // on every app boot — that request's CORS preflight was taking ~6s and
  // blanking the whole app (PrivateRoute renders null while isLoading)
  // before anything could paint. login()/register() already hand back the
  // full user object, so it's cached in localStorage alongside the token
  // and read back synchronously — no network round-trip, no blank-page
  // wait. Trade-off: a token revoked server-side won't be caught until
  // some other API call 401s (there's no global 401-handler yet to force
  // a logout at that point either) — acceptable, this was the only caller
  // of /auth/me.
  useEffect(() => {
    const storedToken = localStorage.getItem(TOKEN_KEY);
    const storedUserRaw = localStorage.getItem(USER_KEY);
    if (!storedToken || !storedUserRaw) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      setIsLoading(false);
      return;
    }
    try {
      setUser(JSON.parse(storedUserRaw) as AuthUser);
      setToken(storedToken);
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
    setIsLoading(false);

    // Background refresh (never blocks the first paint above): picks up changes made to the
    // user after they logged in — e.g. a sub-admin role or an investor's assigned account —
    // without a logout/login. Failures are ignored; the cached user stays.
    fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${storedToken}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((fresh: AuthUser | null) => {
        if (!fresh?.id || localStorage.getItem(TOKEN_KEY) !== storedToken) return;
        localStorage.setItem(USER_KEY, JSON.stringify(fresh));
        setUser(fresh);
      })
      .catch(() => {});
  }, []);

  const applySession = (accessToken: string, authUser: AuthUser) => {
    localStorage.setItem(TOKEN_KEY, accessToken);
    localStorage.setItem(USER_KEY, JSON.stringify(authUser));
    setToken(accessToken);
    setUser(authUser);
  };

  const login = async (mobile: string, password: string): Promise<AuthUser> => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile, password }),
    });
    if (!res.ok) throw new Error(await parseError(res));
    const data = await res.json();
    applySession(data.access_token, data.user);
    return data.user as AuthUser;
  };

  const register = async (payload: RegisterPayload) => {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await parseError(res));
    const data = await res.json();
    applySession(data.access_token, data.user);
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
