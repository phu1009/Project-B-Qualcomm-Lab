import session from 'express-session';

// secure: 'auto' marks the cookie Secure on https requests (the tablet / admin web
// over https, or a TLS tunnel when TRUST_PROXY=true) and leaves it usable over the
// plain-http LAN address the phone app uses.
export const sessionMiddleware = session({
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
