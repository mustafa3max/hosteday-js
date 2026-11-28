/**
 * Feature flags and plan entitlements for a HosteDay application.
 */

export class HostedayFeatures {
  public static readonly DEFAULT_FEATURES: Readonly<Record<string, boolean>> = Object.freeze({
    push_notifications: true,
    realtime_websockets: true,
    database_management: true,
  });

  private readonly _features: Readonly<Record<string, boolean>>;

  constructor(features?: Record<string, boolean> | null) {
    if (!features) {
      this._features = HostedayFeatures.DEFAULT_FEATURES;
    } else {
      this._features = Object.freeze({ ...features });
    }
  }

  static fromRecord(data: Record<string, unknown>): HostedayFeatures {
    const parsed: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "boolean") {
        parsed[key] = value;
      } else if (typeof value === "number") {
        parsed[key] = value !== 0;
      } else if (typeof value === "string") {
        const lower = value.trim().toLowerCase();
        parsed[key] = lower === "true" || lower === "1";
      }
    }
    return new HostedayFeatures(parsed);
  }

  isEnabled(key: string, defaultValue = true): boolean {
    return key in this._features ? (this._features[key] ?? defaultValue) : defaultValue;
  }

  get isNotificationsEnabled(): boolean {
    return this.isEnabled("push_notifications");
  }

  get isRealtimeEnabled(): boolean {
    return this.isEnabled("realtime_websockets");
  }

  get isDatabaseEnabled(): boolean {
    return this.isEnabled("database_management");
  }

  toJSON(): Record<string, boolean> {
    return { ...this._features };
  }
}
