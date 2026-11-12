import type { ApiErrorCode } from "@slate/contracts";
import type { ZodError } from "zod";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly fields?: Record<string, string>;

  constructor(params: {
    statusCode: number;
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
    cause?: unknown;
  }) {
    super(params.message, { cause: params.cause });
    this.name = "AppError";
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.fields = params.fields;
  }
}

export function zodErrorToAppError(error: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!(key in fields)) {
      fields[key] = issue.message;
    }
  }
  return new AppError({
    statusCode: 400,
    code: "VALIDATION_ERROR",
    message: "The request contains invalid fields.",
    fields,
  });
}
