// server/src/server.js
const Sentry = require('@sentry/node');

Sentry.init({
  dsn: process.env.SENTRY_DSN || undefined,
  environment: process.env.NODE_ENV || 'development',
  tracesSampleRate: 0.1,
});

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const prisma = require('./config/prisma');
const authRoutes = require('./routes/auth.routes');
const studyRoutes = require('./routes/study.routes');
const errorHandler = require('./middleware/errorHandler');
const { generalLimiter, aiLimiter, authLimiter } = require('./middleware/rateLimiter');

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);

if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    const proto = req.get('x-forwarded-proto');
    if (proto && proto !== 'https') {
      return res.redirect(301, `https://${req.get('host')}${req.originalUrl}`);
    }
    next();
  });
}

const allowedOrigins = [process.env.CLIENT_URL, 'http://localhost:5173'].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (process.env.NODE_ENV === 'production') {
        return origin === process.env.CLIENT_URL
          ? callback(null, true)
          : callback(new Error('Not allowed by CORS'));
      }
      return allowedOrigins.includes(origin)
        ? callback(null, true)
        : callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '1mb' }));

// Rate limiting
app.use('/api/', generalLimiter);
app.use('/api/ai/', aiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/signup', authLimiter);
app.post('/api/study-sets', aiLimiter);

// Health check
app.get('/api/health', async (req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ success: true, data: { status: 'ok', database: 'connected' } });
  } catch (err) {
    next(err);
  }
});

// Feature routes
app.use('/api/auth', authRoutes);
app.use('/api', studyRoutes);

// Sentry error handler comes after routes and before custom error middleware
Sentry.setupExpressErrorHandler(app);

// Final centralized error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`ActiveRecall API listening on http://localhost:${PORT}`);
});