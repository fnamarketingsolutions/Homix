import { ZodError } from "zod";
import { errorResponse } from "@homix/shared";

export function notFoundHandler(request, response) {
  response.status(404).json(
    errorResponse(`Route not found: ${request.method} ${request.originalUrl}`),
  );
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    next(error);
    return;
  }

  const statusCode =
    error instanceof ZodError ? 400 : error.statusCode || error.status || 500;
  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : error.message || "Internal server error";
  const details =
    error instanceof ZodError
      ? error.issues.map(({ code, path, message }) => ({ code, path, message }))
      : undefined;

  if (statusCode >= 500) {
    console.error("Request failed:", error);
  }

  response.status(statusCode).json(errorResponse(message, details));
}
