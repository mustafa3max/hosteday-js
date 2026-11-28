/**
 * Typed configuration, zero-config parsing, environment variable loading
 * (`HOSTEDAY_*`, `VITE_HOSTEDAY_*`, `NEXT_PUBLIC_HOSTEDAY_*`), and
 * platform-owned fixed routes for HosteDay.
 */

import { HostedayException } from "../exceptions/index.js";
import { HostedayFeatures } from "../features/hosteday_features.js";
import { HostedayUrlResolver } from "../urls/hosteday_url_resolver.js";
import { HostedayOptionKeys } from "./hosteday_option_keys.js";

// Platform-owned fixed routes (intentionally not overridable via config options)
const SIGN_IN_PATH = "/api/auth/login";
const SIGN_UP_PATH = "/api/auth/register";
const SEND_PASSWORD_RESET_EMAIL_PATH = "/api/auth/forgot-password";
const SEND_CURRENT_USER_PASSWORD_RESET_EMAIL_PATH = "/api/user/password-reset-email";
const CURRENT_USER_PATH = "/api/user";
const UPDATE_USER_PATH = "/api/user";
const UPDATE_USER_AVATAR_PATH = "/api/user/avatar";
const DELETE_USER_PATH = "/api/user";
const SIGN_OUT_PATH = "/api/logout";
const SEND_EMAIL_VERIFICATION_NOTIFICATION_PATH = "/api/email/verification-notification";

const PUBLIC_EVENTS_PATH = "/api/realtime/events/public";
const PRIVATE_EVENTS_PATH = "/api/realtime/events/private";
const PRESENCE_EVENTS_PATH = "/api/realtime/events/presence";
const BROADCASTING_AUTH_PATH = "/api/broadcasting/auth-manual";

const DEFAULT_REGISTER_DEVICE_TOKEN_PATH = "/api/notifications/devices/register";
const DEFAULT_UNREGISTER_DEVICE_TOKEN_PATH = "/api/notifications/devices/unregister";
const DEFAULT_SEND_NOTIFICATION_PATH = "/api/notifications/send";
const DEFAULT_REGISTERED_DEVICES_PATH = "/api/notifications/devices";

const FIREBASE_JSON_FIELD_MAP: Record<string, string> = {
  apiKey: HostedayOptionKeys.FIREBASE_API_KEY,
  appId: HostedayOptionKeys.FIREBASE_APP_ID,
  messagingSenderId: HostedayOptionKeys.FIREBASE_MESSAGING_SENDER_ID,
  projectId: HostedayOptionKeys.FIREBASE_PROJECT_ID,
  authDomain: HostedayOptionKeys.FIREBASE_AUTH_DOMAIN,
  storageBucket: HostedayOptionKeys.FIREBASE_STORAGE_BUCKET,
  measurementId: HostedayOptionKeys.FIREBASE_MEASUREMENT_ID,
  vapidKey: HostedayOptionKeys.FIREBASE_VAPID_KEY,
};

const ENV_KEY_NAMES = [
  HostedayOptionKeys.PROJECT_DOMAIN,
  HostedayOptionKeys.API_BASE_URL,
  HostedayOptionKeys.BASE_URL,
  HostedayOptionKeys.PROJECT_API_KEY,
  HostedayOptionKeys.API_TOKEN_HEADER,
  HostedayOptionKeys.REALTIME_APP_KEY,
  HostedayOptionKeys.REALTIME_HOST,
  HostedayOptionKeys.REALTIME_SCHEME,
  HostedayOptionKeys.REALTIME_PORT,
  HostedayOptionKeys.REALTIME_CHANNEL,
  HostedayOptionKeys.NOTIFICATIONS_ENABLED,
  HostedayOptionKeys.DEFAULT_NOTIFICATION_TOPIC,
  HostedayOptionKeys.REGISTER_DEVICE_TOKEN_PATH,
  HostedayOptionKeys.UNREGISTER_DEVICE_TOKEN_PATH,
  HostedayOptionKeys.SEND_NOTIFICATION_PATH,
  HostedayOptionKeys.REGISTERED_DEVICES_PATH,
  HostedayOptionKeys.JOBS_ENABLED,
  HostedayOptionKeys.JOBS_PATH,
  HostedayOptionKeys.FIREBASE_API_KEY,
  HostedayOptionKeys.FIREBASE_APP_ID,
  HostedayOptionKeys.FIREBASE_MESSAGING_SENDER_ID,
  HostedayOptionKeys.FIREBASE_PROJECT_ID,
  HostedayOptionKeys.FIREBASE_VAPID_KEY,
  HostedayOptionKeys.FIREBASE_AUTH_DOMAIN,
  HostedayOptionKeys.FIREBASE_STORAGE_BUCKET,
  HostedayOptionKeys.FIREBASE_MEASUREMENT_ID,
  "app_name",
  "slug",
  "environment_id",
] as const;

