import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HostedayAuth,
  HostedayAuthException,
  HostedayConfig,
  HostedayHttpClient,
  JsonFileHostedayAuthStorage,
  LocalStorageHostedayAuthStorage,
  MemoryHostedayAuthStorage,
  type WebStorageLike,
} from "../src/index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("HostedayAuth", () => {
  it("handles full auth lifecycle, reactive streams with replay, and guaranteed local sign-out", async () => {
    let failLogout = false;
    const calledPaths: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = (init?.method ?? "GET").toUpperCase();
      calledPaths.push(`${method} ${url.pathname}`);

      if (method === "POST" && url.pathname === "/api/auth/login") {
        return jsonResponse({
          token: "jwt_123",
          user: { id: "u_1", email: "dev@hosteday.com", name: "Dev", email_verified_at: "2026-01-01T00:00:00Z" },
        });
      }
      if (method === "PUT" && url.pathname === "/api/user") {
        return jsonResponse({
          user: { id: "u_1", email: "dev@hosteday.com", name: "Mustafa" },
        });
      }
      if (method === "POST" && url.pathname === "/api/user/avatar") {
        return jsonResponse({
          user: { id: "u_1", email: "dev@hosteday.com", name: "Mustafa", avatar_url: "https://demo.hosteday.com/storage/avatars/u1.png" },
        });
      }
      if (method === "GET" && url.pathname === "/api/user") {
        return jsonResponse({
          user: { id: "u_1", email: "dev@hosteday.com", name: "Mustafa Reloaded" },
        });
      }
      if (method === "POST" && url.pathname === "/api/email/verification-notification") {
        return jsonResponse({ success: true });
      }
      if (method === "POST" && url.pathname === "/api/user/password-reset-email") {
        return jsonResponse({ success: true });
      }
      if (method === "POST" && url.pathname === "/api/auth/forgot-password") {
        return jsonResponse({ success: true });
      }
      if (method === "POST" && url.pathname === "/api/logout") {
        if (failLogout) {
          return jsonResponse({ message: "Server down" }, 500);
        }
        return jsonResponse({ success: true });
      }
      return jsonResponse({ message: "Not Found" }, 404);
    };

    const config = new HostedayConfig({ projectDomain: "demo.hosteday.com", apiToken: "proj_key" });
    const storage = new MemoryHostedayAuthStorage();
    const http = new HostedayHttpClient({
      config,
      fetch: mockFetch,
      tokenProvider: { getToken: () => storage.read("hosteday_auth_access_token") },
    });

    const hookOrder: string[] = [];
    const auth = new HostedayAuth({
      config,
      http,
      storage,
      onBeforeSignOut: () => {
        hookOrder.push("beforeSignOut");
      },
      onSessionCleared: () => {
        hookOrder.push("sessionCleared");
      },
      onSessionActivated: () => {
        hookOrder.push("sessionActivated");
      },
    });

    await auth.initialize();

    // Replay current state (null) immediately on subscription
    const authEvents: Array<string | null> = [];
    const unsub = auth.onAuthStateChanged((u) => {
      authEvents.push(u?.id ?? null);
    });

    const cred = await auth.signInWithEmailAndPassword({
      email: "dev@hosteday.com",
      password: "Password!123",
    });
    expect(cred.user.id).toBe("u_1");
    expect(cred.user.isEmailVerified).toBe(true);
    expect(hookOrder).toEqual(["sessionActivated"]);

    const updated = await auth.updateProfile({ name: "Mustafa" });
    expect(updated.displayName).toBe("Mustafa");

    const withAvatar = await auth.updateAvatar({
      data: new Uint8Array([137, 80, 78, 71]),
      extension: "png",
    });
    expect(withAvatar.avatarUrl).toContain("avatars/u1.png");

    const reloaded = await auth.reload();
    expect(reloaded.displayName).toBe("Mustafa Reloaded");

    await auth.sendEmailVerification();
    await auth.sendCurrentUserPasswordResetEmail();
    await auth.sendPasswordResetEmail({ email: "dev@hosteday.com" });

    // Even when remote /api/logout fails with 500, local session MUST be cleared
    failLogout = true;
    await expect(auth.signOut()).rejects.toBeInstanceOf(HostedayAuthException);
    expect(auth.currentUser).toBeNull();
    expect(await auth.getAccessToken()).toBeNull();
    expect(hookOrder).toEqual(["sessionActivated", "beforeSignOut", "sessionCleared"]);
    expect(authEvents).toEqual([null, "u_1", null]);

    unsub();
    await auth.dispose();
  });

  it("persists sessions with LocalStorageHostedayAuthStorage and JsonFileHostedayAuthStorage", async () => {
    const map = new Map<string, string>();
    const fakeWebStorage: WebStorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };

    const ls = new LocalStorageHostedayAuthStorage({ storage: fakeWebStorage, prefix: "app:" });
    await ls.write("k", "v1");
    expect(await ls.read("k")).toBe("v1");
    await ls.delete("k");
    expect(await ls.read("k")).toBeNull();

    const dir = await mkdtemp(join(tmpdir(), "hosteday-session-"));
    try {
      const js = new JsonFileHostedayAuthStorage(join(dir, ".hosteday_session.json"));
      await js.write("hosteday_auth_access_token", "tok_file");
      expect(await js.read("hosteday_auth_access_token")).toBe("tok_file");
      await js.delete("hosteday_auth_access_token");
      expect(await js.read("hosteday_auth_access_token")).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
