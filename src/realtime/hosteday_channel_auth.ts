/**
 * Dynamic broadcasting channel authorization delegate for private, presence, and encrypted channels.
 */

import { HostedayRealtimeAuthorizationException } from "../exceptions/index.js";
import type { FetchLike } from "../http/hosteday_http_client.js";
import { HostedayChannelType } from "./hosteday_channel_type.js";

export interface ChannelAuthData {
  readonly auth: string;
  readonly channelData: string | null;
  readonly sharedSecret: Uint8Array | null;
}

export type HeadersBuilder = () => Promise<Record<string, string>> | Record<string, string>;

export interface HostedayChannelAuthorizationDelegateOptions {
  authorizationEndpoint: string;
  headersBuilder: HeadersBuilder;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export class HostedayChannelAuthorizationDelegate {
  public readonly authorizationEndpoint: string;
  public readonly headersBuilder: HeadersBuilder;
  private readonly _fetch: FetchLike;
  private readonly _timeoutMs: number;

  constructor(options: HostedayChannelAuthorizationDelegateOptions) {
    this.authorizationEndpoint = options.authorizationEndpoint;
    this.headersBuilder = options.headersBuilder;
    this._timeoutMs = options.timeoutMs ?? 15_000;
    const resolvedFetch = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (typeof resolvedFetch !== "function") {
      throw new HostedayRealtimeAuthorizationException(
        "No fetch implementation available for broadcasting authorization.",
        { statusCode: null },
      );
    }
    this._fetch = resolvedFetch;
  }

  async authorize(options: {
    socketId: string;
    channelName: string;
    channelType: HostedayChannelType;
  }): Promise<ChannelAuthData> {
    const dynamicHeaders = { ...(await this.headersBuilder()) };
    const authHeader = dynamicHeaders["Authorization"] ?? dynamicHeaders["authorization"];
    if (!authHeader || !authHeader.trim()) {
      throw new HostedayRealtimeAuthorizationException(
        `Missing dynamic Authorization bearer token when authorizing channel "${options.channelName}".`,
        { statusCode: 401 },
      );
    }

    const headers: Record<string, string> = {
      ...dynamicHeaders,
      "Content-Type": "application/x-www-form-urlencoded",
    };

    const formBody = new URLSearchParams({
      socket_id: options.socketId,
      channel_name: options.channelName,
    }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this._timeoutMs);

    let response: Response;
    try {
      response = await this._fetch(this.authorizationEndpoint, {
        method: "POST",
        headers,
        body: formBody,
        signal: controller.signal,
      });
    } catch (err) {
      throw new HostedayRealtimeAuthorizationException(
        `Broadcasting channel authorization network error for "${options.channelName}": ${err instanceof Error ? err.message : String(err)}`,
        { statusCode: null, error: err },
      );
    } finally {
      clearTimeout(timer);
    }

    const rawText = await response.text();
    if (response.status !== 200) {
      throw new HostedayRealtimeAuthorizationException(
        `Broadcasting channel authorization failed with HTTP ${response.status} for "${options.channelName}": ${rawText}`,
        { statusCode: response.status },
      );
    }

    return HostedayChannelAuthorizationDelegate.parseResponse(rawText, options.channelType);
  }

  static parseResponse(rawBody: string, channelType: HostedayChannelType): ChannelAuthData {
    let decoded: unknown;
    try {
      decoded = JSON.parse(rawBody);
    } catch (err) {
      throw new HostedayRealtimeAuthorizationException(
        "Invalid JSON returned by broadcasting auth endpoint.",
        { statusCode: 200, error: err },
      );
    }

    let payload: Record<string, unknown> | null = null;
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      const root = decoded as Record<string, unknown>;
      if ("auth" in root) {
        payload = root;
      } else if (
        root["data"] &&
        typeof root["data"] === "object" &&
        !Array.isArray(root["data"]) &&
        "auth" in (root["data"] as Record<string, unknown>)
      ) {
        payload = root["data"] as Record<string, unknown>;
      }
    }

    if (!payload) {
      throw new HostedayRealtimeAuthorizationException(
        `Broadcasting auth endpoint returned payload without "auth" key: ${rawBody}`,
        { statusCode: 200 },
      );
    }

    const auth = payload["auth"] !== null && payload["auth"] !== undefined
      ? String(payload["auth"]).trim()
      : "";
    if (!auth) {
      throw new HostedayRealtimeAuthorizationException(
        'Broadcasting auth endpoint returned empty "auth" key.',
        { statusCode: 200 },
      );
    }

    let channelData: string | null = null;
    if (channelType === HostedayChannelType.PRESENCE) {
      const rawChannelData = payload["channel_data"];
      if (typeof rawChannelData === "string") {
        const cleaned = rawChannelData.trim();
        channelData = cleaned || "{}";
      } else if (rawChannelData !== null && rawChannelData !== undefined) {
        channelData = JSON.stringify(rawChannelData);
      } else {
        channelData = "{}";
      }
    }

    let sharedSecret: Uint8Array | null = null;
    if (channelType === HostedayChannelType.PRIVATE_ENCRYPTED) {
      const rawSecret = payload["shared_secret"];
      if (typeof rawSecret !== "string" || !rawSecret.trim()) {
        throw new HostedayRealtimeAuthorizationException(
          'Private encrypted channel auth payload is missing "shared_secret".',
          { statusCode: 200 },
        );
      }
      try {
        sharedSecret = base64ToBytes(rawSecret.trim());
      } catch (err) {
        throw new HostedayRealtimeAuthorizationException(
          'Invalid base64 "shared_secret" returned by broadcasting auth endpoint.',
          { statusCode: 200, error: err },
        );
      }
    }

    return Object.freeze({
      auth,
      channelData,
      sharedSecret,
    });
  }
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
