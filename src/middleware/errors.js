import { logger } from '../utils/logger.js';

export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, req, res, next) {
  logger.error(error.message, {
    endpoint: req.originalUrl,
    method: req.method,
    user: req.user ? req.user.id : undefined,
    stack: error.stack
  });
  const status = error.code === 11000 ? 409 : error.statusCode
    || (error.name === 'ValidationError' || error.name === 'CastError' ? 400 : null)
    || (error.name === 'MulterError' && error.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  const message = error.code === 11000 ? 'An account with this email already exists' : status === 500 ? 'Internal server error' : error.message;
  res.status(status).json({ message });
}
