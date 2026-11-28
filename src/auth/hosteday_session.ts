/**
 * Represents an authenticated HosteDay user session and parses Laravel auth responses.
 */

import { HostedayUser } from "./hosteday_user.js";

export interface HostedaySessionInit {
  user: HostedayUser;
  accessToken: string;
  refreshToken?: string | null;
  tokenType?: string;
  expiresAt?: Date | null;
}

export class HostedaySession {
  public readonly user: HostedayUser;
  public readonly accessToken: string;
  public readonly refreshToken: string | null;
  public readonly tokenType: string;
  public readonly expiresAt: Date | null;

  constructor(init: HostedaySessionInit) {
    this.user = init.user;
    this.accessToken = init.accessToken;
    this.refreshToken = init.refreshToken ?? null;
    this.tokenType = init.tokenType ?? "Bearer";
    this.expiresAt = init.expiresAt ?? null;
    Object.freeze(this);
  }

  get isExpired(): boolean {
    if (this.expiresAt === null) {
      return false;
    }
    return this.expiresAt.getTime() < Date.now();
  }

  static fromJSON(payload: Record<string, unknown>): HostedaySession {
    const userData = asRecord(payload["user"]);
    if (!userData) {
      throw new Error("Stored Hosteday session does not include user data.");
    }

    const accessToken = firstText([payload], ["access_token", "accessToken", "token"]);
    if (!accessToken) {
      throw new Error("Stored Hosteday session does not include an access token.");
    }

    return new HostedaySession({
      user: HostedayUser.fromJSON(userData),
      accessToken,
      refreshToken: firstText([payload], ["refresh_token", "refreshToken"]),
      tokenType: firstText([payload], ["token_type", "tokenType"]) ?? "Bearer",
      expiresAt: parseDate(payload["expires_at"] ?? payload["expiresAt"]),
    });
  }

  static fromAuthResponse(response: Record<string, unknown>): HostedaySession {
    const root = { ...response };
    const data = asRecord(root["data"]);
    const sources: Record<string, unknown>[] = data ? [data, root] : [root];

    const userData =
      (data ? asRecord(data["user"]) : null) ??
      asRecord(root["user"]) ??
      (looksLikeUser(data) ? data : null) ??
      (looksLikeUser(root) ? root : null);

    if (!userData) {
      throw new Error("Authentication response does not include user data.");
    }

    const accessToken = firstText(sources, ["access_token", "accessToken", "token"]);
    if (!accessToken) {
      throw new Error("Authentication response does not include an access token.");
    }

    const expiresAt =
      parseDate(firstValue(sources, ["expires_at", "expiresAt"])) ??
      expiresAtFromSeconds(firstValue(sources, ["expires_in", "expiresIn"]));

    return new HostedaySession({
      user: HostedayUser.fromJSON(userData),
      accessToken,
      refreshToken: firstText(sources, ["refresh_token", "refreshToken"]),
      tokenType: firstText(sources, ["token_type", "tokenType"]) ?? "Bearer",
      expiresAt,
    });
  }

  toJSON(): Record<string, unknown> {
    return {
      user: this.user.toJSON(),
      access_token: this.accessToken,
      refresh_token: this.refreshToken,
      token_type: this.tokenType,
      expires_at: this.expiresAt ? this.expiresAt.toISOString() : null,
    };
  }

  copyWith(overrides: Partial<HostedaySessionInit>): HostedaySession {
    return new HostedaySession({
      user: overrides.user !== undefined ? overrides.user : this.user,
      accessToken: overrides.accessToken !== undefined ? overrides.accessToken : this.accessToken,
      refreshToken:
        overrides.refreshToken !== undefined ? overrides.refreshToken : this.refreshToken,
      tokenType: overrides.tokenType !== undefined ? overrides.tokenType : this.tokenType,
      expiresAt: overrides.expiresAt !== undefined ? overrides.expiresAt : this.expiresAt,
    });
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return null;
}

function looksLikeUser(value: Record<string, unknown> | null): boolean {
  if (!value) {
    return false;
  }
  return "id" in value || "user_id" in value || "uuid" in value;
}

function firstValue(sources: Record<string, unknown>[], keys: readonly string[]): unknown {
  for (const source of sources) {
    for (const key of keys) {
      const val = source[key];
      if (val !== null && val !== undefined) {
        return val;
      }
    }
  }
  return null;
}

function firstText(sources: Record<string, unknown>[], keys: readonly string[]): string | null {
  const val = firstValue(sources, keys);
  if (val === null || val === undefined) {
    return null;
  }
  const text = String(val).trim();
  return text ? text : null;
}

function parseDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const text = String(value).trim();
  if (!text) {
    return null;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function expiresAtFromSeconds(value: unknown): Date | null {
  if (value === null || value === undefined || typeof value === "boolean") {
    return null;
  }
  const seconds = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  return new Date(Date.now() + seconds * 1000);
}
