import { DomainError } from "@football-reporter/core";
import { ZodError } from "zod";

export function formatApiError(error: unknown, requestId: string, code?: string) {
  if (error instanceof DomainError) {
    return {
      status: error.statusCode,
      body: {
        error: {
          code: error.code,
          message: error.message,
          requestId,
        },
      },
    };
  }

  if (error instanceof ZodError) {
    return {
      status: 400,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          issues: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
          requestId,
        },
      },
    };
  }

  if (code === "NOT_FOUND") {
    return {
      status: 404,
      body: {
        error: {
          code: "NOT_FOUND",
          message: "Endpoint not found",
          requestId,
        },
      },
    };
  }

  if (code === "VALIDATION" || code === "PARSE") {
    return {
      status: 400,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          requestId,
        },
      },
    };
  }

  console.error(
    JSON.stringify({
      level: "error",
      service: "api",
      requestId,
      code,
      msg: error instanceof Error ? error.message : "Unhandled API error",
    }),
  );

  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
        requestId,
      },
    },
  };
}
