import type { ApiErrorCode } from "@slate/contracts";

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode | "NETWORK_ERROR" | "INVALID_RESPONSE";
  public readonly fields?: Record<string, string>;
  public readonly requestId?: string;

  constructor(params: {
    statusCode: number;
    code: ApiErrorCode | "NETWORK_ERROR" | "INVALID_RESPONSE";
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.fields = params.fields;
    this.requestId = params.requestId;
  }
}

let csrfTokenMemory: string | null = null;

export function setInMemoryCsrfToken(token: string | null): void {
  csrfTokenMemory = token;
}

export function getInMemoryCsrfToken(): string | null {
  return csrfTokenMemory;
}

interface SuccessEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
  };
}

interface ErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
  };
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

async function executeFetchAndParse<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (err) {
    throw new ApiClientError({
      statusCode: 0,
      code: "NETWORK_ERROR",
      message: "Unable to reach the Slate server. Check your connection and try again.",
      ...(err instanceof Error ? {} : {}),
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ApiClientError({
      statusCode: response.status,
      code: "INVALID_RESPONSE",
      message: "Received an unexpected response from the server.",
    });
  }

  if (!response.ok) {
    const errBody = parsed as Partial<ErrorEnvelope>;
    const err = errBody.error;
    throw new ApiClientError({
      statusCode: response.status,
      code: err?.code ?? "INTERNAL_ERROR",
      message: err?.message ?? "Request failed.",
      fields: err?.fields,
      requestId: err?.requestId,
    });
  }

  const okBody = parsed as SuccessEnvelope<T>;
  return okBody.data;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (MUTATING_METHODS.has(method) && csrfTokenMemory) {
    headers["X-CSRF-Token"] = csrfTokenMemory;
  }

  return executeFetchAndParse<T>(path, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
}

export async function uploadBinaryRequest<T>(
  path: string,
  file: Blob,
  contentType: string,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": contentType,
  };
  if (csrfTokenMemory) {
    headers["X-CSRF-Token"] = csrfTokenMemory;
  }

  return executeFetchAndParse<T>(path, {
    method: "PUT",
    headers,
    credentials: "include",
    body: file,
  });
}
