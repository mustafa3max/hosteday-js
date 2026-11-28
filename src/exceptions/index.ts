/**
 * Unified exception hierarchy for the HosteDay JavaScript / TypeScript SDK.
 */

export interface HostedayExceptionOptions {
  statusCode?: number | null;
  validationErrors?: Record<string, string[]>;
  response?: Record<string, unknown> | null;
  error?: unknown;
}

export class HostedayException extends Error {
  public readonly statusCode: number | null;
  public readonly validationErrors: Record<string, string[]>;
  public readonly response: Record<string, unknown> | null;
  public readonly error: unknown;

  constructor(message: string, options: HostedayExceptionOptions = {}) {
    super(message);
    this.name = "HostedayException";
    this.statusCode = options.statusCode ?? null;
    this.validationErrors = options.validationErrors
      ? Object.fromEntries(
          Object.entries(options.validationErrors).map(([k, v]) => [String(k), [...v]]),
        )
      : {};
    this.response = options.response ? { ...options.response } : null;
    this.error = options.error ?? null;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static fromResponse(
    response: Record<string, unknown>,
    options: { statusCode?: number | null; error?: unknown } = {},
  ): HostedayException {
    const statusCode = options.statusCode ?? null;
    let message = HostedayException.extractMessage(response);
    if (!message) {
      if (statusCode === 429) {
        message = "Too many requests (HTTP 429).";
      } else {
        message = `Hosteday request failed (HTTP ${statusCode ?? "unknown"}).`;
      }
    }

    const validationErrors = HostedayException.extractValidationErrors(response);
    return new HostedayException(message, {
      statusCode,
      validationErrors,
      response,
      error: options.error,
    });
  }

  get hasValidationErrors(): boolean {
    return Object.keys(this.validationErrors).length > 0;
  }

  get isValidationError(): boolean {
    return this.statusCode === 422;
  }

  get isUnauthenticated(): boolean {
    return this.statusCode === 401;
  }

  get isForbidden(): boolean {
    return this.statusCode === 403;
  }

  get isNotFound(): boolean {
    return this.statusCode === 404;
  }

  get isServerError(): boolean {
    return this.statusCode !== null && this.statusCode >= 500;
  }

  firstErrorFor(field: string): string | null {
    const errors = this.validationErrors[field];
    return errors && errors.length > 0 ? (errors[0] ?? null) : null;
  }

  get firstValidationError(): string | null {
    for (const errors of Object.values(this.validationErrors)) {
      if (errors.length > 0 && errors[0]) {
        return errors[0];
      }
    }
    return null;
  }

  get displayMessage(): string {
    return this.firstValidationError ?? this.message;
  }

  override toString(): string {
    const parts: string[] = [`message: ${this.message}`];
    if (this.statusCode !== null) {
      parts.push(`statusCode: ${this.statusCode}`);
    }
    if (this.hasValidationErrors) {
      parts.push(`validationErrors: ${JSON.stringify(this.validationErrors)}`);
    }
    return `${this.name}(${parts.join(", ")})`;
  }

  private static extractMessage(response: Record<string, unknown>): string | null {
    const rawMessage = response["message"];
    if (typeof rawMessage === "string" && rawMessage.trim()) {
      return rawMessage.trim();
    }

    const rawError = response["error"];
    if (typeof rawError === "string" && rawError.trim()) {
      return rawError.trim();
    }

    if (rawError && typeof rawError === "object" && !Array.isArray(rawError)) {
      const nested = (rawError as Record<string, unknown>)["message"];
      if (typeof nested === "string" && nested.trim()) {
        return nested.trim();
      }
    }

    return null;
  }

  private static extractValidationErrors(
    response: Record<string, unknown>,
  ): Record<string, string[]> {
    const rawErrors = response["errors"];
    if (!rawErrors || typeof rawErrors !== "object" || Array.isArray(rawErrors)) {
      return {};
    }

    const result: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(rawErrors as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        result[key] = value.map((item) => String(item));
      } else if (typeof value === "string") {
        result[key] = [value];
      } else if (value !== null && value !== undefined) {
        result[key] = [String(value)];
      }
    }
    return result;
  }
}

export interface HostedayAuthExceptionOptions extends HostedayExceptionOptions {
  code: string;
}

export class HostedayAuthException extends HostedayException {
  public readonly code: string;

  constructor(message: string, options: HostedayAuthExceptionOptions) {
    super(message, options);
    this.name = "HostedayAuthException";
    this.code = options.code;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static fromHostedayException(exception: HostedayException): HostedayAuthException {
    let rawError: unknown = null;
    if (exception.response !== null) {
      rawError = exception.response["error"] ?? exception.response;
    }

    let serverCode: string | null = null;
    if (rawError && typeof rawError === "object" && !Array.isArray(rawError)) {
      const errObj = rawError as Record<string, unknown>;
      const rawCode = errObj["code"] ?? errObj["error_code"];
      if (rawCode !== null && rawCode !== undefined && String(rawCode).trim()) {
        serverCode = String(rawCode).trim();
      }
    }

    return new HostedayAuthException(exception.message, {
      code: serverCode ?? HostedayAuthException.codeFromStatus(exception.statusCode),
      statusCode: exception.statusCode,
      validationErrors: exception.validationErrors,
      response: exception.response,
      error: exception.error,
    });
  }

  private static codeFromStatus(statusCode: number | null): string {
    switch (statusCode) {
      case 400:
        return "invalid-argument";
      case 401:
        return "invalid-credentials";
      case 403:
        return "permission-denied";
      case 409:
        return "email-already-in-use";
      case 422:
        return "validation-failed";
      default:
        return "auth-request-failed";
    }
  }
}

export class HostedayRealtimeAuthorizationException extends HostedayException {
  constructor(
    message: string,
    options: Omit<HostedayExceptionOptions, "validationErrors"> = {},
  ) {
    super(message, {
      statusCode: options.statusCode !== undefined ? options.statusCode : 401,
      response: options.response,
      error: options.error,
    });
    this.name = "HostedayRealtimeAuthorizationException";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
