// server/src/middleware/errorHandler.js
function errorHandler(err, req, res, next) {
  console.error(`[Error ${req.method} ${req.originalUrl}]:`, err);

  if (err.status && Number.isInteger(err.status)) {
    const message =
      process.env.NODE_ENV === 'production' && err.status >= 500
        ? 'Something went wrong while processing your request.'
        : err.message;

    return res.status(err.status).json({
      success: false,
      error: {
        message,
        code: err.code || 'REQUEST_ERROR',
      },
    });
  }

  if (err.code === 'P2002') {
    return res.status(409).json({
      success: false,
      error: {
        message: 'A record with that unique value already exists.',
        code: 'CONFLICT_ERROR',
      },
    });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      error: {
        message: 'Requested record was not found.',
        code: 'NOT_FOUND',
      },
    });
  }

  const message =
    process.env.NODE_ENV === 'production'
      ? 'Something went wrong. Please try again.'
      : err.message || 'Internal server error';

  return res.status(500).json({
    success: false,
    error: {
      message,
      code: err.code || 'INTERNAL_SERVER_ERROR',
    },
  });
}

module.exports = errorHandler;