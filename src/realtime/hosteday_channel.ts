/**
 * Tracked channel objects, presence member caching, whisper events, and optional decryption hook.
 */

import { HostedayException } from "../exceptions/index.js";
import { HostedayChannelType } from "./hosteday_channel_type.js";
import { HostedayRealtimeEvent } from "./hosteday_realtime_event.js";

export type RealtimeEventHandler = (event: HostedayRealtimeEvent) => unknown;

export type EncryptedPayloadDecryptor = (
  ciphertextBase64: string,
  nonceBase64: string,
  sharedSecret: Uint8Array,
) => string;

export interface RealtimeChannelSender {
  sendClientEvent(options: {
    channelName: string;
    eventName: string;
    data: Record<string, unknown>;
  }): Promise<void>;
  readonly decryptPayload?: EncryptedPayloadDecryptor;
}

export class ChannelSubscription {
  private readonly _cancelFn: () => void;
  private _cancelled = false;

  constructor(cancelFn: () => void) {
    this._cancelFn = cancelFn;
  }

  get isCancelled(): boolean {
    return this._cancelled;
  }

  cancel(): void {
    if (!this._cancelled) {
      this._cancelled = true;
      this._cancelFn();
    }
  }
}

export class HostedayChannel {
  public readonly name: string;
  public readonly channelType: HostedayChannelType;
  protected readonly _client: RealtimeChannelSender;
  private readonly _listeners = new Map<string, RealtimeEventHandler[]>();
  public isSubscribed = false;
  public sharedSecret: Uint8Array | null = null;

  constructor(options: {
    name: string;
    channelType: HostedayChannelType;
    client: RealtimeChannelSender;
  }) {
    this.name = options.name;
    this.channelType = options.channelType;
    this._client = options.client;
  }

  bind(eventName: string, handler: RealtimeEventHandler): ChannelSubscription {
    let bucket = this._listeners.get(eventName);
    if (!bucket) {
      bucket = [];
      this._listeners.set(eventName, bucket);
    }
    bucket.push(handler);

    return new ChannelSubscription(() => {
      const handlers = this._listeners.get(eventName);
      if (handlers) {
        const idx = handlers.indexOf(handler);
        if (idx >= 0) {
          handlers.splice(idx, 1);
        }
        if (handlers.length === 0) {
          this._listeners.delete(eventName);
        }
      }
    });
  }

  /**
   * Sends a client-to-client whisper event (auto-prefixing `client-`) on a subscribed
   * private or presence channel.
   */
  async whisper(eventName: string, data: Record<string, unknown>): Promise<void> {
    if (this.channelType === HostedayChannelType.PUBLIC) {
      throw new Error(
        "Whisper (client-to-client) events require a private or presence channel.",
      );
    }
    if (!this.isSubscribed) {
      throw new HostedayException(
        `Cannot send whisper on "${this.name}" before subscription has succeeded.`,
      );
    }
    const cleanEvent = eventName.trim();
    if (!cleanEvent) {
      throw new Error("Whisper event name cannot be empty.");
    }
    const prefixed = cleanEvent.startsWith("client-") ? cleanEvent : `client-${cleanEvent}`;
    await this._client.sendClientEvent({
      channelName: this.name,
      eventName: prefixed,
      data: { ...data },
    });
  }

  dispatchEvent(eventName: string, data: unknown, raw?: unknown): void {
    if (eventName === "pusher:subscription_succeeded") {
      this.isSubscribed = true;
    }

    let effectiveData = data;
    if (
      this.channelType === HostedayChannelType.PRIVATE_ENCRYPTED &&
      this.sharedSecret !== null &&
      !eventName.startsWith("pusher:")
    ) {
      effectiveData = this.tryDecryptPayload(data, this.sharedSecret);
    }

    const event = HostedayRealtimeEvent.fromRaw({
      name: eventName,
      channelName: this.name,
      data: effectiveData,
      raw,
    });

    const handlers = [...(this._listeners.get(eventName) ?? [])];
    if (eventName.startsWith(".")) {
      const stripped = eventName.slice(1);
      for (const h of this._listeners.get(stripped) ?? []) {
        if (!handlers.includes(h)) {
          handlers.push(h);
        }
      }
    }

    for (const handler of handlers) {
      try {
        const result = handler(event);
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          Promise.resolve(result).catch(() => {
            // Isolate async handler rejections.
          });
        }
      } catch {
        // Isolate sync handler exceptions.
      }
    }
  }

  private tryDecryptPayload(data: unknown, sharedSecret: Uint8Array): unknown {
    let payloadObj: Record<string, unknown> | null = null;
    if (data && typeof data === "object" && !Array.isArray(data)) {
      payloadObj = data as Record<string, unknown>;
    } else if (typeof data === "string") {
      try {
        const parsed: unknown = JSON.parse(data);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          payloadObj = parsed as Record<string, unknown>;
        }
      } catch {
        return data;
      }
    }

    if (!payloadObj) {
      return data;
    }
    const ciphertext = payloadObj["ciphertext"];
    const nonce = payloadObj["nonce"];
    if (typeof ciphertext !== "string" || typeof nonce !== "string") {
      return data;
    }

    if (!this._client.decryptPayload) {
      throw new HostedayException(
        "Decrypting private-encrypted channels requires providing a `decryptPayload` function (e.g. using tweetnacl).",
      );
    }

    return this._client.decryptPayload(ciphertext, nonce, sharedSecret);
  }

  clearListeners(): void {
    this._listeners.clear();
    this.isSubscribed = false;
  }
}

