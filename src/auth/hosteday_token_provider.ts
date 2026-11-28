/**
 * Token provider abstractions for injecting user Bearer tokens into HTTP and Realtime requests.
 */

import { type HostedayAuthStorage, HostedayAuthStorageKeys } from "./hosteday_auth_storage.js";

export interface HostedayTokenProvider {
  getToken(): Promise<string | null> | string | null;
}

export class StaticHostedayTokenProvider implements HostedayTokenProvider {
  private readonly _token: string | null;

  constructor(token: string | null) {
    this._token = token;
  }

  async getToken(): Promise<string | null> {
    return this._token;
  }
}

export class HostedayAuthTokenProvider implements HostedayTokenProvider {
  private readonly _storage: HostedayAuthStorage;

  constructor(storage: HostedayAuthStorage) {
    this._storage = storage;
  }

  async getToken(): Promise<string | null> {
    return this._storage.read(HostedayAuthStorageKeys.ACCESS_TOKEN);
  }
}

export class HostedayCombinedTokenProvider implements HostedayTokenProvider {
  private readonly _primary: HostedayTokenProvider;
  private readonly _fallback: HostedayTokenProvider | null;

  constructor(options: {
    primary: HostedayTokenProvider;
    fallback?: HostedayTokenProvider | null;
  }) {
    this._primary = options.primary;
    this._fallback = options.fallback ?? null;
  }

  async getToken(): Promise<string | null> {
    const primaryToken = await this._primary.getToken();
    if (primaryToken && primaryToken.trim()) {
      return primaryToken;
    }
    if (this._fallback) {
      const fallbackToken = await this._fallback.getToken();
      if (fallbackToken && fallbackToken.trim()) {
        return fallbackToken;
      }
    }
    return null;
  }
}
