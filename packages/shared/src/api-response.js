export function successResponse(data, message = "Request successful") {
  return { success: true, message, data };
}

export function errorResponse(message, details) {
  return {
    success: false,
    message,
    ...(details === undefined ? {} : { details }),
  };
}