export interface HostedayConfigInit {
  baseUrl?: string;
  projectDomain?: string;
  appName?: string | null;
  slug?: string | null;
  environmentId?: string | null;
  realtimeChannel?: string | null;
  apiToken?: string | null;
  apiTokenHeader?: string;
  pusherKey?: string;
  realtimeHost?: string;
  realtimeScheme?: "ws" | "wss" | string;
  realtimePort?: number;
  notificationsEnabled?: boolean;
  defaultNotificationTopic?: string | null;
  firebaseApiKey?: string | null;
  firebaseAppId?: string | null;
  firebaseMessagingSenderId?: string | null;
  firebaseProjectId?: string | null;
  firebaseVapidKey?: string | null;
  firebaseAuthDomain?: string | null;
  firebaseStorageBucket?: string | null;
  firebaseMeasurementId?: string | null;
  jobsEnabled?: boolean;
  jobsPath?: string;
  registerDeviceTokenPath?: string;
  unregisterDeviceTokenPath?: string;
  sendNotificationPath?: string;
  registeredDevicesPath?: string;
  features?: HostedayFeatures;
}

export class HostedayConfig {
  public readonly baseUrl: string;
  public readonly projectDomain: string;
  public readonly appName: string | null;
  public readonly slug: string | null;
  public readonly environmentId: string | null;
  public readonly realtimeChannel: string | null;
  public readonly apiToken: string | null;
  public readonly apiTokenHeader: string;
  public readonly pusherKey: string;
  public readonly realtimeHost: string;
  public readonly realtimeScheme: "ws" | "wss";
  public readonly realtimePort: number;
  public readonly notificationsEnabled: boolean;
  public readonly defaultNotificationTopic: string | null;
  public readonly firebaseApiKey: string | null;
  public readonly firebaseAppId: string | null;
  public readonly firebaseMessagingSenderId: string | null;
  public readonly firebaseProjectId: string | null;
  public readonly firebaseVapidKey: string | null;
  public readonly firebaseAuthDomain: string | null;
  public readonly firebaseStorageBucket: string | null;
  public readonly firebaseMeasurementId: string | null;
  public readonly jobsEnabled: boolean;
  public readonly jobsPath: string;
  public readonly registerDeviceTokenPath: string;
  public readonly unregisterDeviceTokenPath: string;
  public readonly sendNotificationPath: string;
  public readonly registeredDevicesPath: string;
  public readonly features: HostedayFeatures;

  private readonly _urls: HostedayUrlResolver;

