# HosteDay JavaScript / TypeScript SDK (`hosteday_js`)

[![npm version](https://img.shields.io/npm/v/hosteday_js.svg)](https://www.npmjs.com/package/hosteday_js)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-10B981.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM%20%2B%20CJS%20%2B%20d.ts-10B981.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](https://opensource.org/licenses/MIT)

Official zero-dependency JavaScript & TypeScript SDK for **HosteDay** — isolated cloud backends with standard REST CRUD, authentication, Laravel Reverb / Pusher v7 realtime WebSockets, push notifications, background jobs, and hybrid connectivity monitoring.

Works seamlessly in **Browsers (React, Vue, Svelte, Next.js, Vite)** and **Server / Edge runtimes (Node.js 18+, Bun, Deno, Cloudflare Workers)** using standard `fetch` and `WebSocket` APIs, with full **ESM + CJS + `.d.ts`** builds.

Designed for 100% architectural and wire-protocol parity with **`hosteday_python`**, **`hosteday_flutter`**, and **`hosteday_kotlin`**.

---

## Installation

```bash
npm install hosteday_js
# or
pnpm add hosteday_js
# or
yarn add hosteday_js
```

---

## Zero-Config Setup CLI

Generate `hosteday_config.json` or `.env` (`HOSTEDAY_*`) directly from your HosteDay dashboard setup token (written with `0600` permissions):

```bash
npx hosteday-setup --project my-app --token "<setup_token>" --output hosteday_config.json

# Or generate a .env file for Docker / CI / Vite / Next.js:
npx hosteday-setup --project my-app --token "<setup_token>" --format env --output .env
```

> **Security Reminder:** Never commit `hosteday_config.json`, `firebase-config.json`, `.hosteday_session.json`, or `.env` to Git.

---

## Quickstart

```ts
import {
  Hosteday,
  HostedayConfig,
  LocalStorageHostedayAuthStorage,
} from "hosteday_js";

// 1. Initialize (from options, env vars HOSTEDAY_* / VITE_HOSTEDAY_* / NEXT_PUBLIC_HOSTEDAY_*, or JSON file in Node)
await Hosteday.initializeApp({
  config: HostedayConfig.fromOptions({
    project_domain: "my-app.hosteday.com",
    project_api_key: process.env.HOSTEDAY_PROJECT_API_KEY,
    realtime_host: "ws.hosteday.com",
    realtime_app_key: "your_reverb_app_key",
  }),
  // Browser: new LocalStorageHostedayAuthStorage()
  // Node CLI: new JsonFileHostedayAuthStorage(".hosteday_session.json")
  authStorage: new LocalStorageHostedayAuthStorage(),
});

// 2. Authentication
const cred = await Hosteday.auth.signInWithEmailAndPassword({
  email: "dev@hosteday.com",
  password: "StrongPassword!123",
});
console.log("Signed in:", cred.user.displayName);

// 3. Standard CRUD (index, show, create, update, delete)
// No `/api/` prefix needed — HostedayUrlResolver deduplicates `/api` automatically.
const page = await Hosteday.client.index("notes", {
  page: 1,
  perPage: 15,
  search: "launch",
  filters: { status: ["active", "featured"] },
  withAuth: true,
});

const single = await Hosteday.client.show("notes", page.items[0].id, { withAuth: true });
const created = await Hosteday.client.create("notes", { data: "Shipped hosteday_js!" });
const updated = await Hosteday.client.update("notes", created.id, { data: "Updated!" });
await Hosteday.client.delete("notes", updated.id);

// Static pages & public storage media
const privacyUrl = Hosteday.client.staticPages["privacy"];
const avatarUrl = Hosteday.client.storageUrl("avatars/u1.png");

// 4. Realtime WebSockets (Laravel Reverb / Pusher v7)
await Hosteday.realtime.listenPublic({
  channel: "announcements",
  event: "NotificationReceived",
  onEvent: (event) => console.log("Alert:", event.payload),
});

const room = await Hosteday.realtime.subscribePresence("auction.1");
await Hosteday.realtime.listenPresenceMembersList({
  channel: "auction.1",
  onEvent: () => console.log("Online members:", room.membersCount),
});

if (room.isSubscribed) {
  await room.whisper("new-bid", { amount: 1500 });
}

// 5. Push Notifications (with automatic 404 fallback to /api/device-tokens)
await Hosteday.notifications.syncDeviceToken({
  token: "<fcm_device_token>",
  deviceType: "web",
  deviceName: "Chrome",
});

// 6. Background Jobs
const job = await Hosteday.jobs.dispatch({
  name: "GenerateReport",
  payload: { report_id: 1 },
  delaySeconds: 5,
});
const status = await Hosteday.jobs.getStatus(job.jobId!);

// 7. Clean shutdown
await Hosteday.dispose();
```

---

## Multi-Tenant / Isolated Clients

For server-side apps or workers managing multiple HosteDay projects concurrently, instantiate `HostedayClient` directly:

```ts
import { HostedayClient, HostedayConfig } from "hosteday_js";

const clientA = new HostedayClient({
  config: HostedayConfig.fromEnv({ prefix: "PROJECT_A_" }),
});
await clientA.initialize();
const items = await clientA.index("products", { page: 1, perPage: 20 });
await clientA.dispose();
```

---

## Development & Verification

```bash
npm install
npm run typecheck
npm test
npm run build
```

---

## Official Links

- **SDK Portal:** <https://hosteday.com/sdks/hosteday-js>
- **Documentation:** <https://hosteday.com/docs/hosteday-js>
- **npm:** <https://www.npmjs.com/package/hosteday_js>
- **Control Plane:** <https://dash.hosteday.com>
- **Source & Issues:** <https://github.com/mustafa3max/hosteday-js>
