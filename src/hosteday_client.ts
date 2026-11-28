/**
 * Composition Root and high-level HosteDay SDK client supporting multi-project isolation.
 */

import { HostedayAuth } from "./auth/hosteday_auth.js";
import {
  type HostedayAuthStorage,
  HostedayAuthStorageKeys,
  MemoryHostedayAuthStorage,
} from "./auth/hosteday_auth_storage.js";
import {
  HostedayAuthTokenProvider,
  HostedayCombinedTokenProvider,
  type HostedayTokenProvider,
} from "./auth/hosteday_token_provider.js";
import type { HostedayConfig } from "./config/hosteday_config.js";
import { HostedayConnectivity } from "./connectivity/hosteday_connectivity.js";
import { HostedayException } from "./exceptions/index.js";
import type { HostedayFeatures } from "./features/hosteday_features.js";
import {
  type FetchLike,
  HostedayHttpClient,
  type HttpGetOptions,
  type HttpMutationOptions,
  type HttpPostOptions,
  type HttpRequestOptions,
} from "./http/hosteday_http_client.js";
import { HostedayPage, HostedayResponseReader } from "./http/hosteday_response_reader.js";
import { HostedayJobsClient } from "./jobs/hosteday_jobs_client.js";
import { HostedayNotificationClient } from "./notifications/hosteday_notification_client.js";
import type { EncryptedPayloadDecryptor } from "./realtime/hosteday_channel.js";
import {
  HostedayRealtimeClient,
  type WebSocketFactory,
} from "./realtime/hosteday_realtime_client.js";
import { HostedayStaticPages } from "./urls/hosteday_url_resolver.js";

export interface HostedayClientOptions {
  config: HostedayConfig;
  tokenProvider?: HostedayTokenProvider | null;
  fetch?: FetchLike;
  authStorage?: HostedayAuthStorage | null;
  features?: HostedayFeatures | null;
  connectivity?: HostedayConnectivity | null;
  enableActiveProbe?: boolean;
  webSocketFactory?: WebSocketFactory;
  decryptPayload?: EncryptedPayloadDecryptor;
  timeoutMs?: number;
}