  constructor(init: HostedayConfigInit) {
    const rawDomain = (init.projectDomain ?? "").trim();
    const rawBase = (init.baseUrl ?? "").trim();

    if (!rawBase && !rawDomain) {
      throw new Error(
        `Either "${HostedayOptionKeys.PROJECT_DOMAIN}" or "${HostedayOptionKeys.BASE_URL}" is required.`,
      );
    }

    const effectiveBase = rawBase || HostedayUrlResolver.root(rawDomain);
    let parsedBase: URL;
    try {
      parsedBase = new URL(effectiveBase);
    } catch {
      throw new Error("A valid HTTP or HTTPS URL is required.");
    }

    const baseScheme = parsedBase.protocol.replace(/:$/, "").toLowerCase();
    if ((baseScheme !== "http" && baseScheme !== "https") || !parsedBase.hostname) {
      throw new Error("A valid HTTP or HTTPS URL is required.");
    }

    const effectiveDomain = rawDomain || parsedBase.hostname;

    const normalizedScheme = (init.realtimeScheme ?? "wss").trim().toLowerCase() || "wss";
    if (normalizedScheme !== "ws" && normalizedScheme !== "wss") {
      throw new Error("Only ws or wss are supported for realtime_scheme.");
    }

    const realtimePort = init.realtimePort ?? (normalizedScheme === "wss" ? 443 : 80);
    if (!Number.isInteger(realtimePort) || realtimePort <= 0 || realtimePort > 65535) {
      throw new Error("A valid TCP port between 1 and 65535 is required.");
    }

    // Validate URL policy eagerly
    this._urls = new HostedayUrlResolver({
      projectDomain: effectiveDomain,
      apiBaseUrl: effectiveBase,
    });

    this.baseUrl = effectiveBase;
    this.projectDomain = effectiveDomain;
    this.appName = init.appName ?? null;
    this.slug = init.slug ?? null;
    this.environmentId = init.environmentId ?? null;
    this.realtimeChannel = init.realtimeChannel ?? null;
    this.apiToken = init.apiToken ?? null;
    this.apiTokenHeader = init.apiTokenHeader || "X-Api-Token";
    this.pusherKey = init.pusherKey ?? "";
    this.realtimeHost = init.realtimeHost ?? "";
    this.realtimeScheme = normalizedScheme;
    this.realtimePort = realtimePort;
    this.notificationsEnabled = init.notificationsEnabled ?? true;
    this.defaultNotificationTopic = init.defaultNotificationTopic ?? null;
    this.firebaseApiKey = init.firebaseApiKey ?? null;
    this.firebaseAppId = init.firebaseAppId ?? null;
    this.firebaseMessagingSenderId = init.firebaseMessagingSenderId ?? null;
    this.firebaseProjectId = init.firebaseProjectId ?? null;
    this.firebaseVapidKey = init.firebaseVapidKey ?? null;
    this.firebaseAuthDomain = init.firebaseAuthDomain ?? null;
    this.firebaseStorageBucket = init.firebaseStorageBucket ?? null;
    this.firebaseMeasurementId = init.firebaseMeasurementId ?? null;
    this.jobsEnabled = init.jobsEnabled ?? true;
    this.jobsPath = init.jobsPath || "/api/jobs";
    this.registerDeviceTokenPath =
      init.registerDeviceTokenPath || DEFAULT_REGISTER_DEVICE_TOKEN_PATH;
    this.unregisterDeviceTokenPath =
      init.unregisterDeviceTokenPath || DEFAULT_UNREGISTER_DEVICE_TOKEN_PATH;
    this.sendNotificationPath = init.sendNotificationPath || DEFAULT_SEND_NOTIFICATION_PATH;
    this.registeredDevicesPath = init.registeredDevicesPath || DEFAULT_REGISTERED_DEVICES_PATH;
    this.features = init.features ?? new HostedayFeatures();

    Object.freeze(this);
  }

