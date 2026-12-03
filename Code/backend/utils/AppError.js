export class AppError extends Error {
  // `code` is a stable machine-readable reason the client can act on
  // (e.g. 'request_required' opens the request form); the message is for people.
  constructor(message, statusCode = 500, code = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
    if (code) this.errorCode = code;
  }
}
