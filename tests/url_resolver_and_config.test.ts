import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HostedayConfig,
  HostedayFeatures,
  HostedayStaticPages,
  HostedayUrlResolver,
} from "../src/index.js";

describe("HostedayUrlResolver", () => {
  const resolver = new HostedayUrlResolver({ projectDomain: "demo.hosteday.com" });

  it("deduplicates /api prefix for clean, leading-slash, and /api-prefixed paths", () => {
    expect(resolver.host).toBe("https://demo.hosteday.com");
    expect(resolver.apiBaseUrl).toBe("https://demo.hosteday.com/api");
    expect(resolver.api("notes")).toBe("https://demo.hosteday.com/api/notes");
    expect(resolver.api("/notes")).toBe("https://demo.hosteday.com/api/notes");
    expect(resolver.api("/api/notes")).toBe("https://demo.hosteday.com/api/notes");
    expect(resolver.api("https://demo.hosteday.com/api/notes?page=2")).toBe(
      "https://demo.hosteday.com/api/notes?page=2",
    );
  });

  it("enforces Origin Lock for absolute URLs", () => {
    expect(() => resolver.api("https://evil.example.com/api/notes")).toThrow(
      /configured API origin/i,
    );
    expect(() => resolver.api("http://demo.hosteday.com/api/notes")).toThrow(
      /configured API origin/i,
    );
    expect(() => resolver.api("//evil.example.com/api/notes")).toThrow(
      /configured API origin/i,
    );
  });

  it("blocks path traversal, encoded separators, and fragments", () => {
    expect(() => resolver.api("../secret")).toThrow(/traversal/i);
    expect(() => resolver.api("notes/../admin")).toThrow(/traversal/i);
    expect(() => resolver.api("notes/%2e%2e/admin")).toThrow(/traversal/i);
    expect(() => resolver.api("notes/%2fadmin")).toThrow(/traversal/i);
    expect(() => resolver.api("notes\\admin")).toThrow(/traversal/i);
    expect(() => resolver.api("notes#section")).toThrow(/fragments/i);
  });

  it("resolves static pages and storage URLs", () => {
    const pages = new HostedayStaticPages(resolver);
    expect(pages["privacy"]).toBe("https://demo.hosteday.com/privacy");
    expect(pages.get("terms")).toBe("https://demo.hosteday.com/terms");

    expect(resolver.storage("avatars/u1.png")).toBe(
      "https://demo.hosteday.com/storage/avatars/u1.png",
    );
    expect(resolver.storage("/storage/avatars/u1.png")).toBe(
      "https://demo.hosteday.com/storage/avatars/u1.png",
    );
    expect(resolver.storage("https://cdn.example.com/pic.png")).toBe(
      "https://cdn.example.com/pic.png",
    );
  });

  it("normalizes legacy ws3.hosteday.com host and forces TLS port 443", () => {
    expect(HostedayUrlResolver.normalizeRealtimeHost("ws3.hosteday.com")).toBe(
      "ws.hosteday.com",
    );
    expect(HostedayUrlResolver.normalizeRealtimeHost("ws1.hosteday.com")).toBe(
      "ws1.hosteday.com",
    );
    expect(
      HostedayUrlResolver.resolveRealtimePort({
        scheme: "wss",
        host: "ws3.hosteday.com",
        port: 8080,
      }),
    ).toBe(443);
    expect(
      HostedayUrlResolver.resolveRealtimePort({
        scheme: "ws",
        host: "localhost",
        port: 8080,
      }),
    ).toBe(8080);
  });
});

describe("HostedayConfig & HostedayFeatures", () => {
  it("loads from HOSTEDAY_*, VITE_HOSTEDAY_*, and NEXT_PUBLIC_HOSTEDAY_* env vars", () => {
    const cfg1 = HostedayConfig.fromEnv({
      env: {
        HOSTEDAY_PROJECT_DOMAIN: "node.hosteday.com",
        HOSTEDAY_PROJECT_API_KEY: "key_node",
        HOSTEDAY_REALTIME_HOST: "ws3.hosteday.com",
        HOSTEDAY_REALTIME_APP_KEY: "app_key",
        HOSTEDAY_REALTIME_PORT: "8080",
        HOSTEDAY_FEATURES: JSON.stringify({ realtime_websockets: true, push_notifications: false }),
      },
    });
    expect(cfg1.host).toBe("https://node.hosteday.com");
    expect(cfg1.defaultHeaders).toEqual({ "X-Api-Token": "key_node" });
    expect(cfg1.realtimeUrl).toBe("wss://ws.hosteday.com:443/app/app_key");
    expect(cfg1.features.isRealtimeEnabled).toBe(true);
    expect(cfg1.features.isNotificationsEnabled).toBe(false);

    const cfgVite = HostedayConfig.fromEnv({
      env: {
        VITE_HOSTEDAY_PROJECT_DOMAIN: "vite.hosteday.com",
        VITE_HOSTEDAY_PROJECT_API_KEY: "key_vite",
      },
    });
    expect(cfgVite.host).toBe("https://vite.hosteday.com");

    const cfgNext = HostedayConfig.fromEnv({
      env: {
        NEXT_PUBLIC_HOSTEDAY_PROJECT_DOMAIN: "next.hosteday.com",
      },
    });
    expect(cfgNext.host).toBe("https://next.hosteday.com");
  });

  it("loads from hosteday_config.json and auto-merges sibling firebase-config.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hosteday-cfg-"));
    try {
      const cfgPath = join(dir, "hosteday_config.json");
      const fbPath = join(dir, "firebase-config.json");
      await writeFile(
        cfgPath,
        JSON.stringify({
          project_domain: "file.hosteday.com",
          project_api_key: "secret_123",
        }),
      );
      await writeFile(
        fbPath,
        JSON.stringify({
          apiKey: "fb_key",
          appId: "fb_app",
          projectId: "fb_proj",
          vapidKey: "fb_vapid",
        }),
      );

      const cfg = await HostedayConfig.fromFile(cfgPath);
      expect(cfg.host).toBe("https://file.hosteday.com");
      expect(cfg.hasFirebaseConfig).toBe(true);
      expect(cfg.firebaseVapidKey).toBe("fb_vapid");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("parses HostedayFeatures flexibly", () => {
    const f = HostedayFeatures.fromRecord({
      push_notifications: "true",
      realtime_websockets: 0,
      database_management: "1",
    });
    expect(f.isNotificationsEnabled).toBe(true);
    expect(f.isRealtimeEnabled).toBe(false);
    expect(f.isDatabaseEnabled).toBe(true);
    expect(f.isEnabled("unknown_flag", false)).toBe(false);
  });
});
