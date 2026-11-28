import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  Hosteday,
  HostedayClient,
  HostedayConfig,
  MemoryHostedayAuthStorage,
  StaticHostedayTokenProvider,
} from "../src/index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(async () => {
  await Hosteday.dispose();
});

describe("Notifications, Jobs, Connectivity, Facade & CLI", () => {
  it("handles notification 404 fallback to /api/device-tokens, devices, sendNotification, and Jobs", async () => {
    const called: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = (init?.method ?? "GET").toUpperCase();
      called.push(`${method} ${url.pathname}`);

      if (method === "POST" && url.pathname === "/api/notifications/devices/register") {
        return jsonResponse({ message: "Not Found" }, 404);
      }
      if (method === "POST" && url.pathname === "/api/device-tokens") {
        return jsonResponse({ success: true });
      }
      if (method === "GET" && url.pathname === "/api/notifications/devices") {
        return jsonResponse({ data: [{ device_id: "d1", device_type: "web" }] });
      }
      if (method === "POST" && url.pathname === "/api/notifications/send") {
        return jsonResponse({ success: true, message_id: "msg_99" });
      }
      if (method === "POST" && url.pathname === "/api/jobs") {
        return jsonResponse({ success: true, job_id: "job_1", status: "queued" });
      }
      if (method === "GET" && url.pathname === "/api/jobs/job_1") {
        return jsonResponse({ success: true, job_id: "job_1", status: "completed" });
      }
      if (method === "GET" && url.pathname === "/api/jobs") {
        return jsonResponse({ data: [{ job_id: "job_1", status: "completed" }] });
      }
      if (method === "HEAD" && url.origin === "https://demo.hosteday.com") {
        return new Response(null, { status: 200 });
      }
      return jsonResponse({ message: "Not Found" }, 404);
    };

    const client = new HostedayClient({
      config: new HostedayConfig({ projectDomain: "demo.hosteday.com", apiToken: "proj_key" }),
      tokenProvider: new StaticHostedayTokenProvider("user_jwt"),
      fetch: mockFetch,
      enableActiveProbe: false,
    });

    try {
      await client.notifications.syncDeviceToken({
        token: "fcm_tok_1",
        deviceType: "web",
        deviceId: "d1",
      });
      expect(called).toContain("POST /api/notifications/devices/register");
      expect(called).toContain("POST /api/device-tokens");
      expect(client.notifications.currentToken).toBe("fcm_tok_1");

      const devices = await client.notifications.getRegisteredDevices();
      expect(devices).toEqual([{ device_id: "d1", device_type: "web" }]);

      const sent = await client.notifications.sendNotification({
        title: "Hello",
        body: "World",
        recipientUserId: "u1",
      });
      expect(sent.success).toBe(true);
      expect(sent.messageId).toBe("msg_99");

      const job = await client.jobs.dispatch({
        name: "GenerateInvoice",
        payload: { id: 1 },
        delaySeconds: 5,
      });
      expect(job.jobId).toBe("job_1");
      expect(job.status).toBe("queued");

      const status = await client.jobs.getStatus("job_1");
      expect(status.status).toBe("completed");

      const list = await client.jobs.listJobs({ page: 1, perPage: 10, status: "completed" });
      expect(Array.isArray(list["data"])).toBe(true);

      const online = await client.connectivity.checkNow();
      expect(online).toBe(true);
    } finally {
      await client.dispose();
    }
  });

  it("deduplicates concurrent Hosteday.initializeApp calls and rolls back atomically on failure", async () => {
    const mockFetch: typeof fetch = async () => jsonResponse({ success: true });

    // Atomic rollback on invalid config
    await expect(
      Hosteday.initializeApp({
        options: {}, // missing project_domain / base_url
        fetch: mockFetch,
        connectRealtime: false,
        enableActiveProbe: false,
      }),
    ).rejects.toThrow();
    expect(Hosteday.isInitialized).toBe(false);
    expect(Hosteday.isInitializing).toBe(false);

    // Concurrent in-flight deduplication
    const opts = {
      config: new HostedayConfig({ projectDomain: "demo.hosteday.com", apiToken: "k" }),
      authStorage: new MemoryHostedayAuthStorage(),
      fetch: mockFetch,
      connectRealtime: false,
      enableActiveProbe: false,
    };
    const [c1, c2] = await Promise.all([
      Hosteday.initializeApp(opts),
      Hosteday.initializeApp(opts),
    ]);
    expect(c1).toBe(c2);
    expect(Hosteday.isInitialized).toBe(true);
    expect(Hosteday.client).toBe(c1);
  });

  it("fetches manifest and writes json/env files via hosteday-setup CLI helpers", async () => {
    // @ts-expect-error JS CLI module without declaration file
    const cli = (await import("../bin/hosteday-setup.js")) as {
      fetchManifest: (opts: {
        project: string;
        token: string;
        fetchImpl: typeof fetch;
      }) => Promise<Record<string, unknown>>;
      writeConfig: (
        manifest: Record<string, unknown>,
        opts: { output: string; format: string },
      ) => Promise<string>;
    };
    const manifest = await cli.fetchManifest({
      project: "my-app",
      token: "setup_tok",
      fetchImpl: async (url: string | URL | Request) => {
        expect(String(url)).toBe("https://dash.hosteday.com/api/cli/manifest?project=my-app");
        return jsonResponse({
          data: {
            project_domain: "my-app.hosteday.com",
            project_api_key: "pk_123",
            notifications_enabled: true,
          },
        });
      },
    });
    expect(manifest.project_domain).toBe("my-app.hosteday.com");

    const dir = await mkdtemp(join(tmpdir(), "hosteday-cli-"));
    try {
      const envPath = join(dir, ".env");
      await cli.writeConfig(manifest, { output: envPath, format: "env" });
      const content = await readFile(envPath, "utf-8");
      expect(content).toContain("HOSTEDAY_PROJECT_DOMAIN=my-app.hosteday.com");
      expect(content).toContain("HOSTEDAY_NOTIFICATIONS_ENABLED=true");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
