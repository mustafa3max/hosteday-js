/**
 * Pusher v7 / Laravel Reverb universal WebSocket client with heartbeat,
 * exponential backoff auto-reconnect, auto-resubscribe, and dynamic channel auth.
 */

import { type HostedayAuthStorage, HostedayAuthStorageKeys } from "../auth/hosteday_auth_storage.js";
import type { HostedayTokenProvider } from "../auth/hosteday_token_provider.js";
import type { HostedayConfig } from "../config/hosteday_config.js";
import { ObservableState, type StateListener } from "../connectivity/observable_state.js";
import { HostedayException } from "../exceptions/index.js";
import type { FetchLike } from "../http/hosteday_http_client.js";
import { HostedayUrlResolver } from "../urls/hosteday_url_resolver.js";
import { SDK_VERSION } from "../version.js";
import { RealtimeConnectionState } from "./connection_state.js";
import {
  ChannelSubscription,
  type EncryptedPayloadDecryptor,
  HostedayChannel,
  PresenceChannel,
  type RealtimeEventHandler,
} from "./hosteday_channel.js";
import {
  type HeadersBuilder,
  HostedayChannelAuthorizationDelegate,
} from "./hosteday_channel_auth.js";
import {
  HostedayChannelType,
  inferChannelType,
  normalizeChannelName,
} from "./hosteday_channel_type.js";
import { HostedayRealtimeEvent } from "./hosteday_realtime_event.js";

export type HostedayRealtimeCallback = RealtimeEventHandler;

/**
 * Minimal WebSocket interface compatible with browser `WebSocket`, Node.js `WebSocket`,
 * `ws`, and deterministic unit-test doubles.
 */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
}

export type WebSocketFactory = (uri: string) => WebSocketLike | Promise<WebSocketLike>;

export interface HostedayRealtimeClientOptions {
  config: HostedayConfig;
  tokenProvider?: HostedayTokenProvider | null;
  authStorage?: HostedayAuthStorage | null;
  headersCallback?: HeadersBuilder;
  fetch?: FetchLike;
  webSocketFactory?: WebSocketFactory;
  decryptPayload?: EncryptedPayloadDecryptor;
  activityTimeoutMs?: number;
  pongTimeoutMs?: number;
  minReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
}

function defaultWebSocketFactory(uri: string): WebSocketLike {
  if (typeof globalThis.WebSocket !== "function") {
    throw new HostedayException(
      "No global WebSocket implementation found. Use a modern browser, Node.js 22+, or pass `webSocketFactory`.",
    );
  }
  return new globalThis.WebSocket(uri) as unknown as WebSocketLike;
}

export class HostedayRealtimeClient {
  public static readonly DEFAULT_ACTIVITY_MS = 120_000;
  public static readonly WAIT_FOR_PONG_MS = 30_000;
  public static readonly MIN_RECONNECT_DELAY_MS = 1_000;
  public static readonly MAX_RECONNECT_DELAY_MS = 30_000;

  public readonly config: HostedayConfig;
  public readonly tokenProvider: HostedayTokenProvider | null;
  public readonly authStorage: HostedayAuthStorage | null;
  public readonly headersCallback?: HeadersBuilder;
  public readonly decryptPayload?: EncryptedPayloadDecryptor;

  private readonly _wsFactory: WebSocketFactory;
  private readonly _authDelegate: HostedayChannelAuthorizationDelegate;

  private readonly _defaultActivityTimeoutMs: number;
  private _activityTimeoutMs: number;
  private readonly _pongTimeoutMs: number;
  private readonly _minReconnectDelayMs: number;
  private readonly _maxReconnectDelayMs: number;
  private _reconnectDelayMs: number;

  private readonly _channels = new Map<string, HostedayChannel>();
  private readonly _subscriptions = new Map<string, ChannelSubscription[]>();
  private readonly _subscribedOrPending = new Set<string>();

  private _ws: WebSocketLike | null = null;
  private _socketId: string | null = null;
  private _lastError: string | null = null;
  private _lastActivityMs: number = Date.now();
  private _manualDisconnect = false;

  private readonly _connectionState = new ObservableState<RealtimeConnectionState>(
    RealtimeConnectionState.DISCONNECTED,
    { distinctUntilChanged: true },
  );
  private readonly _isConnectedState = new ObservableState<boolean>(false, {
    distinctUntilChanged: true,
  });
  private readonly _errorState = new ObservableState<string | null>(null);

