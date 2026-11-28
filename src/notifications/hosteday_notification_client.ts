/**
 * Push notification client managing device tokens, automatic 404 fallback to `/api/device-tokens`,
 * topics, registered devices, and server-side push dispatching.
 */

import type { HostedayTokenProvider } from "../auth/hosteday_token_provider.js";
import type { HostedayConfig } from "../config/hosteday_config.js";
import { ObservableState, type StateListener } from "../connectivity/observable_state.js";
import { HostedayException } from "../exceptions/index.js";
import type { HostedayHttpClient } from "../http/hosteday_http_client.js";
import { HostedayNotificationResponse } from "./hosteday_notification_response.js";

export interface HostedayNotificationClientOptions {
  config: HostedayConfig;
  http: HostedayHttpClient;
  tokenProvider?: HostedayTokenProvider | null;
}

export interface SyncDeviceTokenOptions {
  token: string;
  accessToken?: string | null;
  deviceType?: string | null;
  deviceId?: string | null;
  deviceName?: string | null;
  endpoint?: string | null;
}

export interface UnregisterDeviceTokenOptions {
  token: string;
  deviceId?: string | null;
  action?: string | null;
  logoutOnly?: boolean;
  accessToken?: string | null;
  endpoint?: string | null;
}

export interface SendNotificationOptions {
  title: string;
  body: string;
  recipientUserId?: string | null;
  recipientToken?: string | null;
  topic?: string | null;
  data?: Record<string, unknown> | null;
  provider?: string | null;
}

export class HostedayNotificationClient {
  public readonly config: HostedayConfig;
  public readonly http: HostedayHttpClient;
  public readonly tokenProvider: HostedayTokenProvider | null;

  private readonly _tokenState = new ObservableState<string | null>(null);
  private readonly _subscribedTopics = new Set<string>();

  public currentDeviceId: string | null = null;
  public currentDeviceType: string | null = null;
  public currentDeviceName: string | null = null;
  private _disposed = false;

  constructor(options: HostedayNotificationClientOptions) {
    this.config = options.config;
    this.http = options.http;
    this.tokenProvider = options.tokenProvider ?? null;

    if (this.config.defaultNotificationTopic?.trim()) {
      this._subscribedTopics.add(this.config.defaultNotificationTopic.trim());
    }
  }

  get isEnabled(): boolean {
    return this.config.notificationsEnabled;
  }

  get currentToken(): string | null {
    return this._tokenState.value;
  }

  onTokenChanged(): AsyncIterableIterator<string | null> {
    return this._tokenState.stream({ replayCurrent: true });
  }

  subscribeTokenChanged(listener: StateListener<string | null>): () => void {
    return this._tokenState.subscribe(listener, { replayCurrent: true });
  }

  get subscribedTopics(): ReadonlySet<string> {
    return new Set(this._subscribedTopics);
  }

  async syncDeviceToken(options: SyncDeviceTokenOptions): Promise<Record<string, unknown>> {
    return this.registerDeviceToken(options);
  }

  async registerDeviceToken(options: SyncDeviceTokenOptions): Promise<Record<string, unknown>> {
    this.ensureNotDisposed();
    const cleanToken = options.token.trim();
    if (!cleanToken) {
      throw new HostedayException("A valid device token is required.");
    }

    const cleanAccess = (options.accessToken ?? "").trim();
    const hasExplicitAuth = Boolean(cleanAccess);
    const hasAuth = hasExplicitAuth || (await this.hasAuthenticatedUser());

    const body: Record<string, unknown> = {
      device_token: cleanToken,
      token: cleanToken,
    };
    if (options.deviceType) {
      body["device_type"] = options.deviceType;
    }
    if (options.deviceId) {
      body["device_id"] = options.deviceId;
    }
    if (options.deviceName) {
      body["device_name"] = options.deviceName;
    }

    const headers = hasExplicitAuth ? { Authorization: `Bearer ${cleanAccess}` } : null;
    const targetPath = options.endpoint || this.config.registerDeviceTokenPath;

    let response: Record<string, unknown>;
    try {
      response = await this.http.post(targetPath, {
        body,
        headers,
        withAuth: !hasExplicitAuth && hasAuth,
      });
    } catch (err) {
      if (err instanceof HostedayException && err.statusCode === 404) {
        const alternative =
          targetPath === "/api/device-tokens"
            ? "/api/notifications/devices/register"
            : "/api/device-tokens";
        response = await this.http.post(alternative, {
          body,
          headers,
          withAuth: !hasExplicitAuth && hasAuth,
        });
      } else {
        throw err;
      }
    }

    this.currentDeviceId = options.deviceId ?? null;
    this.currentDeviceType = options.deviceType ?? null;
    this.currentDeviceName = options.deviceName ?? null;
    this._tokenState.emit(cleanToken);
    return response;
  }