  static fromOptions(options: Record<string, unknown>): HostedayConfig {
    const rawDomain = stringOption(options, [HostedayOptionKeys.PROJECT_DOMAIN, "domain"]);
    const rawBase = stringOption(options, [
      HostedayOptionKeys.API_BASE_URL,
      HostedayOptionKeys.BASE_URL,
    ]);
    const baseUrl = rawBase ?? (rawDomain ? HostedayUrlResolver.root(rawDomain) : null);

    if (!baseUrl) {
      throw new Error(
        `Either "${HostedayOptionKeys.PROJECT_DOMAIN}" or "${HostedayOptionKeys.BASE_URL}" is required.`,
      );
    }

    let parsedBase: URL;
    try {
      parsedBase = new URL(baseUrl);
    } catch {
      throw new Error("A valid HTTP or HTTPS URL is required.");
    }

    const scheme = parsedBase.protocol.replace(/:$/, "").toLowerCase();
    if ((scheme !== "http" && scheme !== "https") || !parsedBase.hostname) {
      throw new Error("A valid HTTP or HTTPS URL is required.");
    }

    const projectDomain = rawDomain ?? parsedBase.hostname;

    const realtimeScheme = (
      stringOption(options, [HostedayOptionKeys.REALTIME_SCHEME]) ?? "wss"
    ).toLowerCase();
    if (realtimeScheme !== "ws" && realtimeScheme !== "wss") {
      throw new Error("Only ws or wss are supported for realtime_scheme.");
    }

    const parsedPort = intOption(options, [HostedayOptionKeys.REALTIME_PORT]);
    const realtimePort = parsedPort ?? (realtimeScheme === "wss" ? 443 : 80);
    if (realtimePort <= 0 || realtimePort > 65535) {
      throw new Error("A valid TCP port between 1 and 65535 is required.");
    }

    const rawFeatures = options["features"];
    let features: HostedayFeatures;
    if (rawFeatures instanceof HostedayFeatures) {
      features = rawFeatures;
    } else if (rawFeatures && typeof rawFeatures === "object" && !Array.isArray(rawFeatures)) {
      features = HostedayFeatures.fromRecord(rawFeatures as Record<string, unknown>);
    } else {
      features = new HostedayFeatures();
    }

    const notificationsEnabled = boolOption(options, [HostedayOptionKeys.NOTIFICATIONS_ENABLED]);
    const jobsEnabled = boolOption(options, [
      HostedayOptionKeys.JOBS_ENABLED,
      HostedayOptionKeys.BACKGROUND_JOBS_ENABLED,
    ]);

    return new HostedayConfig({
      projectDomain,
      baseUrl,
      appName: stringOption(options, ["app_name", "appName", "project_name"]),
      slug: stringOption(options, ["slug"]),
      environmentId: stringOption(options, ["environment_id", "environmentId"]),
      realtimeChannel: stringOption(options, [
        HostedayOptionKeys.REALTIME_CHANNEL,
        "ws_channel",
        "wsChannel",
      ]),
      apiToken: stringOption(options, [
        HostedayOptionKeys.PROJECT_API_KEY,
        HostedayOptionKeys.LEGACY_API_TOKEN,
      ]),
      apiTokenHeader: stringOption(options, [HostedayOptionKeys.API_TOKEN_HEADER]) ?? "X-Api-Token",
      pusherKey: stringOption(options, [HostedayOptionKeys.REALTIME_APP_KEY]) ?? "",
      realtimeHost: stringOption(options, [HostedayOptionKeys.REALTIME_HOST]) ?? "",
      realtimeScheme,
      realtimePort,
      notificationsEnabled: notificationsEnabled ?? true,
      defaultNotificationTopic: stringOption(options, [
        HostedayOptionKeys.DEFAULT_NOTIFICATION_TOPIC,
      ]),
      firebaseApiKey: stringOption(options, [
        HostedayOptionKeys.FIREBASE_API_KEY,
        HostedayOptionKeys.FCM_API_KEY,
      ]),
      firebaseAppId: stringOption(options, [
        HostedayOptionKeys.FIREBASE_APP_ID,
        HostedayOptionKeys.FCM_APP_ID,
      ]),
      firebaseMessagingSenderId: stringOption(options, [
        HostedayOptionKeys.FIREBASE_MESSAGING_SENDER_ID,
        HostedayOptionKeys.FCM_SENDER_ID,
      ]),
      firebaseProjectId: stringOption(options, [
        HostedayOptionKeys.FIREBASE_PROJECT_ID,
        HostedayOptionKeys.FCM_PROJECT_ID,
      ]),
      firebaseVapidKey: stringOption(options, [
        HostedayOptionKeys.FIREBASE_VAPID_KEY,
        HostedayOptionKeys.FCM_VAPID_KEY,
        HostedayOptionKeys.WEB_PUSH_VAPID_KEY,
      ]),
      firebaseAuthDomain: stringOption(options, [HostedayOptionKeys.FIREBASE_AUTH_DOMAIN]),
      firebaseStorageBucket: stringOption(options, [HostedayOptionKeys.FIREBASE_STORAGE_BUCKET]),
      firebaseMeasurementId: stringOption(options, [HostedayOptionKeys.FIREBASE_MEASUREMENT_ID]),
      jobsEnabled: jobsEnabled ?? true,
      jobsPath: stringOption(options, [HostedayOptionKeys.JOBS_PATH]) ?? "/api/jobs",
      registerDeviceTokenPath:
        stringOption(options, [HostedayOptionKeys.REGISTER_DEVICE_TOKEN_PATH]) ??
        DEFAULT_REGISTER_DEVICE_TOKEN_PATH,
      unregisterDeviceTokenPath:
        stringOption(options, [HostedayOptionKeys.UNREGISTER_DEVICE_TOKEN_PATH]) ??
        DEFAULT_UNREGISTER_DEVICE_TOKEN_PATH,
      sendNotificationPath:
        stringOption(options, [HostedayOptionKeys.SEND_NOTIFICATION_PATH]) ??
        DEFAULT_SEND_NOTIFICATION_PATH,
      registeredDevicesPath:
        stringOption(options, [HostedayOptionKeys.REGISTERED_DEVICES_PATH]) ??
        DEFAULT_REGISTERED_DEVICES_PATH,
      features,
    });
  }

