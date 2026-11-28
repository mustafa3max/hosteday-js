/**
 * Hybrid connectivity monitor combining periodic active probes (every 4s, 3s timeout)
 * and passive HTTP hooks.
 */

import type { HostedayConfig } from "../config/hosteday_config.js";
import type { FetchLike } from "../http/hosteday_http_client.js";
import { ObservableState, type StateListener } from "./observable_state.js";

export interface HostedayConnectivityOptions {
  config: HostedayConfig;
  fetch?: FetchLike;
  checkIntervalMs?: number;
  probeTimeoutMs?: number;
  initialConnected?: boolean;
  enableActiveProbe?: boolean;
}

export class HostedayConnectivity {
  public static readonly DEFAULT_CHECK_INTERVAL_MS = 4_000;
  public static readonly DEFAULT_PROBE_TIMEOUT_MS = 3_000;
  public static readonly FALLBACK_PROBE_URL = "https://hosteday.com";

  public readonly config: HostedayConfig;
  private readonly _checkIntervalMs: number;
  private readonly _probeTimeoutMs: number;
  private readonly _enableActiveProbe: boolean;
  private readonly _fetch: FetchLike | null;
  private readonly _status: ObservableState<boolean>;
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _disposed = false;

  constructor(options: HostedayConnectivityOptions) {
    this.config = options.config;
    this._checkIntervalMs =
      options.checkIntervalMs ?? HostedayConnectivity.DEFAULT_CHECK_INTERVAL_MS;
    this._probeTimeoutMs =
      options.probeTimeoutMs ?? HostedayConnectivity.DEFAULT_PROBE_TIMEOUT_MS;
    this._enableActiveProbe = options.enableActiveProbe ?? true;
    this._fetch = options.fetch ?? globalThis.fetch?.bind(globalThis) ?? null;
    this._status = new ObservableState<boolean>(options.initialConnected ?? true, {
      distinctUntilChanged: true,
    });
  }

  get isConnected(): boolean {
    return this._status.value;
  }

  onStatusChange(): AsyncIterableIterator<boolean> {
    return this._status.stream({ replayCurrent: true });
  }

  subscribe(listener: StateListener<boolean>): () => void {
    return this._status.subscribe(listener, { replayCurrent: true });
  }

  start(): void {
    if (this._disposed || !this._enableActiveProbe || this._timer !== null) {
      return;
    }
    this._timer = setInterval(() => {
      void this.checkNow();
    }, this._checkIntervalMs);
    if (typeof this._timer === "object" && this._timer !== null && "unref" in this._timer) {
      (this._timer as { unref(): void }).unref();
    }
  }

  reportSuccess(): void {
    if (!this._disposed) {
      this._status.emit(true);
    }
  }

  reportFailure(_error?: unknown): void {
    if (!this._disposed) {
      this._status.emit(false);
    }
  }

  updateStatus(isOnline: boolean): void {
    if (!this._disposed) {
      this._status.emit(isOnline);
    }
  }

  async checkNow(): Promise<boolean> {
    if (this._disposed) {
      return this.isConnected;
    }

    const primaryUrl = this.config.baseUrl.trim() || HostedayConnectivity.FALLBACK_PROBE_URL;
    let reachable = await this.probeSingleUrl(primaryUrl);

    const isLocal =
      primaryUrl.includes("localhost") ||
      primaryUrl.includes("127.0.0.1") ||
      primaryUrl.includes("10.0.2.2");

    if (!reachable && primaryUrl !== HostedayConnectivity.FALLBACK_PROBE_URL && !isLocal) {
      reachable = await this.probeSingleUrl(HostedayConnectivity.FALLBACK_PROBE_URL);
    }

    this.updateStatus(reachable);
    return reachable;
  }

  private async probeSingleUrl(url: string): Promise<boolean> {
    if (!this._fetch) {
      return false;
    }
    const headers = this.config.defaultHeaders;

    if (await this.tryMethod(url, "HEAD", headers)) {
      return true;
    }
    return this.tryMethod(url, "GET", headers);
  }

  private async tryMethod(
    url: string,
    method: "HEAD" | "GET",
    headers: Record<string, string>,
  ): Promise<boolean> {
    if (!this._fetch) {
      return false;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this._probeTimeoutMs);
    try {
      const resp = await this._fetch(url, {
        method,
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      return resp.status > 0;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async dispose(): Promise<void> {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    if (this._timer !== null) {
      clearInterval(this._timer);
      this._timer = null;
    }
    this._status.close();
  }
}