export class PresenceChannel extends HostedayChannel {
  private readonly _members = new Map<string, Record<string, unknown>>();

  constructor(options: { name: string; client: RealtimeChannelSender }) {
    super({
      name: options.name,
      channelType: HostedayChannelType.PRESENCE,
      client: options.client,
    });
  }

  get members(): Record<string, Record<string, unknown>> {
    const snapshot: Record<string, Record<string, unknown>> = {};
    for (const [id, info] of this._members.entries()) {
      snapshot[id] = { ...info };
    }
    return snapshot;
  }

  get membersCount(): number {
    return this._members.size;
  }

  buildPresenceSnapshotPayload(): Record<string, unknown> {
    const hash: Record<string, Record<string, unknown>> = {};
    const ids: string[] = [];
    for (const [id, info] of this._members.entries()) {
      ids.push(id);
      hash[id] = { ...info };
    }
    return {
      presence: {
        count: ids.length,
        ids,
        hash,
      },
    };
  }

  override dispatchEvent(eventName: string, data: unknown, raw?: unknown): void {
    const normalized = HostedayRealtimeEvent.fromRaw({
      name: eventName,
      channelName: this.name,
      data,
      raw,
    }).payload;

    if (eventName === "pusher:subscription_succeeded") {
      const presenceRaw = normalized["presence"];
      let presenceObj: Record<string, unknown> = normalized;
      if (typeof presenceRaw === "string") {
        try {
          const parsed: unknown = JSON.parse(presenceRaw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            presenceObj = parsed as Record<string, unknown>;
          }
        } catch {
          presenceObj = normalized;
        }
      } else if (presenceRaw && typeof presenceRaw === "object" && !Array.isArray(presenceRaw)) {
        presenceObj = presenceRaw as Record<string, unknown>;
      }

      const hashRaw = presenceObj["hash"];
      let memberHash: Record<string, unknown> | null = null;
      if (typeof hashRaw === "string") {
        try {
          const parsed: unknown = JSON.parse(hashRaw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            memberHash = parsed as Record<string, unknown>;
          }
        } catch {
          memberHash = null;
        }
      } else if (hashRaw && typeof hashRaw === "object" && !Array.isArray(hashRaw)) {
        memberHash = hashRaw as Record<string, unknown>;
      }

      this._members.clear();
      if (memberHash) {
        for (const [memberId, info] of Object.entries(memberHash)) {
          this._members.set(
            String(memberId),
            info && typeof info === "object" && !Array.isArray(info)
              ? { ...(info as Record<string, unknown>) }
              : { id: String(memberId) },
          );
        }
      } else if (Array.isArray(presenceObj["ids"])) {
        for (const memberId of presenceObj["ids"]) {
          const sid = String(memberId);
          this._members.set(sid, { id: sid });
        }
      }
    } else if (eventName === "pusher:member_added") {
      const addedId = normalized["id"] ?? normalized["user_id"];
      if (addedId !== null && addedId !== undefined) {
        const info = normalized["info"];
        this._members.set(
          String(addedId),
          info && typeof info === "object" && !Array.isArray(info)
            ? { ...(info as Record<string, unknown>) }
            : { id: String(addedId) },
        );
      }
    } else if (eventName === "pusher:member_removed") {
      const removedId = normalized["id"] ?? normalized["user_id"];
      if (removedId !== null && removedId !== undefined) {
        this._members.delete(String(removedId));
      }
    }

    super.dispatchEvent(eventName, data, raw);
  }

  override clearListeners(): void {
    super.clearListeners();
    this._members.clear();
  }
}