  private _heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private _pongTimer: ReturnType<typeof setTimeout> | null = null;
  private _reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: HostedayRealtimeClientOptions) {
    this.config = options.config;
    this.tokenProvider = options.tokenProvider ?? null;
    this.authStorage = options.authStorage ?? null;
    this.headersCallback = options.headersCallback;
    this.decryptPayload = options.decryptPayload;
    this._wsFactory = options.webSocketFactory ?? defaultWebSocketFactory;

    this._defaultActivityTimeoutMs =
      options.activityTimeoutMs ?? HostedayRealtimeClient.DEFAULT_ACTIVITY_MS;
    this._activityTimeoutMs = this._defaultActivityTimeoutMs;
    this._pongTimeoutMs = options.pongTimeoutMs ?? HostedayRealtimeClient.WAIT_FOR_PONG_MS;
    this._minReconnectDelayMs =
      options.minReconnectDelayMs ?? HostedayRealtimeClient.MIN_RECONNECT_DELAY_MS;
    this._maxReconnectDelayMs =
      options.maxReconnectDelayMs ?? HostedayRealtimeClient.MAX_RECONNECT_DELAY_MS;
    this._reconnectDelayMs = this._minReconnectDelayMs;

    this._authDelegate = new HostedayChannelAuthorizationDelegate({
      authorizationEndpoint: this.config.uri(this.config.broadcastingAuthPath),
      headersBuilder: () => this.buildAuthorizationHeaders(),
      fetch: options.fetch,
    });
  }

  get connectionState(): RealtimeConnectionState {
    return this._connectionState.value;
  }

  get isConnected(): boolean {
    return this._isConnectedState.value;
  }

  get socketId(): string | null {
    return this._socketId;
  }

  get lastError(): string | null {
    return this._lastError;
  }

  onConnectionStateChanged(): AsyncIterableIterator<boolean> {
    return this._isConnectedState.stream({ replayCurrent: true });
  }

  subscribeConnectionState(listener: StateListener<boolean>): () => void {
    return this._isConnectedState.subscribe(listener, { replayCurrent: true });
  }

  onError(): AsyncIterableIterator<string | null> {
    return this._errorState.stream({ replayCurrent: false });
  }

  subscribeError(listener: StateListener<string | null>): () => void {
    return this._errorState.subscribe(listener, { replayCurrent: false });
  }

  get resolvedHost(): string {
    return HostedayUrlResolver.normalizeRealtimeHost(this.config.realtimeHost);
  }

  get resolvedPort(): number {
    return HostedayUrlResolver.resolveRealtimePort({
      scheme: this.config.realtimeScheme,
      host: this.resolvedHost,
      port: this.config.realtimePort,
    });
  }

  get resolvedWebSocketUri(): string {
    const scheme = this.config.realtimeScheme.toLowerCase();
    const host = this.resolvedHost;
    const port = this.resolvedPort;
    const key = this.config.pusherKey.trim();
    const query = new URLSearchParams({
      protocol: "7",
      client: "hosteday-js",
      version: SDK_VERSION,
      flash: "false",
    }).toString();
    return `${scheme}://${host}:${port}/app/${key}?${query}`;
  }

  async connect(): Promise<void> {
    if (
      this._ws !== null &&
      (this.connectionState === RealtimeConnectionState.CONNECTED ||
        this.connectionState === RealtimeConnectionState.CONNECTING)
    ) {
      return;
    }

    if (!this.resolvedHost) {
      const msg = "Missing realtime host. Configure realtime_host before connecting realtime.";
      this.reportError(msg);
      throw new HostedayException(msg);
    }

    if (!this.config.pusherKey.trim()) {
      const msg = "Missing Pusher key. Configure realtime_app_key before connecting realtime.";
      this.reportError(msg);
      throw new HostedayException(msg);
    }

    this._manualDisconnect = false;
    this.clearReconnectTimer();
    this._connectionState.emit(RealtimeConnectionState.CONNECTING);

    let ws: WebSocketLike;
    try {
      ws = await this._wsFactory(this.resolvedWebSocketUri);
    } catch (err) {
      this.reportError(
        `WebSocket connection error (${this.resolvedHost}:${this.resolvedPort}): ${err instanceof Error ? err.message : String(err)}`,
      );
      this.scheduleReconnect();
      throw new HostedayException(
        `Failed to connect to Hosteday realtime: ${err instanceof Error ? err.message : String(err)}`,
        { error: err },
      );
    }

    this._ws = ws;
    this._lastActivityMs = Date.now();
    this._reconnectDelayMs = this._minReconnectDelayMs;

    ws.onmessage = (event) => {
      const text = typeof event.data === "string" ? event.data : String(event.data ?? "");
      void this.handleIncomingMessage(text);
    };

    ws.onerror = () => {
      if (!this._manualDisconnect) {
        this.reportError(
          `WebSocket transport error (${this.resolvedHost}:${this.resolvedPort}).`,
        );
      }
    };

    ws.onclose = (event) => {
      if (this._ws === ws && !this._manualDisconnect) {
        this.reportError(
          `WebSocket closed unexpectedly (code ${event?.code ?? "unknown"}).`,
        );
        this.handleUnexpectedDisconnect();
      }
    };

    this.startHeartbeat();
  }

  async disconnect(): Promise<void> {
    this._manualDisconnect = true;
    this.clearAllTimers();

    for (const subs of this._subscriptions.values()) {
      for (const sub of subs) {
        sub.cancel();
      }
    }
    this._subscriptions.clear();

    const ws = this._ws;
    this._ws = null;
    if (ws) {
      for (const chName of this._channels.keys()) {
        try {
          ws.send(JSON.stringify({ event: "pusher:unsubscribe", data: { channel: chName } }));
        } catch {
          // Ignore send errors while closing
        }
      }
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close(1000, "Client disconnect");
      } catch {
        // Ignore close errors
      }
    }

    for (const channel of this._channels.values()) {
      channel.clearListeners();
    }
    this._channels.clear();
    this._subscribedOrPending.clear();

    this._socketId = null;
    this._connectionState.emit(RealtimeConnectionState.DISCONNECTED);
    this._isConnectedState.emit(false);
  }

  // ------------------------------------------------------------------
  // Channel Accessors & Subscription APIs
  // ------------------------------------------------------------------

  publicChannel(channelName: string): HostedayChannel {
    const normalized = normalizeChannelName(channelName, HostedayChannelType.PUBLIC);
    return this.getOrCreateChannel(normalized, HostedayChannelType.PUBLIC);
  }

  privateChannel(channelName: string): HostedayChannel {
    const normalized = normalizeChannelName(channelName, HostedayChannelType.PRIVATE);
    return this.getOrCreateChannel(normalized, HostedayChannelType.PRIVATE);
  }

  presenceChannel(channelName: string): PresenceChannel {
    const normalized = normalizeChannelName(channelName, HostedayChannelType.PRESENCE);
    const channel = this.getOrCreateChannel(normalized, HostedayChannelType.PRESENCE);
    if (!(channel instanceof PresenceChannel)) {
      throw new HostedayException(
        `A different channel type is already registered for "${normalized}".`,
      );
    }
    return channel;
  }

  privateEncryptedChannel(channelName: string): HostedayChannel {
    const normalized = normalizeChannelName(channelName, HostedayChannelType.PRIVATE_ENCRYPTED);
    return this.getOrCreateChannel(normalized, HostedayChannelType.PRIVATE_ENCRYPTED);
  }

  channel(
    channelName: string,
    channelType: HostedayChannelType = HostedayChannelType.PUBLIC,
  ): HostedayChannel {
    switch (channelType) {
      case HostedayChannelType.PUBLIC:
        return this.publicChannel(channelName);
      case HostedayChannelType.PRIVATE:
        return this.privateChannel(channelName);
      case HostedayChannelType.PRESENCE:
        return this.presenceChannel(channelName);
      case HostedayChannelType.PRIVATE_ENCRYPTED:
        return this.privateEncryptedChannel(channelName);
    }
  }

  getChannel(
    channelName: string,
    channelType: HostedayChannelType = HostedayChannelType.PUBLIC,
  ): HostedayChannel | null {
    const normalized = normalizeChannelName(channelName, channelType);
    return this._channels.get(normalized) ?? null;
  }

  async subscribePublic(channelName: string): Promise<HostedayChannel> {
    const ch = this.publicChannel(channelName);
    await this.subscribeChannelIfConnected(ch);
    return ch;
  }

  async subscribePrivate(channelName: string): Promise<HostedayChannel> {
    if (!this.isConnected && this._ws === null) {
      await this.connect();
    }
    const ch = this.privateChannel(channelName);
    await this.subscribeChannelIfConnected(ch);
    return ch;
  }

  async subscribePresence(channelName: string): Promise<PresenceChannel> {
    if (!this.isConnected && this._ws === null) {
      await this.connect();
    }
    const ch = this.presenceChannel(channelName);
    await this.subscribeChannelIfConnected(ch);
    return ch;
  }

  async subscribePrivateEncrypted(channelName: string): Promise<HostedayChannel> {
    if (!this.isConnected && this._ws === null) {
      await this.connect();
    }
    const ch = this.privateEncryptedChannel(channelName);
    await this.subscribeChannelIfConnected(ch);
    return ch;
  }

  async listen(options: {
    channel: string;
    event: string;
    onEvent: HostedayRealtimeCallback;
    channelType?: HostedayChannelType;
  }): Promise<ChannelSubscription> {
    const ch = this.channel(options.channel, options.channelType ?? HostedayChannelType.PUBLIC);
    const sub = ch.bind(options.event, options.onEvent);
    this.trackSubscription(ch.name, sub);
    await this.subscribeChannelIfConnected(ch);
    return sub;
  }

  async listenPublic(options: {
    channel: string;
    event: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listen({ ...options, channelType: HostedayChannelType.PUBLIC });
  }

  async listenPrivate(options: {
    channel: string;
    event: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listen({ ...options, channelType: HostedayChannelType.PRIVATE });
  }

  async listenPresence(options: {
    channel: string;
    event: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listen({ ...options, channelType: HostedayChannelType.PRESENCE });
  }

  async listenPrivateEncrypted(options: {
    channel: string;
    event: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listen({ ...options, channelType: HostedayChannelType.PRIVATE_ENCRYPTED });
  }

  /**
   * Listens for initial presence members; immediately replays cached snapshot
   * if the channel is already subscribed.
   */
  async listenPresenceMembersList(options: {
    channel: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    const presence = this.presenceChannel(options.channel);
    const sub = presence.bind("pusher:subscription_succeeded", options.onEvent);
    this.trackSubscription(presence.name, sub);

    if (presence.isSubscribed) {
      const snapshot = presence.buildPresenceSnapshotPayload();
      const event = HostedayRealtimeEvent.fromRaw({
        name: "pusher:subscription_succeeded",
        channelName: presence.name,
        data: snapshot,
      });
      queueMicrotask(() => {
        try {
          options.onEvent(event);
        } catch {
          // Isolate callback error
        }
      });
    }

    await this.subscribeChannelIfConnected(presence);
    return sub;
  }

  async listenPresenceMemberAdded(options: {
    channel: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listenPresence({
      channel: options.channel,
      event: "pusher:member_added",
      onEvent: options.onEvent,
    });
  }

  async listenPresenceMemberRemoved(options: {
    channel: string;
    onEvent: HostedayRealtimeCallback;
  }): Promise<ChannelSubscription> {
    return this.listenPresence({
      channel: options.channel,
      event: "pusher:member_removed",
      onEvent: options.onEvent,
    });
  }

  async unsubscribe(
    channelName: string,
    channelType?: HostedayChannelType,
  ): Promise<void> {
    const trimmed = channelName.trim();
    if (!trimmed) {
      return;
    }

    const effectiveType = channelType ?? inferChannelType(trimmed);
    const primary = normalizeChannelName(trimmed, effectiveType);
    const candidates = [primary, trimmed];
    if (!trimmed.startsWith("presence-") && !trimmed.startsWith("private-")) {
      candidates.push(
        `presence-${trimmed}`,
        `private-${trimmed}`,
        `private-encrypted-${trimmed}`,
      );
    }

    let resolvedKey = primary;
    for (const candidate of candidates) {
      if (this._channels.has(candidate) || this._subscriptions.has(candidate)) {
        resolvedKey = candidate;
        break;
      }
    }

    const subs = this._subscriptions.get(resolvedKey) ?? [];
    this._subscriptions.delete(resolvedKey);
    for (const sub of subs) {
      sub.cancel();
    }

    const removed = this._channels.get(resolvedKey);
    this._channels.delete(resolvedKey);
    this._subscribedOrPending.delete(resolvedKey);

    if (removed) {
      removed.clearListeners();
      if (this.isConnected && this._ws) {
        this.sendRaw(
          JSON.stringify({ event: "pusher:unsubscribe", data: { channel: resolvedKey } }),
        );
      }
    }
  }

  async sendClientEvent(options: {
    channelName: string;
    eventName: string;
    data: Record<string, unknown>;
  }): Promise<void> {
    if (!this.isConnected || !this._ws) {
      throw new HostedayException("Realtime client is not connected. Call connect() first.");
    }
    this.sendRaw(
      JSON.stringify({
        event: options.eventName,
        channel: options.channelName,
        data: { ...options.data },
      }),
    );
  }

  async buildAuthorizationHeaders(): Promise<Record<string, string>> {
    if (this.headersCallback) {
      return { ...(await this.headersCallback()) };
    }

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

    let token: string | null = null;
    if (this.tokenProvider) {
      token = await this.tokenProvider.getToken();
    }
    if (!token && this.authStorage) {
      token = await this.authStorage.read(HostedayAuthStorageKeys.ACCESS_TOKEN);
    }
    if (token && token.trim()) {
      headers["Authorization"] = `Bearer ${token.trim()}`;
    }

    return headers;
  }

  // ------------------------------------------------------------------
  // Internal Pusher v7 Protocol Engine
  // ------------------------------------------------------------------

  /** Processes a single Pusher v7 JSON frame (public for deterministic unit testing). */
  async handleIncomingMessage(rawMessage: string): Promise<void> {
    this._lastActivityMs = Date.now();
    this.clearPongTimer();

    let frame: unknown;
    try {
      frame = JSON.parse(rawMessage);
    } catch {
      return;
    }

    if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
      return;
    }

    const record = frame as Record<string, unknown>;
    const rawEvent = record["event"];
    if (typeof rawEvent !== "string" || !rawEvent) {
      return;
    }

    const eventName = HostedayRealtimeClient.normalizeEventName(rawEvent);
    const channelName = record["channel"];
    const data = record["data"];

    if (eventName === "pusher:connection_established") {
      const parsed = HostedayRealtimeEvent.fromRaw({
        name: eventName,
        channelName: "",
        data,
      }).payload;

      const sid = parsed["socket_id"];
      if (sid !== null && sid !== undefined && String(sid).trim()) {
        this._socketId = String(sid).trim();
      }

      const serverTimeout = parsed["activity_timeout"];
      if (typeof serverTimeout === "number" && serverTimeout > 0) {
        this._activityTimeoutMs = Math.min(
          serverTimeout * 1000,
          this._defaultActivityTimeoutMs,
        );
      } else {
        this._activityTimeoutMs = this._defaultActivityTimeoutMs;
      }

      this._lastError = null;
      this._reconnectDelayMs = this._minReconnectDelayMs;
      this._connectionState.emit(RealtimeConnectionState.CONNECTED);
      this._isConnectedState.emit(true);
      await this.resubscribeAllChannels();
      return;
    }

    if (eventName === "pusher:pong") {
      return;
    }

    if (eventName === "pusher:error") {
      const errDetail = HostedayRealtimeEvent.fromRaw({
        name: eventName,
        channelName: String(channelName ?? ""),
        data,
      }).payload;
      const code = errDetail["code"];
      const msg = errDetail["message"] ?? data;
      const codePart = code !== undefined && code !== null ? ` (code ${code})` : "";
      const chPart = channelName ? ` on ${String(channelName)}` : "";
      this.reportError(`Pusher/Reverb server error${codePart}${chPart}: ${String(msg)}`);
      return;
    }

    if (typeof channelName === "string" && channelName.trim()) {
      const ch = this._channels.get(channelName.trim());
      if (ch) {
        ch.dispatchEvent(eventName, data, frame);
      }
    }
  }

  private static normalizeEventName(event: string): string {
    if (event.startsWith("pusher_internal:")) {
      return `pusher:${event.slice("pusher_internal:".length)}`;
    }
    return event;
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimer();
    const checkStepMs = Math.min(1_000, Math.max(50, Math.floor(this._activityTimeoutMs / 4)));
    this._heartbeatTimer = setInterval(() => {
      if (this._manualDisconnect || !this.isConnected || !this._ws) {
        return;
      }
      const idle = Date.now() - this._lastActivityMs;
      if (idle >= this._activityTimeoutMs && this._pongTimer === null) {
        this.sendPing();
      }
    }, checkStepMs);
    if (
      typeof this._heartbeatTimer === "object" &&
      this._heartbeatTimer !== null &&
      "unref" in this._heartbeatTimer
    ) {
      (this._heartbeatTimer as { unref(): void }).unref();
    }
  }

  private sendPing(): void {
    this.sendRaw(JSON.stringify({ event: "pusher:ping", data: {} }));
    this.clearPongTimer();
    this._pongTimer = setTimeout(() => {
      this._pongTimer = null;
      if (this._ws && !this._manualDisconnect) {
        this.reportError("WebSocket pong timeout; reconnecting.");
        try {
          this._ws.close(1001, "Pong timeout");
        } catch {
          // Ignore close error
        }
        this.handleUnexpectedDisconnect();
      }
    }, this._pongTimeoutMs);
    if (
      typeof this._pongTimer === "object" &&
      this._pongTimer !== null &&
      "unref" in this._pongTimer
    ) {
      (this._pongTimer as { unref(): void }).unref();
    }
  }

  private handleUnexpectedDisconnect(): void {
    this.clearHeartbeatTimer();
    this.clearPongTimer();
    this._ws = null;
    this._socketId = null;
    this._subscribedOrPending.clear();
    for (const ch of this._channels.values()) {
      ch.isSubscribed = false;
    }
    this._isConnectedState.emit(false);
    this._connectionState.emit(RealtimeConnectionState.RECONNECTING);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this._manualDisconnect || this._reconnectTimer !== null) {
      return;
    }
    const delay = this._reconnectDelayMs;
    this._reconnectDelayMs = Math.min(delay * 2, this._maxReconnectDelayMs);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (!this._manualDisconnect) {
        void this.connect().catch(() => {
          // Reconnect failure already scheduled next retry
        });
      }
    }, delay);
    if (
      typeof this._reconnectTimer === "object" &&
      this._reconnectTimer !== null &&
      "unref" in this._reconnectTimer
    ) {
      (this._reconnectTimer as { unref(): void }).unref();
    }
  }

  private async resubscribeAllChannels(): Promise<void> {
    this._subscribedOrPending.clear();
    for (const ch of [...this._channels.values()]) {
      try {
        await this.subscribeChannelOnSocket(ch);
      } catch (err) {
        this.reportError(
          `Channel subscribe failed for "${ch.name}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async subscribeChannelIfConnected(channel: HostedayChannel): Promise<void> {
    if (
      this.isConnected &&
      this._socketId &&
      this._ws &&
      !this._subscribedOrPending.has(channel.name)
    ) {
      await this.subscribeChannelOnSocket(channel);
    }
  }

  private async subscribeChannelOnSocket(channel: HostedayChannel): Promise<void> {
    this._subscribedOrPending.add(channel.name);
    const dataObj: Record<string, unknown> = { channel: channel.name };

    if (channel.channelType !== HostedayChannelType.PUBLIC) {
      if (!this._socketId) {
        this._subscribedOrPending.delete(channel.name);
        return;
      }
      try {
        const authData = await this._authDelegate.authorize({
          socketId: this._socketId,
          channelName: channel.name,
          channelType: channel.channelType,
        });
        dataObj["auth"] = authData.auth;
        if (authData.channelData !== null) {
          dataObj["channel_data"] = authData.channelData;
        }
        if (authData.sharedSecret !== null) {
          channel.sharedSecret = authData.sharedSecret;
        }
      } catch (err) {
        this._subscribedOrPending.delete(channel.name);
        this.reportError(
          `Channel authorization failed for "${channel.name}": ${err instanceof Error ? err.message : String(err)}`,
        );
        throw err;
      }
    }

    this.sendRaw(JSON.stringify({ event: "pusher:subscribe", data: dataObj }));
  }

  private sendRaw(payload: string): void {
    if (!this._ws) {
      return;
    }
    this._lastActivityMs = Date.now();
    this._ws.send(payload);
  }

  private getOrCreateChannel(
    normalized: string,
    channelType: HostedayChannelType,
  ): HostedayChannel {
    const existing = this._channels.get(normalized);
    if (existing) {
      return existing;
    }
    const ch =
      channelType === HostedayChannelType.PRESENCE
        ? new PresenceChannel({ name: normalized, client: this })
        : new HostedayChannel({ name: normalized, channelType, client: this });
    this._channels.set(normalized, ch);
    return ch;
  }

  private trackSubscription(channelName: string, sub: ChannelSubscription): void {
    let bucket = this._subscriptions.get(channelName);
    if (!bucket) {
      bucket = [];
      this._subscriptions.set(channelName, bucket);
    }
    bucket.push(sub);
  }

  private reportError(message: string): void {
    this._lastError = message;
    this._errorState.emit(message);
  }

  private clearHeartbeatTimer(): void {
    if (this._heartbeatTimer !== null) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  private clearPongTimer(): void {
    if (this._pongTimer !== null) {
      clearTimeout(this._pongTimer);
      this._pongTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this._reconnectTimer !== null) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  private clearAllTimers(): void {
    this.clearHeartbeatTimer();
    this.clearPongTimer();
    this.clearReconnectTimer();
  }
}
