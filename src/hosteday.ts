/**
 * Static Facade and singleton lifecycle manager for the HosteDay JavaScript / TypeScript SDK.
 *
 * Implements:
 * - Initialization lock with in-flight deduplication (concurrent callers await the same Promise)
 * - Atomic rollback on startup failure (disposes partial client and clears singleton state)
 */

import type { HostedayAuth } from "./auth/hosteday_auth.js";
import type { HostedayAuthStorage } from "./auth/hosteday_auth_storage.js";
import type { HostedayTokenProvider } from "./auth/hosteday_token_provider.js";
import { HostedayConfig } from "./config/hosteday_config.js";
import type { HostedayConnectivity } from "./connectivity/hosteday_connectivity.js";
import type { HostedayFeatures } from "./features/hosteday_features.js";
import { HostedayClient } from "./hosteday_client.js";
import type { FetchLike, HostedayHttpClient } from "./http/hosteday_http_client.js";
import type { HostedayJobsClient } from "./jobs/hosteday_jobs_client.js";
import type { HostedayNotificationClient } from "./notifications/hosteday_notification_client.js";
import type { EncryptedPayloadDecryptor } from "./realtime/hosteday_channel.js";
import type {
  HostedayRealtimeClient,
  WebSocketFactory,
} from "./realtime/hosteday_realtime_client.js";

export interface HostedayInitializeOptions {
  config?: HostedayConfig;
  options?: Record<string, unknown>;
  configPath?: string;
  firebaseConfigPath?: string;
  useEnv?: boolean;
  envPrefix?: string;
  env?: Record<string, string | undefined>;
  tokenProvider?: HostedayTokenProvider | null;
  authStorage?: HostedayAuthStorage | null;
  connectRealtime?: boolean;
  fetch?: FetchLike;
  connectivity?: HostedayConnectivity | null;
  enableActiveProbe?: boolean;
  webSocketFactory?: WebSocketFactory;
  decryptPayload?: EncryptedPayloadDecryptor;
  timeoutMs?: number;
}

export class Hosteday {
  public static readonly CONFIG_FILE_PATH = "hosteday_config.json";

  private static _client: HostedayClient | null = null;
  private static _config: HostedayConfig | null = null;
  private static _initializing: Promise<HostedayClient> | null = null;

  private constructor() {
    throw new TypeError("Hosteday is a static facade and cannot be instantiated directly.");
  }

  static get isInitialized(): boolean {
    return Hosteday._client !== null;
  }

  static get isInitializing(): boolean {
    return Hosteday._initializing !== null;
  }

  static get instance(): HostedayClient {
    if (Hosteday._client === null) {
      throw new Error(
        "Hosteday has not been initialized. Call Hosteday.initializeApp() first.",
      );
    }
    return Hosteday._client;
  }

  static get client(): HostedayClient {
    return Hosteday.instance;
  }

  static get config(): HostedayConfig {
    if (Hosteday._config === null) {
      throw new Error(
        "Hosteday has not been initialized. Call Hosteday.initializeApp() first.",
      );
    }
    return Hosteday._config;
  }

  static get auth(): HostedayAuth {
    return Hosteday.client.auth;
  }

  static get http(): HostedayHttpClient {
    return Hosteday.client.http;
  }

  static get realtime(): HostedayRealtimeClient {
    return Hosteday.client.realtime;
  }

  static get notifications(): HostedayNotificationClient {
    return Hosteday.client.notifications;
  }

  static get jobs(): HostedayJobsClient {
    return Hosteday.client.jobs;
  }

  static get features(): HostedayFeatures {
    return Hosteday.client.features;
  }

  static get connectivity(): HostedayConnectivity {
    return Hosteday.client.connectivity;
  }

  static get isOnline(): boolean {
    return Hosteday.client.connectivity.isConnected;
  }

  /**
   * Initializes the global HosteDay singleton with in-flight deduplication and atomic rollback.
   */
  static async initializeApp(
    initOptions: HostedayInitializeOptions = {},
  ): Promise<HostedayClient> {
    if (Hosteday._client !== null) {
      throw new Error(
        "Hosteday is already initialized. Use Hosteday.client or call Hosteday.dispose() first.",
      );
    }

    if (Hosteday._initializing !== null) {
      return Hosteday._initializing;
    }

    const initPromise = Hosteday.runInitialize(initOptions);
    Hosteday._initializing = initPromise;

    try {
      return await initPromise;
    } finally {
      if (Hosteday._initializing === initPromise) {
        Hosteday._initializing = null;
      }
    }
  }

  private static async runInitialize(
    initOptions: HostedayInitializeOptions,
  ): Promise<HostedayClient> {
    let appClient: HostedayClient | null = null;
    try {
      const appConfig = await Hosteday.resolveConfig(initOptions);
      appClient = new HostedayClient({
        config: appConfig,
        tokenProvider: initOptions.tokenProvider,
        fetch: initOptions.fetch,
        authStorage: initOptions.authStorage,
        connectivity: initOptions.connectivity,
        enableActiveProbe: initOptions.enableActiveProbe ?? true,
        webSocketFactory: initOptions.webSocketFactory,
        decryptPayload: initOptions.decryptPayload,
        timeoutMs: initOptions.timeoutMs,
      });

      await appClient.initialize();

      const connectRealtime = initOptions.connectRealtime ?? true;
      if (
        connectRealtime &&
        appConfig.hasRealtime &&
        appConfig.features.isRealtimeEnabled
      ) {
        try {
          await appClient.realtime.connect();
        } catch {
          // Realtime errors are surfaced via Hosteday.realtime.onError
          // without blocking application startup.
        }
      }

      Hosteday._config = appConfig;
      Hosteday._client = appClient;
      return appClient;
    } catch (err) {
      if (appClient !== null) {
        try {
          await appClient.dispose();
        } catch {
          // Ignore secondary errors during atomic rollback.
        }
      }
      Hosteday._client = null;
      Hosteday._config = null;
      throw err;
    }
  }

  private static async resolveConfig(
    initOptions: HostedayInitializeOptions,
  ): Promise<HostedayConfig> {
    if (initOptions.config) {
      return initOptions.config;
    }
    if (initOptions.options) {
      return HostedayConfig.fromOptions(initOptions.options);
    }
    if (initOptions.useEnv || initOptions.env) {
      return HostedayConfig.fromEnv({
        prefix: initOptions.envPrefix,
        env: initOptions.env,
      });
    }
    const targetPath = initOptions.configPath ?? Hosteday.CONFIG_FILE_PATH;
    return HostedayConfig.fromFile(targetPath, {
      firebaseConfigPath: initOptions.firebaseConfigPath,
    });
  }

  static async connectRealtime(): Promise<void> {
    await Hosteday.realtime.connect();
  }

  static async disconnectRealtime(): Promise<void> {
    await Hosteday.realtime.disconnect();
  }

  /** Releases all SDK resources and resets the singleton so `initializeApp` may be called again. */
  static async dispose(): Promise<void> {
    const currentClient = Hosteday._client;
    Hosteday._client = null;
    Hosteday._config = null;
    Hosteday._initializing = null;
    if (currentClient !== null) {
      await currentClient.dispose();
    }
  }
}
