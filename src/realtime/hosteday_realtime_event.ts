/**
 * Normalized realtime event payload model.
 */

export interface HostedayRealtimeEventInit {
  name: string;
  channelName: string;
  payload: Record<string, unknown>;
  raw?: unknown;
}

export class HostedayRealtimeEvent {
  public readonly name: string;
  public readonly channelName: string;
  public readonly payload: Record<string, unknown>;
  public readonly raw: unknown;

  constructor(init: HostedayRealtimeEventInit) {
    this.name = init.name;
    this.channelName = init.channelName;
    this.payload = init.payload;
    this.raw = init.raw ?? null;
    Object.freeze(this);
  }

  static fromRaw(options: {
    name: string;
    channelName: string;
    data: unknown;
    raw?: unknown;
  }): HostedayRealtimeEvent {
    return new HostedayRealtimeEvent({
      name: options.name,
      channelName: options.channelName,
      payload: normalizePayload(options.data),
      raw: options.raw,
    });
  }

  get data(): Record<string, unknown> {
    return this.payload;
  }

  get message(): string | null {
    return this.stringValue("message");
  }

  get id(): string | null {
    return this.stringValue("id");
  }

  get title(): string | null {
    return this.stringValue("title");
  }

  get type(): string | null {
    return this.stringValue("type");
  }

  get user(): Record<string, unknown> | null {
    const val = this.payload["user"];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return { ...(val as Record<string, unknown>) };
    }
    return null;
  }

  get userId(): string | null {
    const u = this.user;
    return u && u["id"] !== undefined && u["id"] !== null ? String(u["id"]) : null;
  }

  get userName(): string | null {
    const u = this.user;
    return u && u["name"] !== undefined && u["name"] !== null ? String(u["name"]) : null;
  }

  get userEmail(): string | null {
    const u = this.user;
    return u && u["email"] !== undefined && u["email"] !== null ? String(u["email"]) : null;
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      channel: this.channelName,
      payload: this.payload,
    };
  }

  private stringValue(key: string): string | null {
    const value = this.payload[key];
    if (value === null || value === undefined) {
      return null;
    }
    const text = String(value).trim();
    return text ? text : null;
  }
}

function normalizePayload(data: unknown): Record<string, unknown> {
  if (data === null || data === undefined) {
    return {};
  }
  if (typeof data === "object" && !Array.isArray(data)) {
    return { ...(data as Record<string, unknown>) };
  }
  if (typeof data === "string") {
    return normalizeStringPayload(data, 0);
  }
  return { data };
}

function normalizeStringPayload(data: string, depth: number): Record<string, unknown> {
  const trimmed = data.trim();
  if (!trimmed) {
    return {};
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(trimmed);
  } catch {
    return { message: data };
  }
  if (decoded === null || decoded === undefined) {
    return {};
  }
  if (typeof decoded === "object" && !Array.isArray(decoded)) {
    return { ...(decoded as Record<string, unknown>) };
  }
  if (typeof decoded === "string" && depth < 2) {
    return normalizeStringPayload(decoded, depth + 1);
  }
  return { data: decoded };
}
