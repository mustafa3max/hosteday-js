/**
 * Low-level async HTTP transport for HosteDay REST APIs built on standard `fetch`.
 */

import type { HostedayTokenProvider } from "../auth/hosteday_token_provider.js";
import type { HostedayConfig } from "../config/hosteday_config.js";
import { HostedayException } from "../exceptions/index.js";
import { QueryBuilder } from "./query_builder.js";

const SUPPORTED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type FetchLike = typeof globalThis.fetch;

export interface HostedayHttpClientOptions {
  config: HostedayConfig;
  tokenProvider?: HostedayTokenProvider | null;
  fetch?: FetchLike;
  timeoutMs?: number;
  onNetworkResult?: (isOnline: boolean) => void;
}

export interface HttpGetOptions {
  id?: string | number | null;
  search?: string | null;
  filters?: Record<string, unknown> | null;
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface HttpPostOptions {
  body?: Record<string, unknown> | null;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface HttpMutationOptions {
  id?: string | number | null;
  body?: Record<string, unknown> | null;
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface HttpRequestOptions {
  method: string;
  path: string;
  id?: string | number | null;
  body?: Record<string, unknown> | null;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export class HostedayHttpClient {
  public readonly config: HostedayConfig;
  public readonly tokenProvider: HostedayTokenProvider | null;
  public readonly timeoutMs: number;
  public readonly onNetworkResult: ((isOnline: boolean) => void) | null;
  private readonly _fetch: FetchLike;

  constructor(options: HostedayHttpClientOptions) {
    this.config = options.config;
    this.tokenProvider = options.tokenProvider ?? null;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.onNetworkResult = options.onNetworkResult ?? null;
    const resolvedFetch = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (typeof resolvedFetch !== "function") {
      throw new HostedayException(
        "No fetch implementation available. Use Node.js 18+, a modern browser, or pass a custom fetch implementation.",
      );
    }
    this._fetch = resolvedFetch;
  }

  async get(path: string, options: HttpGetOptions = {}): Promise<Record<string, unknown>> {
    if (
      options.id !== undefined &&
      options.id !== null &&
      options.filters &&
      Object.keys(options.filters).length > 0
    ) {
      throw new Error(
        "filters are supported only for index GET requests when id is omitted.",
      );
    }

    return this.request({
      method: "GET",
      path,
      id: options.id,
      queryParameters: QueryBuilder.buildResourceQueryParameters({
        queryParameters: options.queryParameters,
        search: options.search,
        filters: options.filters,
        relationField: options.relationField,
        relationValue: options.relationValue,
      }),
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async post(path: string, options: HttpPostOptions = {}): Promise<Record<string, unknown>> {
    return this.request({
      method: "POST",
      path,
      body: options.body,
      queryParameters: options.queryParameters,
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async put(path: string, options: HttpMutationOptions = {}): Promise<Record<string, unknown>> {
    return this.request({
      method: "PUT",
      path,
      id: options.id,
      body: options.body,
      queryParameters: QueryBuilder.buildResourceQueryParameters({
        queryParameters: options.queryParameters,
        relationField: options.relationField,
        relationValue: options.relationValue,
      }),
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async patch(path: string, options: HttpMutationOptions = {}): Promise<Record<string, unknown>> {
    return this.request({
      method: "PATCH",
      path,
      id: options.id,
      body: options.body,
      queryParameters: QueryBuilder.buildResourceQueryParameters({
        queryParameters: options.queryParameters,
        relationField: options.relationField,
        relationValue: options.relationValue,
      }),
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async delete(path: string, options: HttpMutationOptions = {}): Promise<Record<string, unknown>> {
    return this.request({
      method: "DELETE",
      path,
      id: options.id,
      body: options.body,
      queryParameters: QueryBuilder.buildResourceQueryParameters({
        queryParameters: options.queryParameters,
        relationField: options.relationField,
        relationValue: options.relationValue,
      }),
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  /** Sends an `application/x-www-form-urlencoded` POST request (used by broadcasting auth). */
  async postForm(
    path: string,
    options: {
      data: Record<string, string>;
      withAuth?: boolean;
      headers?: Record<string, string> | null;
      timeoutMs?: number;
    },
  ): Promise<Response> {
    const url = this.config.uri(path);
    const requestHeaders = await this.buildHeaders({
      withAuth: options.withAuth ?? true,
      hasJsonBody: false,
      headers: options.headers,
    });
    requestHeaders["Content-Type"] = "application/x-www-form-urlencoded";

    const formBody = new URLSearchParams(options.data).toString();
    const effectiveTimeout = options.timeoutMs ?? this.timeoutMs;

    return this.executeFetch(url, {
      method: "POST",
      headers: requestHeaders,
      body: formBody,
    }, effectiveTimeout);
  }

  async request(options: HttpRequestOptions): Promise<Record<string, unknown>> {
    const normalizedMethod = options.method.trim().toUpperCase();
    if (!SUPPORTED_METHODS.has(normalizedMethod)) {
      throw new HostedayException(`Unsupported HTTP method: ${options.method}`);
    }

    const hasJsonBody =
      options.body !== undefined &&
      options.body !== null &&
      BODY_METHODS.has(normalizedMethod);

    let url = this.config.uri(options.path);
    if (options.id !== undefined && options.id !== null) {
      url = QueryBuilder.appendIdToUrl(url, options.id);
    }

    const fullUrl = QueryBuilder.buildUrlWithQuery(url, options.queryParameters);
    const requestHeaders = await this.buildHeaders({
      withAuth: options.withAuth ?? false,
      hasJsonBody,
      headers: options.headers,
    });

    const effectiveTimeout = options.timeoutMs ?? this.timeoutMs;
    const response = await this.executeFetch(
      fullUrl,
      {
        method: normalizedMethod,
        headers: requestHeaders,
        body: hasJsonBody && options.body ? JSON.stringify(options.body) : undefined,
      },
      effectiveTimeout,
    );

    const rawBody = await response.text();
    let decoded: Record<string, unknown>;
    try {
      decoded = HostedayHttpClient.decodeResponse(rawBody);
    } catch (err) {
      const msg = err instanceof HostedayException ? err.message : String(err);
      throw new HostedayException(`HTTP ${response.status}: ${msg}`, {
        statusCode: response.status,
        response: { raw_body: rawBody },
        error: err,
      });
    }

    if (response.status < 200 || response.status >= 300) {
      throw HostedayException.fromResponse(decoded, {
        statusCode: response.status,
      });
    }

    return decoded;
  }

  private async executeFetch(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            controller.abort();
          }, timeoutMs)
        : null;

    try {
      const response = await this._fetch(url, {
        ...init,
        signal: controller.signal,
      });
      this.onNetworkResult?.(true);
      return response;
    } catch (err) {
      this.onNetworkResult?.(false);
      if (err instanceof Error && err.name === "AbortError") {
        throw new HostedayException("Hosteday request timed out.", { error: err });
      }
      throw new HostedayException(
        `Hosteday network error: ${err instanceof Error ? err.message : String(err)}`,
        { error: err },
      );
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  private async buildHeaders(options: {
    withAuth: boolean;
    hasJsonBody: boolean;
    headers?: Record<string, string> | null;
  }): Promise<Record<string, string>> {
    const result: Record<string, string> = {
      Accept: "application/json",
      ...this.config.defaultHeaders,
    };

    if (options.hasJsonBody) {
      result["Content-Type"] = "application/json";
    }

    if (options.headers) {
      Object.assign(result, options.headers);
    }

    if (options.withAuth) {
      const token = this.tokenProvider ? await this.tokenProvider.getToken() : null;
      const cleanToken = (token ?? "").trim();
      if (!cleanToken) {
        throw new HostedayException("Missing authentication token.", { statusCode: 401 });
      }
      result["Authorization"] = `Bearer ${cleanToken}`;
    }

    return result;
  }

  private static decodeResponse(body: string): Record<string, unknown> {
    const clean = body.trim();
    if (!clean) {
      return {};
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(clean);
    } catch (err) {
      throw new HostedayException("Hosteday returned an invalid JSON response.", {
        error: err,
      });
    }

    if (decoded !== null && typeof decoded === "object" && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>;
    }
    return { data: decoded };
  }

  async close(): Promise<void> {
    // Standard fetch does not require explicit connection teardown.
  }
}
