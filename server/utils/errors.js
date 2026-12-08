export class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details) {
    return new AppError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message = 'Kamu perlu masuk terlebih dahulu.') {
    return new AppError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'Kamu tidak memiliki akses untuk tindakan ini.') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  static notFound(message = 'Data tidak ditemukan.') {
    return new AppError(404, 'NOT_FOUND', message);
  }

  static conflict(message, details) {
    return new AppError(409, 'CONFLICT', message, details);
  }

  static validation(message, details) {
    return new AppError(422, 'VALIDATION_ERROR', message, details);
  }
}

/** Bungkus handler async agar error diteruskan ke error middleware Express. */
export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
