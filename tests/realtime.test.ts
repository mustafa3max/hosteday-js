import { describe, expect, it } from "vitest";
import {
  HostedayConfig,
  HostedayRealtimeClient,
  RealtimeConnectionState,
  StaticHostedayTokenProvider,
  type WebSocketLike,
} from "../src/index.js";

class MockWebSocket implements WebSocketLike {
  public readyState = 1;
  public readonly sent: string[] = [];
  public closed = false;
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  receive(frame: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

describe("HostedayRealtimeClient (Pusher v7 / Laravel Reverb)", () => {
  it("connects, authorizes private/presence channels via form-urlencoded POST, replays presence members, and handles whispers", async () => {
    const authRequests: Array<{ url: string; contentType: string | null; auth: string | null; apiToken: string | null; body: string }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      authRequests.push({
        url,
        contentType: headers.get("Content-Type"),
        auth: headers.get("Authorization"),
        apiToken: headers.get("X-Api-Token"),
        body,
      });

      if (body.includes("presence-auction.1")) {
        return new Response(
          JSON.stringify({
            auth: "key:presence_sig",
            channel_data: JSON.stringify({ user_id: "u1", user_info: { name: "Mustafa" } }),
          }),
          { status: 200 },
        );
      }
      if (body.includes("private-encrypted-vault")) {
        const secretB64 = Buffer.from(new Uint8Array(32).fill(7)).toString("base64");
        return new Response(
          JSON.stringify({ auth: "key:enc_sig", shared_secret: secretB64 }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ auth: "key:priv_sig" }), { status: 200 });
    };

    const sockets: MockWebSocket[] = [];
    const config = new HostedayConfig({
      projectDomain: "demo.hosteday.com",
      apiToken: "proj_key",
      realtimeHost: "ws3.hosteday.com",
      realtimeScheme: "wss",
      realtimePort: 8080,
      pusherKey: "reverb_app_key",
    });

    const rt = new HostedayRealtimeClient({
      config,
      tokenProvider: new StaticHostedayTokenProvider("user_jwt"),
      fetch: mockFetch,
      webSocketFactory: () => {
        const ws = new MockWebSocket();
        sockets.push(ws);
        return ws;
      },
      decryptPayload: (ciphertextB64) => Buffer.from(ciphertextB64, "base64").toString("utf-8"),
    });

    expect(rt.resolvedWebSocketUri).toContain("wss://ws.hosteday.com:443/app/reverb_app_key");
    expect(rt.resolvedWebSocketUri).toContain("protocol=7");

    await rt.connect();
    expect(rt.connectionState).toBe(RealtimeConnectionState.CONNECTING);

    const ws = sockets[0]!;
    const receivedPublic: unknown[] = [];
    await rt.listenPublic({
      channel: "announcements",
      event: "NotificationReceived",
      onEvent: (ev) => receivedPublic.push(ev.payload),
    });

    // Establish connection -> triggers auto-resubscribe for 'announcements'
    await rt.handleIncomingMessage(
      JSON.stringify({
        event: "pusher:connection_established",
        data: JSON.stringify({ socket_id: "123.456", activity_timeout: 60 }),
      }),
    );

    expect(rt.isConnected).toBe(true);
    expect(rt.socketId).toBe("123.456");
    expect(ws.sent.some((s) => s.includes('"channel":"announcements"'))).toBe(true);

    // Leading-dot Laravel event matching
    await rt.handleIncomingMessage(
      JSON.stringify({
        event: ".NotificationReceived",
        channel: "announcements",
        data: JSON.stringify({ message: "Hello!" }),
      }),
    );
    expect(receivedPublic).toEqual([{ message: "Hello!" }]);

    // Subscribe presence channel & verify form-urlencoded auth request
    const room = await rt.subscribePresence("auction.1");
    expect(authRequests[0]?.url).toBe("https://demo.hosteday.com/api/broadcasting/auth-manual");
    expect(authRequests[0]?.contentType).toBe("application/x-www-form-urlencoded");
    expect(authRequests[0]?.auth).toBe("Bearer user_jwt");
    expect(authRequests[0]?.apiToken).toBe("proj_key");

    // Simulate subscription_succeeded with presence hash
    await rt.handleIncomingMessage(
      JSON.stringify({
        event: "pusher_internal:subscription_succeeded",
        channel: "presence-auction.1",
        data: JSON.stringify({
          presence: {
            count: 1,
            ids: ["u1"],
            hash: { u1: { name: "Mustafa" } },
          },
        }),
      }),
    );
    expect(room.isSubscribed).toBe(true);
    expect(room.membersCount).toBe(1);

    // Late listener to presence members list receives immediate replay
    const replayed: unknown[] = [];
    await rt.listenPresenceMembersList({
      channel: "auction.1",
      onEvent: (ev) => replayed.push(ev.payload),
    });
    await Promise.resolve();
    expect(replayed.length).toBe(1);

    // Whisper on presence channel auto-prefixes `client-`
    await room.whisper("typing", { user: "u1" });
    const whisperFrame = JSON.parse(ws.sent[ws.sent.length - 1]!);
    expect(whisperFrame).toEqual({
      event: "client-typing",
      channel: "presence-auction.1",
      data: { user: "u1" },
    });

    // Private-encrypted channel decryption
    const decryptedPayloads: unknown[] = [];
    await rt.listenPrivateEncrypted({
      channel: "vault",
      event: "SecretMessage",
      onEvent: (ev) => decryptedPayloads.push(ev.payload),
    });
    await rt.handleIncomingMessage(
      JSON.stringify({
        event: "SecretMessage",
        channel: "private-encrypted-vault",
        data: JSON.stringify({
          ciphertext: Buffer.from(JSON.stringify({ secret: 42 })).toString("base64"),
          nonce: "AAAA",
        }),
      }),
    );
    expect(decryptedPayloads).toEqual([{ secret: 42 }]);

    await rt.disconnect();
    expect(rt.connectionState).toBe(RealtimeConnectionState.DISCONNECTED);
  });
});