  /**
   * Loads `HostedayConfig` from environment variables.
   * Supports `HOSTEDAY_*`, `VITE_HOSTEDAY_*`, and `NEXT_PUBLIC_HOSTEDAY_*` automatically
   * unless a specific `prefix` is passed.
   */
  static fromEnv(options: {
    prefix?: string;
    env?: Record<string, string | undefined>;
  } = {}): HostedayConfig {
    const sourceEnv: Record<string, string | undefined> =
      options.env ?? (typeof process !== "undefined" && process.env ? process.env : {});

    const prefixes = options.prefix
      ? [options.prefix]
      : ["HOSTEDAY_", "VITE_HOSTEDAY_", "NEXT_PUBLIC_HOSTEDAY_"];

    const parsedOptions: Record<string, unknown> = {};
    for (const key of ENV_KEY_NAMES) {
      const upperKey = key.toUpperCase();
      for (const prefix of prefixes) {
        const envKey = `${prefix}${upperKey}`;
        const val = sourceEnv[envKey];
        if (val !== undefined && val !== "") {
          parsedOptions[key] = val;
          break;
        }
      }
    }

    for (const prefix of prefixes) {
      const featuresRaw = sourceEnv[`${prefix}FEATURES`];
      if (featuresRaw) {
        try {
          const decoded = JSON.parse(featuresRaw);
          if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
            parsedOptions["features"] = decoded;
          }
        } catch (err) {
          throw new Error(`Invalid JSON in ${prefix}FEATURES.`, { cause: err });
        }
        break;
      }
    }

    return HostedayConfig.fromOptions(parsedOptions);
  }

  /**
   * Loads `HostedayConfig` from a JSON file on disk (Node.js / Bun / Deno).
   * Automatically discovers and merges a sibling `firebase-config.json` or `web/firebase-config.json`.
   */
  static async fromFile(
    filePath = "hosteday_config.json",
    options: {
      overrides?: Record<string, unknown>;
      firebaseConfigPath?: string;
    } = {},
  ): Promise<HostedayConfig> {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");

    let rawText: string;
    try {
      rawText = await fs.readFile(filePath, "utf-8");
    } catch (err) {
      throw new HostedayException(
        `Missing configuration file "${filePath}". Please download hosteday_config.json from your HosteDay dashboard or run \`npx hosteday-setup\`.`,
        { error: err },
      );
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(rawText);
    } catch (err) {
      throw new HostedayException(
        `Invalid JSON in "${filePath}". Please download a valid hosteday_config.json from your HosteDay dashboard.`,
        { error: err },
      );
    }

    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      throw new HostedayException(
        `Invalid configuration format in "${filePath}": expected a JSON object.`,
      );
    }

    const fbOptions = await loadFirebaseConfigFile({
      explicitPath: options.firebaseConfigPath,
      searchDir: path.dirname(path.resolve(filePath)),
    });

    const merged: Record<string, unknown> = {
      [HostedayOptionKeys.JOBS_PATH]: "/api/jobs",
      ...fbOptions,
      ...(decoded as Record<string, unknown>),
      ...(options.overrides ?? {}),
    };

    try {
      return HostedayConfig.fromOptions(merged);
    } catch (err) {
      throw new HostedayException(
        `Invalid or incomplete configuration in "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
        { error: err },
      );
    }
  }

  // ------------------------------------------------------------------
  // Platform-Owned Fixed Routes
  // ------------------------------------------------------------------

  get signInPath(): string {
    return SIGN_IN_PATH;
  }

  get signUpPath(): string {
    return SIGN_UP_PATH;
  }

  get sendPasswordResetEmailPath(): string {
    return SEND_PASSWORD_RESET_EMAIL_PATH;
  }

  get sendCurrentUserPasswordResetEmailPath(): string {
    return SEND_CURRENT_USER_PASSWORD_RESET_EMAIL_PATH;
  }

  get currentUserPath(): string {
    return CURRENT_USER_PATH;
  }

  get updateUserPath(): string {
    return UPDATE_USER_PATH;
  }

  get updateUserAvatarPath(): string {
    return UPDATE_USER_AVATAR_PATH;
  }

  get deleteUserPath(): string {
    return DELETE_USER_PATH;
  }

  get signOutPath(): string {
    return SIGN_OUT_PATH;
  }

  get sendEmailVerificationNotificationPath(): string {
    return SEND_EMAIL_VERIFICATION_NOTIFICATION_PATH;
  }

  get publicEventsPath(): string {
    return PUBLIC_EVENTS_PATH;
  }

  get privateEventsPath(): string {
    return PRIVATE_EVENTS_PATH;
  }

  get presenceEventsPath(): string {
    return PRESENCE_EVENTS_PATH;
  }

  get broadcastingAuthPath(): string {
    return BROADCASTING_AUTH_PATH;
  }

  // ------------------------------------------------------------------
  // Derived URL & Header Properties
  // ------------------------------------------------------------------

  get urls(): HostedayUrlResolver {
    return this._urls;
  }

  get host(): string {
    return this._urls.host;
  }

  get apiBaseUrl(): string {
    return this._urls.apiBaseUrl;
  }

  get defaultHeaders(): Record<string, string> {
    const token = (this.apiToken ?? "").trim();
    if (!token) {
      return {};
    }
    return { [this.apiTokenHeader]: token };
  }

  get hasRealtime(): boolean {
    return Boolean(this.pusherKey.trim() && this.realtimeHost.trim());
  }

  get hasFirebaseConfig(): boolean {
    return Boolean(
      (this.firebaseApiKey ?? "").trim() &&
        (this.firebaseAppId ?? "").trim() &&
        (this.firebaseProjectId ?? "").trim(),
    );
  }

  get realtimeUrl(): string {
    const resolvedHost = HostedayUrlResolver.normalizeRealtimeHost(this.realtimeHost);
    const resolvedPort = HostedayUrlResolver.resolveRealtimePort({
      scheme: this.realtimeScheme,
      host: resolvedHost,
      port: this.realtimePort,
    });
    return `${this.realtimeScheme}://${resolvedHost}:${resolvedPort}/app/${this.pusherKey.trim()}`;
  }

  uri(path: string): string {
    return this._urls.api(path);
  }
}