export interface CrudIndexOptions {
  page?: number | null;
  perPage?: number | null;
  search?: string | null;
  filters?: Record<string, unknown> | null;
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface CrudShowOptions {
  search?: string | null;
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface CrudCreateOptions {
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface CrudUpdateOptions {
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
  partial?: boolean;
}

export interface CrudDeleteOptions {
  body?: Record<string, unknown> | null;
  relationField?: string | null;
  relationValue?: unknown;
  queryParameters?: Record<string, unknown> | null;
  withAuth?: boolean;
  headers?: Record<string, string> | null;
  timeoutMs?: number;
}

export interface PublishEventOptions {
  channel: string;
  event: string;
  payload: Record<string, unknown>;
}

export class HostedayClient {
  public readonly config: HostedayConfig;
  public readonly tokenProvider: HostedayTokenProvider | null;
  public readonly authStorage: HostedayAuthStorage;
  public readonly features: HostedayFeatures;
  public readonly effectiveTokenProvider: HostedayTokenProvider;
  public readonly connectivity: HostedayConnectivity;
  public readonly http: HostedayHttpClient;
  public readonly realtime: HostedayRealtimeClient;
  public readonly notifications: HostedayNotificationClient;
  public readonly jobs: HostedayJobsClient;
  public readonly auth: HostedayAuth;

  constructor(options: HostedayClientOptions) {
    this.config = options.config;
    this.tokenProvider = options.tokenProvider ?? null;
    this.authStorage = options.authStorage ?? new MemoryHostedayAuthStorage();
    this.features = options.features ?? options.config.features;

    const authTokenProvider = new HostedayAuthTokenProvider(this.authStorage);
    this.effectiveTokenProvider = new HostedayCombinedTokenProvider({
      primary: authTokenProvider,
      fallback: this.tokenProvider,
    });

    this.connectivity =
      options.connectivity ??
      new HostedayConnectivity({
        config: this.config,
        fetch: options.fetch,
        enableActiveProbe: options.enableActiveProbe ?? true,
      });

    this.http = new HostedayHttpClient({
      config: this.config,
      tokenProvider: this.effectiveTokenProvider,
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? 30_000,
      onNetworkResult: (isOnline) => {
        if (isOnline) {
          this.connectivity.reportSuccess();
        } else {
          this.connectivity.reportFailure();
        }
      },
    });

    this.realtime = new HostedayRealtimeClient({
      config: this.config,
      tokenProvider: this.effectiveTokenProvider,
      authStorage: this.authStorage,
      fetch: options.fetch,
      webSocketFactory: options.webSocketFactory,
      decryptPayload: options.decryptPayload,
      headersCallback: async () => {
        const sessionToken = this.auth.currentSession?.accessToken.trim() ?? "";
        const currentToken =
          sessionToken ||
          (await this.effectiveTokenProvider.getToken()) ||
          (await this.authStorage.read(HostedayAuthStorageKeys.ACCESS_TOKEN)) ||
          "";
        const cleanToken = currentToken.trim();
        const headers: Record<string, string> = {
          Accept: "application/json",
          ...this.config.defaultHeaders,
        };
        const apiToken = (this.config.apiToken ?? "").trim();
        if (apiToken) {
          headers["X-Api-Token"] = apiToken;
          if (this.config.apiTokenHeader) {
            headers[this.config.apiTokenHeader] = apiToken;
          }
        }
        if (cleanToken) {
          headers["Authorization"] = `Bearer ${cleanToken}`;
        }
        return headers;
      },
    });

    this.notifications = new HostedayNotificationClient({
      config: this.config,
      http: this.http,
      tokenProvider: this.effectiveTokenProvider,
    });

    this.jobs = new HostedayJobsClient({
      config: this.config,
      http: this.http,
      tokenProvider: this.effectiveTokenProvider,
    });

    this.auth = new HostedayAuth({
      config: this.config,
      http: this.http,
      storage: this.authStorage,
      onSessionCleared: async () => {
        await this.realtime.disconnect();
      },
      onBeforeSignOut: async () => {
        const currentDeviceToken = this.notifications.currentToken;
        if (currentDeviceToken) {
          try {
            const accessToken = await this.auth.getAccessToken();
            await this.notifications.unregisterDeviceToken({
              token: currentDeviceToken,
              deviceId: this.notifications.currentDeviceId,
              action: "unlink",
              logoutOnly: true,
              accessToken,
            });
          } catch {
            // Non-blocking logout hook
          }
        }
      },
      onSessionActivated: async () => {
        const currentDeviceToken = this.notifications.currentToken;
        if (currentDeviceToken) {
          try {
            const accessToken = await this.auth.getAccessToken();
            await this.notifications.syncDeviceToken({
              token: currentDeviceToken,
              accessToken,
              deviceId: this.notifications.currentDeviceId,
              deviceType: this.notifications.currentDeviceType,
              deviceName: this.notifications.currentDeviceName,
            });
          } catch {
            // Non-blocking login hook
          }
        }
        if (
          this.config.hasRealtime &&
          this.features.isRealtimeEnabled &&
          !this.realtime.isConnected
        ) {
          try {
            await this.realtime.connect();
          } catch {
            // Non-blocking realtime hook
          }
        }
      },
    });
  }

  /** Root URL of the project, e.g. `https://max.hosteday.com`. */
  get host(): string {
    return this.config.host;
  }

  /** Effective REST base URL, normally `{host}/api`. */
  get apiBaseUrl(): string {
    return this.config.apiBaseUrl;
  }

  /** Public static page accessor, e.g. `client.staticPages['privacy']`. */
  get staticPages(): HostedayStaticPages {
    return new HostedayStaticPages(this.config.urls);
  }

  /** Resolves a relative public file path under `/storage`; preserves external HTTP(S) URLs. */
  storageUrl(path: string): string {
    return this.config.urls.storage(path);
  }

  /** Restores persisted auth session and starts periodic connectivity probing. */
  async initialize(): Promise<void> {
    await this.auth.initialize();
    this.connectivity.start();
  }

  // ------------------------------------------------------------------
  // Standard High-Level CRUD Interface (5 Semantic Operations)
  // ------------------------------------------------------------------

  /** Fetches one paginated page or flat list, unwrapping the HosteDay envelope automatically. */
  async index<T = Record<string, unknown>>(
    path: string,
    options: CrudIndexOptions = {},
  ): Promise<HostedayPage<T>> {
    if (
      options.page !== undefined &&
      options.page !== null &&
      (!Number.isInteger(options.page) || options.page < 1)
    ) {
      throw new Error("page must be a positive integer.");
    }
    if (
      options.perPage !== undefined &&
      options.perPage !== null &&
      (!Number.isInteger(options.perPage) || options.perPage < 1)
    ) {
      throw new Error("perPage must be a positive integer.");
    }

    const mergedQuery: Record<string, unknown> = options.queryParameters
      ? { ...options.queryParameters }
      : {};
    if (options.page !== undefined && options.page !== null) {
      mergedQuery["page"] = options.page;
    }
    if (options.perPage !== undefined && options.perPage !== null) {
      mergedQuery["per_page"] = options.perPage;
    }

    const response = await this.get(path, {
      search: options.search,
      filters: options.filters,
      relationField: options.relationField,
      relationValue: options.relationValue,
      queryParameters: Object.keys(mergedQuery).length > 0 ? mergedQuery : null,
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
    return HostedayResponseReader.index<T>(response);
  }

  /** Fetches a single record by `id`, unwrapping the HosteDay resource envelope automatically. */
  async show<T = Record<string, unknown>>(
    path: string,
    id: string | number,
    options: CrudShowOptions = {},
  ): Promise<T> {
    const response = await this.get(path, {
      id,
      search: options.search,
      relationField: options.relationField,
      relationValue: options.relationValue,
      queryParameters: options.queryParameters,
      withAuth: options.withAuth ?? false,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
    return HostedayResponseReader.show<T>(response);
  }

  /** Creates a new resource at `path` via authenticated `POST` and unwraps the record. */
  async create<T = Record<string, unknown>>(
    path: string,
    body: Record<string, unknown>,
    options: CrudCreateOptions = {},
  ): Promise<T> {
    const response = await this.post(path, {
      body,
      queryParameters: options.queryParameters,
      withAuth: options.withAuth ?? true,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
    return HostedayResponseReader.unwrapRecord<T>(response);
  }

  /**
   * Updates a resource by `id` (auto-falling back from `PATCH` to `PUT` on 404/405)
   * and unwraps the record automatically.
   */
  async update<T = Record<string, unknown>>(
    path: string,
    id: string | number,
    body: Record<string, unknown>,
    options: CrudUpdateOptions = {},
  ): Promise<T> {
    const partial = options.partial ?? true;
    const mutationOptions: HttpMutationOptions = {
      id,
      body,
      relationField: options.relationField,
      relationValue: options.relationValue,
      queryParameters: options.queryParameters,
      withAuth: options.withAuth ?? true,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    };

    if (partial) {
      try {
        const response = await this.patch(path, mutationOptions);
        return HostedayResponseReader.unwrapRecord<T>(response);
      } catch (err) {
        if (
          !(err instanceof HostedayException) ||
          (err.statusCode !== 404 && err.statusCode !== 405)
        ) {
          throw err;
        }
      }
    }

    const response = await this.put(path, mutationOptions);
    return HostedayResponseReader.unwrapRecord<T>(response);
  }

  /** Deletes a resource at `path` (with optional `id`) and returns `{ deleted: true, ... }`. */
  async delete(
    path: string,
    id?: string | number | null,
    options: CrudDeleteOptions = {},
  ): Promise<Record<string, unknown> & { deleted: boolean }> {
    const response = await this.http.delete(path, {
      id,
      body: options.body,
      relationField: options.relationField,
      relationValue: options.relationValue,
      queryParameters: options.queryParameters,
      withAuth: options.withAuth ?? true,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
    return HostedayResponseReader.unwrapDelete(response);
  }

  // ------------------------------------------------------------------
  // Low-Level HTTP Methods
  // ------------------------------------------------------------------

  async request(options: HttpRequestOptions): Promise<Record<string, unknown>> {
    return this.http.request(options);
  }

  async get(path: string, options: HttpGetOptions = {}): Promise<Record<string, unknown>> {
    return this.http.get(path, options);
  }

  async post(path: string, options: HttpPostOptions = {}): Promise<Record<string, unknown>> {
    return this.http.post(path, {
      ...options,
      withAuth: options.withAuth ?? true,
    });
  }

  async put(path: string, options: HttpMutationOptions = {}): Promise<Record<string, unknown>> {
    return this.http.put(path, {
      ...options,
      withAuth: options.withAuth ?? true,
    });
  }

  async patch(path: string, options: HttpMutationOptions = {}): Promise<Record<string, unknown>> {
    return this.http.patch(path, {
      ...options,
      withAuth: options.withAuth ?? true,
    });
  }

  // ------------------------------------------------------------------
  // Realtime REST Event Publishing Helpers
  // ------------------------------------------------------------------

  async publishPublicEvent(options: PublishEventOptions): Promise<Record<string, unknown>> {
    const payloadDict = { ...options.payload };
    return this.post(this.config.publicEventsPath, {
      withAuth: false,
      body: {
        channel: options.channel.trim(),
        event: options.event,
        data: payloadDict,
        payload: payloadDict,
      },
    });
  }

  async publishPrivateEvent(options: PublishEventOptions): Promise<Record<string, unknown>> {
    const cleaned = options.channel.trim();
    const normalized = cleaned.startsWith("private-") ? cleaned : `private-${cleaned}`;
    const payloadDict = { ...options.payload };
    return this.post(this.config.privateEventsPath, {
      withAuth: true,
      body: {
        channel: normalized,
        event: options.event,
        data: payloadDict,
        payload: payloadDict,
      },
    });
  }

  async publishPresenceEvent(options: PublishEventOptions): Promise<Record<string, unknown>> {
    const cleaned = options.channel.trim();
    const normalized = cleaned.startsWith("presence-") ? cleaned : `presence-${cleaned}`;
    const payloadDict = { ...options.payload };
    return this.post(this.config.presenceEventsPath, {
      withAuth: true,
      body: {
        channel: normalized,
        event: options.event,
        data: payloadDict,
        payload: payloadDict,
      },
    });
  }

  // ------------------------------------------------------------------
  // Deterministic Disposal Sequence
  // ------------------------------------------------------------------

  /** Releases resources in strict order: connectivity -> notifications -> jobs -> realtime -> auth -> http. */
  async dispose(): Promise<void> {
    await this.connectivity.dispose();
    await this.notifications.dispose();
    await this.jobs.dispose();
    await this.realtime.disconnect();
    await this.auth.dispose();
    await this.http.close();
  }
}
