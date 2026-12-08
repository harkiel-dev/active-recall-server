// server/src/middleware/rateLimiter.js
const rateLimit = require('express-rate-limit');

function createJsonLimiter({ windowMs, max, message, code = 'RATE_LIMIT_EXCEEDED' }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: { message, code },
      });
    },
  });
}

const generalLimiter = createJsonLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests. Please try again later.',
});

const aiLimiter = createJsonLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'AI request limit reached. Please try again later.',
});

const authLimiter = createJsonLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many authentication attempts. Please try again later.',
});

module.exports = {
  generalLimiter,
  aiLimiter,
  authLimiter,
};