  async unregisterDeviceToken(
    options: UnregisterDeviceTokenOptions,
  ): Promise<Record<string, unknown>> {
    this.ensureNotDisposed();
    const cleanToken = options.token.trim();
    if (!cleanToken) {
      return {};
    }

    const cleanAccess = (options.accessToken ?? "").trim();
    const hasExplicitAuth = Boolean(cleanAccess);
    const hasAuth = hasExplicitAuth || (await this.hasAuthenticatedUser());

    const body: Record<string, unknown> = {
      device_token: cleanToken,
      token: cleanToken,
    };
    if (options.deviceId) {
      body["device_id"] = options.deviceId;
    }
    const action = options.action !== undefined ? options.action : "unlink";
    if (action) {
      body["action"] = action;
    }
    if (options.logoutOnly !== undefined) {
      body["logout_only"] = options.logoutOnly;
    }

    const headers = hasExplicitAuth ? { Authorization: `Bearer ${cleanAccess}` } : null;
    const targetPath = options.endpoint || this.config.unregisterDeviceTokenPath;

    let response: Record<string, unknown>;
    try {
      response = await this.http.post(targetPath, {
        body,
        headers,
        withAuth: !hasExplicitAuth && hasAuth,
      });
    } catch (err) {
      if (err instanceof HostedayException && err.statusCode === 404) {
        const alternative =
          targetPath === "/api/device-tokens"
            ? "/api/notifications/devices/unregister"
            : "/api/device-tokens";
        response = await this.http.post(alternative, {
          body,
          headers,
          withAuth: !hasExplicitAuth && hasAuth,
        });
      } else {
        throw err;
      }
    }

    if (this._tokenState.value === cleanToken) {
      this._tokenState.emit(null);
    }
    return response;
  }

  async getRegisteredDevices(): Promise<Record<string, unknown>[]> {
    this.ensureNotDisposed();
    const hasAuth = await this.hasAuthenticatedUser();
    const response = await this.http.get(this.config.registeredDevicesPath, {
      withAuth: hasAuth,
    });

    let rawList: unknown = null;
    for (const key of ["data", "devices", "records", "items"] as const) {
      if (response[key] !== undefined && response[key] !== null) {
        rawList = response[key];
        break;
      }
    }

    if (Array.isArray(rawList)) {
      return rawList
        .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item))
        .map((item) => ({ ...item }));
    }
    return [];
  }

  async sendNotification(
    options: SendNotificationOptions,
  ): Promise<HostedayNotificationResponse> {
    this.ensureNotDisposed();
    const cleanTitle = options.title.trim();
    const cleanBody = options.body.trim();
    if (!cleanTitle) {
      throw new HostedayException("A notification title is required.");
    }
    if (!cleanBody) {
      throw new HostedayException("A notification body is required.");
    }

    const targetTopic = options.topic || this.config.defaultNotificationTopic;
    const hasAuth = await this.hasAuthenticatedUser();

    const payload: Record<string, unknown> = {
      title: cleanTitle,
      body: cleanBody,
    };
    if (options.recipientUserId) {
      payload["recipient_user_id"] = options.recipientUserId;
    }
    if (options.recipientToken) {
      payload["recipient_token"] = options.recipientToken;
    }
    if (targetTopic) {
      payload["topic"] = targetTopic;
    }
    if (options.data) {
      payload["data"] = { ...options.data };
    }
    if (options.provider) {
      payload["provider"] = options.provider;
    }

    const response = await this.http.post(this.config.sendNotificationPath, {
      body: payload,
      withAuth: hasAuth,
    });
    return HostedayNotificationResponse.fromJSON(response);
  }

  async subscribeToTopic(topic: string): Promise<void> {
    this.ensureNotDisposed();
    const cleaned = topic.trim();
    if (cleaned) {
      this._subscribedTopics.add(cleaned);
    }
  }

  async unsubscribeFromTopic(topic: string): Promise<void> {
    this.ensureNotDisposed();
    const cleaned = topic.trim();
    this._subscribedTopics.delete(cleaned);
  }

  async dispose(): Promise<void> {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    this._tokenState.close();
  }

  private async hasAuthenticatedUser(): Promise<boolean> {
    if (!this.tokenProvider) {
      return false;
    }
    const token = await this.tokenProvider.getToken();
    return Boolean(token && token.trim());
  }

  private ensureNotDisposed(): void {
    if (this._disposed) {
      throw new HostedayException("Notification client has been disposed.");
    }
  }
}
