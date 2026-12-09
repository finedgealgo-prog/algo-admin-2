import { TOKEN_KEY, USER_KEY } from "../context/AuthContext";

const SESSION_MESSAGE_KEY = "auth:session-message";

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

// The one place a 401 (expired/invalid token) gets handled, project-wide — every page's
// authFetch and every socket's close/error handler should route through this instead of
// each rolling its own logout+redirect. Called from plain utility/socket code that has no
// access to the router or AuthContext, so it can't use useNavigate/logout() directly: it
// clears the same storage AuthContext reads and forces a hard redirect instead. That reload
// is deliberate, not a fallback — it's the only way to guarantee every open WebSocket and
// pending reconnect timer across the whole app actually stops, rather than hoping each one
// remembered to check an "am I logged out" flag.
export function forceLogout(message = "Session expired. Please sign in again."): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.setItem(SESSION_MESSAGE_KEY, message);
  // BASE_URL: "/" locally, "/algo-2/" on the live build (served at finedgealgo.com/algo-2)
  const signin = `${import.meta.env.BASE_URL}signin`;
  if (!window.location.pathname.startsWith(signin)) {
    window.location.assign(signin);
  }
}

// One-shot — SignInForm.tsx calls this on mount to show the flash message, then it's gone.
export function consumeSessionMessage(): string | null {
  const message = sessionStorage.getItem(SESSION_MESSAGE_KEY);
  if (message) sessionStorage.removeItem(SESSION_MESSAGE_KEY);
  return message;
}

// The exact 401 `detail` strings our own JWT check can ever raise — see
// shared/features/auth.py's decode_access_token/_authenticate_request, the sole 401 source
// on JWT-protected routes. Broker/feed session failures (expired Dhan/Zerodha/etc. access
// tokens) are returned by every backend route as HTTP 200 with fields like
// `token_expired`/`session_expired`/`broker_id` instead — see BrokerLogin, HallOfFame,
// Positions "broker-status" — so they never reach this check at all.
//
// This is deliberately an ALLOWLIST, not a blocklist. It used to be the opposite — assume
// any 401 is our own session expiring *unless* the body looked broker-related (a `broker`
// field, or "broker/dhan/zerodha/..." in `detail`) — which silently forced a logout for
// ANY other non-auth 401 whose message didn't happen to name a broker (e.g. "Market is
// closed", or any future route that mis-uses 401 for a business-logic error). Only these
// four exact messages mean our JWT itself is actually invalid; anything else must just
// surface as a normal error, never a logout.
const OWN_SESSION_EXPIRED_DETAILS = new Set([
  "Session expired, please login again",
  "Invalid authentication token",
  "Missing authentication token",
  "User not found",
]);

export async function isOwnSessionExpired(response: Response): Promise<boolean> {
  try {
    const body = await response.clone().json();
    const detail = typeof body?.detail === "string" ? body.detail : "";
    return OWN_SESSION_EXPIRED_DETAILS.has(detail);
  } catch {
    // No JSON body at all — can't confirm this is our own auth failure, so don't log out.
    return false;
  }
}

// Drop-in replacement for fetch() — attaches the bearer token and force-logs-out on a 401
// response, instead of every page hand-rolling the same "if (res.status === 401) {...}".
//
// skipAutoLogout: for calls that can legitimately hit a DIFFERENT trust boundary than our
// own backend — e.g. ORDER_API_BASE, which the Order Pad can point at a wholly separate
// order-execution server (LIVE_ORDER_PLACEMENT). A 401 there — even one worded exactly like
// isOwnSessionExpired's allowlist ("Invalid authentication token", say, if that server's own
// JWT check rejects it for an unrelated reason like a deploy/secret mismatch) — only means
// THAT ONE call failed, not that the user's actual session against our own backend is
// invalid. Forcing a global logout for that would kick the user out of the whole app over
// one order failing, so callers whose 401 shouldn't ever mean "the user's session broke"
// pass this and handle the failed response themselves instead (a per-row error message,
// same as any other failed order).
export async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  opts?: { skipAutoLogout?: boolean },
): Promise<Response> {
  const token = getAuthToken();
  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!opts?.skipAutoLogout && response.status === 401 && (await isOwnSessionExpired(response))) {
    forceLogout();
  }
  return response;
}