async function loadFirebaseConfigFile(options: {
  explicitPath?: string;
  searchDir?: string;
}): Promise<Record<string, string>> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  let target: string | null = null;
  if (options.explicitPath) {
    try {
      await fs.access(options.explicitPath);
      target = options.explicitPath;
    } catch {
      throw new HostedayException(
        `Missing Firebase configuration file "${options.explicitPath}".`,
      );
    }
  } else if (options.searchDir) {
    const candidates = [
      path.join(options.searchDir, "firebase-config.json"),
      path.join(options.searchDir, "web", "firebase-config.json"),
    ];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        target = candidate;
        break;
      } catch {
        // continue
      }
    }
  }

  if (!target) {
    return {};
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(await fs.readFile(target, "utf-8"));
  } catch (err) {
    if (options.explicitPath) {
      throw new HostedayException(
        `Invalid Firebase configuration file "${target}": ${err instanceof Error ? err.message : String(err)}`,
        { error: err },
      );
    }
    return {};
  }

  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
    if (options.explicitPath) {
      throw new HostedayException(
        `Invalid Firebase configuration format in "${target}": expected a JSON object.`,
      );
    }
    return {};
  }

  const mapped: Record<string, string> = {};
  const record = decoded as Record<string, unknown>;
  for (const [jsonKey, optionKey] of Object.entries(FIREBASE_JSON_FIELD_MAP)) {
    const value = record[jsonKey];
    if (value !== null && value !== undefined) {
      const text = String(value).trim();
      if (text) {
        mapped[optionKey] = text;
      }
    }
  }
  return mapped;
}

function stringOption(options: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = options[key];
    if (value === null || value === undefined) {
      continue;
    }
    const text = String(value).trim();
    if (text) {
      return text;
    }
  }
  return null;
}

function intOption(options: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = options[key];
    if (value === null || value === undefined || typeof value === "boolean") {
      continue;
    }
    if (typeof value === "number" && Number.isInteger(value)) {
      return value;
    }
    const parsed = Number.parseInt(String(value).trim(), 10);
    if (!Number.isNaN(parsed) && String(parsed) === String(value).trim()) {
      return parsed;
    }
  }
  return null;
}

function boolOption(options: Record<string, unknown>, keys: readonly string[]): boolean | null {
  for (const key of keys) {
    const value = options[key];
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value === "boolean") {
      return value;
    }
    const text = String(value).trim().toLowerCase();
    if (text === "true" || text === "1") {
      return true;
    }
    if (text === "false" || text === "0") {
      return false;
    }
  }
  return null;
}
