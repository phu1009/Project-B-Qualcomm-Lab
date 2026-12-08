import session from 'express-session';

// secure: 'auto' marks the cookie Secure on https requests (the tablet / admin web
// over https, or a TLS tunnel when TRUST_PROXY=true) and leaves it usable over the
// plain-http LAN address the phone app uses.
// Logins live in memory (restarting the backend logs everyone out). Kept here so a
// deleted account can be logged out everywhere.
const store = new session.MemoryStore();

export const sessionMiddleware = session({
  store,
  secret:            process.env.SESSION_SECRET || 'fallback_secret',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:   'auto',
    httpOnly: true,
    sameSite: 'lax',
    maxAge:   8 * 60 * 60 * 1000,        // 8 hours
  },
});

// Ends every login of one user; -> how many.
export const endUserSessions = (userId) => new Promise((resolve) => {
  store.all((error, sessions) => {
    if (error || !sessions) return resolve(0);
    const sids = Object.entries(sessions)
      .filter(([, data]) => data?.user?.id === userId)
      .map(([sid]) => sid);
    let left = sids.length;
    if (!left) return resolve(0);
    for (const sid of sids) store.destroy(sid, () => { left -= 1; if (!left) resolve(sids.length); });
  });
});
