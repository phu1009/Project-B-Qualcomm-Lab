import express    from 'express';
import cors       from 'cors';
import fs         from 'fs';
import path       from 'path';
import { fileURLToPath } from 'url';

import { sessionMiddleware } from './config/session.js';
import { apiLimiter }        from './middleware/rateLimiter.js';
import { errorHandler }      from './middleware/errorHandler.js';
import { scanDebug, scanLog } from './utils/scanLog.js';
import authRoutes            from './routes/auth.routes.js';
import reservationRoutes     from './routes/reservation.routes.js';
import unitRoutes            from './routes/units.routes.js';
import timetableRoutes       from './routes/timetable.routes.js';
import feedbackRoutes        from './routes/feedback.routes.js';
import adminRoutes           from './routes/admin.routes.js';
import notificationRoutes    from './routes/notification.routes.js';
import requestRoutes         from './routes/request.routes.js';
import itemRoutes            from './routes/item.routes.js';
import { kioskRouter, attendanceRouter } from './routes/attendance.routes.js';

const app  = express();

// Behind a TLS tunnel / reverse proxy, trust its X-Forwarded-Proto so secure
// cookies and req.secure work.
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

// ─── CORS ─────────────────────────────────────────────────────────────────────
export const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:8081')
  .split(',')
  .map(o => o.trim());

const corsOptions = {
  credentials:         true,
  methods:             ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders:      ['Content-Type', 'Authorization', 'X-Kiosk-Key'],
  exposedHeaders:      ['X-Total-Count'],
  optionsSuccessStatus: 200,
};

// Allowed: no Origin (same-origin navigation, native apps), the listed origins, and
// this server's own origin (browsers send Origin even for same-origin module
// scripts and POSTs when the built web app is served from here).
app.use(cors((req, callback) => {
  const origin = req.get('Origin');
  const self = `${req.protocol}://${req.get('host')}`;
  if (!origin || origin === self || allowedOrigins.includes(origin)) {
    return callback(null, { ...corsOptions, origin: true });
  }
  callback(new Error(`CORS blocked: ${origin}`));
}));

// ─── Middleware ────────────────────────────────────────────────────────────────
// SCAN_DEBUG: log every scan-related HTTP request with its final status, including
// ones rejected before the handler (401 not logged in, 413 too large, 429 rate limit).
app.use((req, res, next) => {
  if (!scanDebug() || !/^\/api\/(reservations\/scan-frame|units\/resolve|reservations\/?$|reservations\/\d+\/return)/.test(req.path)) {
    return next();
  }
  const started = Date.now();
  const path = req.path; // routers rewrite req.path before 'finish'
  res.on('finish', () => scanLog('http', {
    method: req.method, path, status: res.statusCode,
    bytes: req.headers['content-length'], ms: Date.now() - started,
  }));
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use(sessionMiddleware);
app.use('/api', apiLimiter);               

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth',         authRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/units',        unitRoutes);
app.use('/api/timetable',    timetableRoutes);
app.use('/api/feedback',     feedbackRoutes);
app.use('/api/admin',        adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/requests',     requestRoutes);
app.use('/api/items',        itemRoutes);
app.use('/api/kiosk',        kioskRouter);
app.use('/api/attendance',   attendanceRouter);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ─── Built admin web app (optional) ───────────────────────────────────────────
// SERVE_WEB=true serves frontend/dist (npm run build there) from this same origin,
// so the pages and /api share one address: one tunnel, no CORS, no mixed content.
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)),
  process.env.WEB_DIST || '../frontend/dist');
if (process.env.SERVE_WEB === 'true') {
  if (!fs.existsSync(path.join(webDist, 'index.html'))) {
    console.warn(`  SERVE_WEB=true but ${webDist} has no index.html (run npm run build in frontend/)`);
  } else {
    app.use(express.static(webDist, { index: false }));
    // Client-side routes (/kiosk, /admin/...) all load the app shell.
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }
}

// ─── Error handler (must be placed last) ───────────────────────────────────────
app.use(errorHandler);

export default app;
