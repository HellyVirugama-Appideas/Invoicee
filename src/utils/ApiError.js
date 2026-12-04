class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
  static badRequest(m, d) { return new ApiError(400, m, d); }
  static unauthorized(m = 'Unauthorized') { return new ApiError(401, m); }
  static forbidden(m = "You don't have permission to do this") { return new ApiError(403, m); }
  static notFound(m = 'Record not found') { return new ApiError(404, m); }
  static conflict(m) { return new ApiError(409, m); }
}
module.exports = ApiError;
