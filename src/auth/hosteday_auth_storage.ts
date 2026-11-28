/**
 * Pluggable authentication storage backends:
 * - `MemoryHostedayAuthStorage` (universal / tests / ephemeral serverless)
 * - `LocalStorageHostedayAuthStorage` (browsers / SPA)
 * - `JsonFileHostedayAuthStorage` (Node.js / Bun / Deno CLI & desktop apps, mode 0600)
 */

export const HostedayAuthStorageKeys = Object.freeze({
  SESSION: "hosteday_auth_session",
  ACCESS_TOKEN: "hosteday_auth_access_token",
} as const);

export interface HostedayAuthStorage {
  read(key: string): Promise<string | null> | string | null;
  write(key: string, value: string): Promise<void> | void;
  delete(key: string): Promise<void> | void;
}

export class MemoryHostedayAuthStorage implements HostedayAuthStorage {
  private readonly _store = new Map<string, string>();

  async read(key: string): Promise<string | null> {
    return this._store.get(key) ?? null;
  }

  async write(key: string, value: string): Promise<void> {
    this._store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this._store.delete(key);
  }

  clear(): void {
    this._store.clear();
  }
}

export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class LocalStorageHostedayAuthStorage implements HostedayAuthStorage {
  private readonly _storage: WebStorageLike;
  private readonly _prefix: string;

  constructor(options: { storage?: WebStorageLike; prefix?: string } = {}) {
    const resolved =
      options.storage ??
      (typeof globalThis !== "undefined" && "localStorage" in globalThis
        ? (globalThis.localStorage as WebStorageLike)
        : null);
    if (!resolved) {
      throw new Error(
        "localStorage is not available in this environment. Pass a custom Storage or use MemoryHostedayAuthStorage / JsonFileHostedayAuthStorage.",
      );
    }
    this._storage = resolved;
    this._prefix = options.prefix ?? "";
  }

  async read(key: string): Promise<string | null> {
    return this._storage.getItem(`${this._prefix}${key}`);
  }

  async write(key: string, value: string): Promise<void> {
    this._storage.setItem(`${this._prefix}${key}`, value);
  }

  async delete(key: string): Promise<void> {
    this._storage.removeItem(`${this._prefix}${key}`);
  }
}

export class JsonFileHostedayAuthStorage implements HostedayAuthStorage {
  private readonly _filePath: string;

  constructor(filePath = ".hosteday_session.json") {
    this._filePath = filePath;
  }

  async read(key: string): Promise<string | null> {
    const data = await this.loadAll();
    const val = data[key];
    return typeof val === "string" ? val : null;
  }

  async write(key: string, value: string): Promise<void> {
    const data = await this.loadAll();
    data[key] = value;
    await this.saveAll(data);
  }

  async delete(key: string): Promise<void> {
    const data = await this.loadAll();
    if (key in data) {
      delete data[key];
      await this.saveAll(data);
    }
  }

  private async loadAll(): Promise<Record<string, string>> {
    const fs = await import("node:fs/promises");
    try {
      const raw = await fs.readFile(this._filePath, "utf-8");
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const result: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === "string") {
            result[k] = v;
          }
        }
        return result;
      }
      return {};
    } catch {
      return {};
    }
  }

  private async saveAll(data: Record<string, string>): Promise<void> {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    await fs.mkdir(path.dirname(path.resolve(this._filePath)), { recursive: true });
    await fs.writeFile(this._filePath, `${JSON.stringify(data, null, 2)}\n`, {
      encoding: "utf-8",
      mode: 0o600,
    });
    try {
      await fs.chmod(this._filePath, 0o600);
    } catch {
      // Ignore chmod errors on platforms without POSIX permissions.
    }
  }
}
