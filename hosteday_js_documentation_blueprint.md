# HosteDay JavaScript / TypeScript SDK — Complete Technical & Documentation Blueprint (`hosteday_js` v0.1.0)

> **Purpose:** Single authoritative source of truth extracted directly from the `hosteday_js` v0.1.0 source code for generating the official HosteDay SDK Portal page (`/sdks/hosteday-js`) and full Developer Documentation (`/docs/hosteday-js`) in both **Arabic** and **English**.
>
> **Important Note on Symbol Fidelity:** Every class name, method name, option key, fixed API path, and TypeScript signature in this blueprint matches the exact compiled exports of `hosteday_js@0.1.0` on npm.

---

## 1. Package Metadata & Official Registry Links

| Field | Value |
| :--- | :--- |
| **npm Package Name** | `hosteday_js` |
| **Current Version** | `0.1.0` |
| **ESM Import** | `import { Hosteday } from "hosteday_js";` |
| **CommonJS Require** | `const { Hosteday } = require("hosteday_js");` |
| **Bundle Formats** | Dual **ESM** (`dist/index.js`) + **CJS** (`dist/index.cjs`) + **TypeScript Declarations** (`dist/index.d.ts`, `dist/index.d.cts`) + Source Maps |
| **Runtime Dependencies** | `0` (Zero runtime dependencies — uses standard `fetch` & `WebSocket` with optional injection) |
| **Supported Runtimes** | **Browsers** (React, Vue, Svelte, Next.js, Vite, Vanilla JS) & **Server / Edge** (Node.js `>=18.0.0`, Bun, Deno, Cloudflare Workers) |
| **CLI Binary** | `npx hosteday-setup` (`bin/hosteday-setup.js`) |
| **License** | `MIT` |
| **Total Runtime Exports** | `44` named runtime exports + full TypeScript types/interfaces |
| **Cross-SDK Parity** | 100% wire-protocol & architectural parity with `hosteday_python`, `hosteday_flutter`, and `hosteday_kotlin` |

### Official Links
- **npm Registry:** <https://www.npmjs.com/package/hosteday_js>
- **GitHub Repository:** <https://github.com/mustafa3max/hosteday-js>
- **GitHub Releases:** <https://github.com/mustafa3max/hosteday-js/releases/tag/v0.1.0>
- **HosteDay SDK Portal:** <https://hosteday.com/sdks/hosteday-js>
- **HosteDay Documentation:** <https://hosteday.com/docs/hosteday-js>
- **HosteDay Control Plane:** <https://dash.hosteday.com>

---

## 2. Installation & `npx hosteday-setup` CLI

### Package Installation
```bash
# npm
npm install hosteday_js

# pnpm
pnpm add hosteday_js

# yarn
yarn add hosteday_js

# bun
bun add hosteday_js
```

### Zero-Config Setup CLI (`npx hosteday-setup`)
`hosteday_js` ships with a zero-dependency CLI (`bin/hosteday-setup.js`) that connects to the HosteDay Control Plane (`GET https://dash.hosteday.com/api/cli/manifest?project=<slug>` with `Authorization: Bearer <setup_token>`) and writes either `hosteday_config.json` or `.env` with POSIX `0600` permissions.

```bash
# Generate hosteday_config.json (default format)
npx hosteday-setup --project my-app --token "<setup_token>" --output hosteday_config.json

# Generate .env file with HOSTEDAY_* variables
npx hosteday-setup --project my-app --token "<setup_token>" --format env --output .env

# Generate .env file with Vite or Next.js prefix
npx hosteday-setup --project my-app --token "<setup_token>" --format env --prefix VITE_HOSTEDAY_ --output .env.local
```

#### CLI Options & Environment Fallbacks

| Flag | Default | Env Var Fallback | Description |
| :--- | :--- | :--- | :--- |
| `--project <slug>` | `""` | `HOSTEDAY_PROJECT` | HosteDay project slug (required) |
| `--token <token>` | `""` | `HOSTEDAY_SETUP_TOKEN` | Control Plane setup token (required) |
| `--format <json\|env>` | `json` | — | Output format: `json` or `env` |
| `--output <path>` | `hosteday_config.json` (json) or `.env` (env) | — | Destination file path (created with mode `0600`) |
| `--prefix <prefix>` | `HOSTEDAY_` | — | Environment variable prefix when `--format env` |
| `--control-plane-url <url>` | `https://dash.hosteday.com` | — | Override Control Plane base URL |
| `-h`, `--help` | — | — | Display CLI help |

> **Security & `.gitignore` Hygiene:** Never commit `hosteday_config.json`, `firebase-config.json`, `.hosteday_session.json`, `.hosteday_web_session.json`, `.env`, `.env.*`, or `*.tgz` to Git. Never expose `project_api_key` in untrusted public frontends when a BFF/server proxy is required.

---

## 3. Architecture & Complete Public API Reference (All 44 Runtime Exports)

### Complete Export Inventory (`src/index.ts`)

| Module | Exported Runtime Symbols |
| :--- | :--- |
| **Core & Facade** | `SDK_VERSION`, `Hosteday`, `HostedayClient` |
| **Configuration & URLs** | `HostedayConfig`, `HostedayOptionKeys`, `HostedayUrlResolver`, `HostedayStaticPages` |
| **HTTP & CRUD** | `HostedayHttpClient`, `QueryBuilder`, `FILTERS_QUERY_KEY`, `MAX_FILTERS`, `MAX_FILTER_VALUES`, `HostedayPage`, `HostedayResponseReader` |
| **Authentication & Storage** | `HostedayAuth`, `HostedayUser`, `HostedaySession`, `HostedayAuthStorageKeys`, `MemoryHostedayAuthStorage`, `LocalStorageHostedayAuthStorage`, `JsonFileHostedayAuthStorage`, `StaticHostedayTokenProvider`, `HostedayAuthTokenProvider`, `HostedayCombinedTokenProvider` |
| **Realtime (Pusher v7 / Reverb)** | `RealtimeConnectionState`, `HostedayChannelType`, `normalizeChannelName`, `inferChannelType`, `HostedayRealtimeEvent`, `HostedayChannelAuthorizationDelegate`, `ChannelSubscription`, `HostedayChannel`, `PresenceChannel`, `HostedayRealtimeClient` |
| **Push Notifications** | `HostedayNotificationClient`, `HostedayNotificationResponse` |
| **Background Jobs** | `HostedayJobsClient`, `HostedayJobResponse` |
| **Connectivity, Features & Reactive** | `ObservableState`, `HostedayConnectivity`, `HostedayFeatures` |
| **Exceptions** | `HostedayException`, `HostedayAuthException`, `HostedayRealtimeAuthorizationException` |

---

### 3.1 Initialization & Lifecycle (`Hosteday` Static Facade & `HostedayClient`)

#### `Hosteday` (Static Facade — Single-Project Singleton)
Cannot be instantiated (`new Hosteday()` throws `TypeError`). Implements **in-flight deduplication** (concurrent calls to `initializeApp` share the same `Promise`) and **Atomic Rollback** (if initialization fails, any partially created client is disposed and singleton state is cleared).

- `Hosteday.CONFIG_FILE_PATH` (`"hosteday_config.json"`)
- `Hosteday.initializeApp(options?: HostedayInitializeOptions): Promise<HostedayClient>`
  - Options: `config`, `options`, `configPath`, `firebaseConfigPath`, `useEnv`, `envPrefix`, `env`, `tokenProvider`, `authStorage`, `connectRealtime` (default `true`), `fetch`, `connectivity`, `enableActiveProbe` (default `true`), `webSocketFactory`, `decryptPayload`, `timeoutMs` (default `30000`).
- Static Getters: `isInitialized`, `isInitializing`, `instance`, `client`, `config`, `auth`, `http`, `realtime`, `notifications`, `jobs`, `features`, `connectivity`, `isOnline`.
- Static Methods: `connectRealtime()`, `disconnectRealtime()`, `dispose()`.

#### `HostedayClient` (Composition Root — Multi-Tenant / Isolated Instances)
Use `new HostedayClient(options)` when managing multiple isolated HosteDay projects in the same process (e.g., server backends, workers, AI agents).
- Lifecycle: `await client.initialize()` → restores persisted auth session and starts active connectivity probing.
- Deterministic Disposal (`await client.dispose()`): releases resources in strict order: `connectivity` → `notifications` → `jobs` → `realtime` → `auth` → `http`.
- Derived Properties: `client.host`, `client.apiBaseUrl`, `client.staticPages`, `client.storageUrl(path)`.

---

### 3.2 Configuration & URL Security Policy (`HostedayConfig`, `HostedayOptionKeys`, `HostedayUrlResolver`, `HostedayStaticPages`)

#### Config Loaders
- `new HostedayConfig(init)` — Direct typed constructor (immutable via `Object.freeze`).
- `HostedayConfig.fromOptions(record)` — Parses canonical and legacy option keys.
- `HostedayConfig.fromEnv({ prefix?, env? })` — Automatically checks `HOSTEDAY_*`, `VITE_HOSTEDAY_*`, and `NEXT_PUBLIC_HOSTEDAY_*` unless a specific `prefix` is supplied. Supports `*_FEATURES` as JSON string.
- `await HostedayConfig.fromFile(path = "hosteday_config.json", { overrides?, firebaseConfigPath? })` — Async Node/Bun/Deno loader using dynamic `node:fs/promises` (browser-bundle safe). Automatically discovers and merges sibling `firebase-config.json` or `web/firebase-config.json` (8 Firebase fields: `apiKey`, `appId`, `messagingSenderId`, `projectId`, `authDomain`, `storageBucket`, `measurementId`, `vapidKey`).

#### Canonical Option Keys (`HostedayOptionKeys`) & Env Mapping

| JSON Option Key | Environment Variable (`HOSTEDAY_*` / `VITE_HOSTEDAY_*` / `NEXT_PUBLIC_HOSTEDAY_*`) | Default |
| :--- | :--- | :--- |
| `project_domain` (or `domain`) | `*_PROJECT_DOMAIN` | Required (or `base_url`) |
| `api_base_url` / `base_url` | `*_API_BASE_URL` / `*_BASE_URL` | `https://<project_domain>` |
| `project_api_key` (or `X-Api-Token`) | `*_PROJECT_API_KEY` | `null` |
| `api_token_header` | `*_API_TOKEN_HEADER` | `"X-Api-Token"` |
| `realtime_app_key` | `*_REALTIME_APP_KEY` | `""` |
| `realtime_host` | `*_REALTIME_HOST` | `""` |
| `realtime_scheme` | `*_REALTIME_SCHEME` | `"wss"` |
| `realtime_port` | `*_REALTIME_PORT` | `443` (`wss`) / `80` (`ws`) |
| `realtime_channel` | `*_REALTIME_CHANNEL` | `null` |
| `notifications_enabled` | `*_NOTIFICATIONS_ENABLED` | `true` |
| `default_notification_topic` | `*_DEFAULT_NOTIFICATION_TOPIC` | `null` |
| `register_device_token_path` | `*_REGISTER_DEVICE_TOKEN_PATH` | `"/api/notifications/devices/register"` |
| `unregister_device_token_path` | `*_UNREGISTER_DEVICE_TOKEN_PATH` | `"/api/notifications/devices/unregister"` |
| `send_notification_path` | `*_SEND_NOTIFICATION_PATH` | `"/api/notifications/send"` |
| `registered_devices_path` | `*_REGISTERED_DEVICES_PATH` | `"/api/notifications/devices"` |
| `jobs_enabled` / `background_jobs_enabled` | `*_JOBS_ENABLED` | `true` |
| `jobs_path` | `*_JOBS_PATH` | `"/api/jobs"` |
| `firebase_api_key` / `fcm_api_key` | `*_FIREBASE_API_KEY` | `null` |
| `firebase_app_id` / `fcm_app_id` | `*_FIREBASE_APP_ID` | `null` |
| `firebase_messaging_sender_id` / `fcm_sender_id` | `*_FIREBASE_MESSAGING_SENDER_ID` | `null` |
| `firebase_project_id` / `fcm_project_id` | `*_FIREBASE_PROJECT_ID` | `null` |
| `firebase_vapid_key` / `fcm_vapid_key` / `web_push_vapid_key` | `*_FIREBASE_VAPID_KEY` | `null` |
| `firebase_auth_domain` | `*_FIREBASE_AUTH_DOMAIN` | `null` |
| `firebase_storage_bucket` | `*_FIREBASE_STORAGE_BUCKET` | `null` |
| `firebase_measurement_id` | `*_FIREBASE_MEASUREMENT_ID` | `null` |
| `features` | `*_FEATURES` (JSON string) | Default all enabled |

#### `HostedayUrlResolver` & `HostedayStaticPages`
- **Clean Paths & `/api` Deduplication:** `"notes"`, `"/notes"`, and `"/api/notes"` all resolve to `https://<project_domain>/api/notes`.
- **Origin Lock:** Rejects any absolute URL whose scheme/host/port does not exactly match `apiBaseUrl` (prevents `Authorization` / `X-Api-Token` leakage).
- **Path Traversal & Fragment Guard:** Rejects `.`, `..`, `\`, `%2e%2e`, `%2f`, `%5c`, and `#fragments`.
- **Static Pages (`HostedayStaticPages`):** Supports Proxy indexing `client.staticPages["privacy"]`, `client.staticPages.terms`, and `client.staticPages.get("privacy")` → `https://<host>/privacy`.
- **Public Storage Media:** `client.storageUrl("avatars/u1.png")` → `https://<host>/storage/avatars/u1.png` (preserves external `http(s)://` URLs).
- **WebSocket Normalization:** `normalizeRealtimeHost("ws3.hosteday.com")` → `"ws.hosteday.com"`; `resolveRealtimePort({ scheme: "wss", host: "*.hosteday.com", port: 8080 })` → `443`.

---

### 3.3 Semantic CRUD Engine, `QueryBuilder` & `HostedayPage<T>`

#### Five Semantic CRUD Methods on `HostedayClient`
1. `index<T>(path, options?): Promise<HostedayPage<T>>`
   - Options: `{ page, perPage, search, filters, relationField, relationValue, queryParameters, withAuth = false, headers, timeoutMs }`.
   - Automatically supports both **paginated Laravel envelopes** (`{ success: true, data: { data: [...], current_page, per_page, total, last_page, ... } }`) and **flat lists** (`{ success: true, data: [...] }`).
2. `show<T>(path, id, options?): Promise<T>`
   - Unwraps `{ success: true, data: {...} }` directly into `T`.
3. `create<T>(path, body, options?): Promise<T>`
   - Sends `POST` (`withAuth = true` by default) and automatically unwraps `{ success: true, data: {...} }` into `T`.
4. `update<T>(path, id, body, options?): Promise<T>`
   - Sends `PATCH` (`partial = true`, `withAuth = true` by default) with **automatic fallback to `PUT` on HTTP `404` or `405`**, and unwraps the record directly into `T`.
5. `delete(path, id?, options?): Promise<Record<string, unknown> & { deleted: boolean }>`
   - Sends `DELETE` (`withAuth = true` by default) and always normalizes the response to include `{ deleted: true, ... }`.

#### Low-Level HTTP Methods (for Custom Endpoints)
- `client.get(path, options?)` (`withAuth = false`)
- `client.post(path, options?)` (`withAuth = true`)
- `client.put(path, options?)` (`withAuth = true`)
- `client.patch(path, options?)` (`withAuth = true`)
- `client.request({ method, path, id, body, queryParameters, withAuth, headers, timeoutMs })`

#### `QueryBuilder` Rules & Limits
- `FILTERS_QUERY_KEY = "filters"`
- `MAX_FILTERS = 20` (throws if exceeded)
- `MAX_FILTER_VALUES = 100` per filter (throws if exceeded)
- Filter keys must match `/^[a-zA-Z0-9_]+$/`
- Encodes scalars as `filters[in_stock]=true` and arrays as `filters[status][]=active&filters[status][]=featured`.
- Requires `relationField` and `relationValue` to be supplied together.

#### `HostedayPage<T>`
Properties: `items`, `currentPage`, `perPage`, `nextPageUrl`, `previousPageUrl`, `fromIndex`, `toIndex`, `total`, `lastPage`, `hasNextPage`, `hasPreviousPage`, and `mapItems<U>(fn)`.

---

### 3.4 Authentication & Session Lifecycle (`HostedayAuth`)

#### Platform-Owned Fixed Auth Routes (Not Overridable)

| Operation | Method & Path | `HostedayAuth` Method |
| :--- | :--- | :--- |
| Sign In | `POST /api/auth/login` | `signInWithEmailAndPassword({ email, password })` → `HostedayUserCredential` |
| Sign Up | `POST /api/auth/register` | `createUserWithEmailAndPassword({ email, password, additionalData? })` → `HostedayUserCredential` |
| Sign Out | `POST /api/logout` | `signOut()` — **always clears local session even if server fails** |
| Reload User | `GET /api/user` | `reload()` → `HostedayUser` |
| Update Profile | `PUT /api/user` | `updateProfile({ name })` → `HostedayUser` |
| Update Avatar | `POST /api/user/avatar` | `updateAvatar({ data: Uint8Array \| ArrayBuffer, extension: "jpg"\|"jpeg"\|"png"\|"webp" })` → `HostedayUser` |
| Delete Account | `DELETE /api/user` | `deleteUser()` |
| Forgot Password | `POST /api/auth/forgot-password` | `sendPasswordResetEmail({ email, additionalData? })` |
| Current User Reset | `POST /api/user/password-reset-email` | `sendCurrentUserPasswordResetEmail()` |
| Email Verification | `POST /api/email/verification-notification` | `sendEmailVerification()` |

#### Storage Backends (`HostedayAuthStorage`)
- `MemoryHostedayAuthStorage` — Universal / tests / ephemeral serverless.
- `LocalStorageHostedayAuthStorage` — Browsers / SPAs (accepts optional `{ storage, prefix }`).
- `JsonFileHostedayAuthStorage` — Node.js / Bun / Deno CLI & desktop apps (writes JSON with `0600` permissions via dynamic `node:fs/promises`).

#### Reactive Auth Streams & Callbacks (Immediate Replay)
- Async iterators: `authStateChanges()`, `idTokenChanges()`, `userChanges()`.
- Callback subscriptions (return unsubscribe `() => void`): `onAuthStateChanged(cb)`, `onIdTokenChanged(cb)`, `onUserChanged(cb)`.
- Automatic lifecycle hooks wired by `HostedayClient`:
  - `onSessionActivated`: re-syncs existing device token & connects realtime if enabled.
  - `onBeforeSignOut`: unlinks device token (`action: "unlink"`, `logoutOnly: true`, non-blocking).
  - `onSessionCleared`: disconnects realtime cleanly.

---

### 3.5 Realtime WebSockets Engine (`HostedayRealtimeClient`)

- **Protocol:** Pusher v7 / Laravel Reverb (`?protocol=7&client=hosteday-js&version=0.1.0&flash=false`).
- **Heartbeat:** Sends `pusher:ping` after `120_000ms` idle (or server `activity_timeout * 1000` if lower), waits `30_000ms` for `pusher:pong`, reconnects automatically on timeout.
- **Auto-Reconnect & Auto-Resubscribe:** Exponential backoff (`1s` → `2s` → `4s` ... max `30s`); automatically re-authorizes and resubscribes all active channels on `pusher:connection_established`.
- **Dynamic Channel Authorization (`HostedayChannelAuthorizationDelegate`):** Sends `POST /api/broadcasting/auth-manual` as `application/x-www-form-urlencoded` (`socket_id`, `channel_name`) with `X-Api-Token` and `Authorization: Bearer <token>`.
- **Channel Types (`HostedayChannelType`):**
  - `public` (`subscribePublic`, `listenPublic`)
  - `private-` (`subscribePrivate`, `listenPrivate`)
  - `presence-` (`subscribePresence`, `listenPresence`, `listenPresenceMembersList` with immediate snapshot replay if already subscribed, `listenPresenceMemberAdded`, `listenPresenceMemberRemoved`, `room.members`, `room.membersCount`)
  - `private-encrypted-` (`subscribePrivateEncrypted`, `listenPrivateEncrypted`, pluggable `decryptPayload` hook)
- **Laravel Event Matching:** Leading-dot events (`.NotificationReceived`) automatically match listeners bound to either `.NotificationReceived` or `NotificationReceived`.
- **Client Whispers:** `await channel.whisper("typing", { user: "u1" })` auto-prefixes `client-` on subscribed private/presence channels.
- **REST Event Publishing (`HostedayClient`):** `publishPublicEvent`, `publishPrivateEvent`, `publishPresenceEvent` (always sends both `data` and `payload` keys for full Laravel compatibility).

---

### 3.6 Push Notifications (`HostedayNotificationClient`)

- `syncDeviceToken({ token, accessToken?, deviceType?, deviceId?, deviceName?, endpoint? })` (alias of `registerDeviceToken`) — Posts to `/api/notifications/devices/register` with **automatic HTTP `404` fallback to `/api/device-tokens`**.
- `unregisterDeviceToken({ token, deviceId?, action = "unlink", logoutOnly?, accessToken?, endpoint? })` — Posts to `/api/notifications/devices/unregister` with **automatic HTTP `404` fallback to `/api/device-tokens`**.
- `getRegisteredDevices()` → `Promise<Record<string, unknown>[]>`
- `sendNotification({ title, body, recipientUserId?, recipientToken?, topic?, data?, provider? })` → `Promise<HostedayNotificationResponse>` (`success`, `messageId`, `error`, `data`, `raw`).
- Topics & Streams: `subscribeToTopic(topic)`, `unsubscribeFromTopic(topic)`, `subscribedTopics`, `currentToken`, `onTokenChanged()`, `subscribeTokenChanged(cb)`.

---

### 3.7 Background Jobs, Connectivity & Plan Features

#### `HostedayJobsClient`
- `dispatch({ name, payload?, delaySeconds?, withAuth = true })` → `Promise<HostedayJobResponse>` (`jobId`, `status`, `success`, `message`, `payload`, `data`, `raw`).
- `getStatus(jobId, { withAuth = true }?)` → `Promise<HostedayJobResponse>`.
- `listJobs({ page?, perPage?, status?, withAuth = true }?)` → `Promise<Record<string, unknown>>`.

#### `HostedayConnectivity`
- Hybrid monitoring: active probe every `4_000ms` (`3_000ms` timeout, `HEAD` then `GET` against `config.baseUrl` with fallback to `https://hosteday.com` for non-local URLs) + passive hooks from `HostedayHttpClient`.
- API: `isConnected`, `checkNow()`, `onStatusChange()`, `subscribe(cb)`, `reportSuccess()`, `reportFailure()`, `updateStatus(bool)`.

#### `HostedayFeatures`
- Plan entitlements: `isNotificationsEnabled` (`push_notifications`), `isRealtimeEnabled` (`realtime_websockets`), `isDatabaseEnabled` (`database_management`), `isEnabled(key, defaultValue = true)`, `HostedayFeatures.fromRecord(record)`.

---

### 3.8 Unified Exception Hierarchy

- **`HostedayException`**
  - Properties: `message`, `statusCode`, `validationErrors`, `response`, `error`.
  - Getters: `hasValidationErrors`, `isValidationError` (`422`), `isUnauthenticated` (`401`), `isForbidden` (`403`), `isNotFound` (`404`), `isServerError` (`>=500`), `firstValidationError`, `displayMessage`.
  - Methods: `firstErrorFor(field)`, `HostedayException.fromResponse(response, { statusCode })`.
- **`HostedayAuthException extends HostedayException`**
  - Additional property: `code` (e.g. `invalid-credentials`, `invalid-email`, `wrong-password`, `validation-failed`, `email-already-in-use`, `permission-denied`, `no-current-user`, `invalid-avatar-extension`).
- **`HostedayRealtimeAuthorizationException extends HostedayException`**
  - Thrown when `/api/broadcasting/auth-manual` fails or returns malformed credentials.

---

## 4. Copy-Paste Ready TypeScript / JavaScript Examples

### 4.1 Browser (React / Vite) Initialization & Auth
```ts
import {
  Hosteday,
  HostedayConfig,
  HostedayAuthException,
  LocalStorageHostedayAuthStorage,
} from "hosteday_js";

await Hosteday.initializeApp({
  config: HostedayConfig.fromEnv({ env: import.meta.env }),
  authStorage: new LocalStorageHostedayAuthStorage({ prefix: "myapp:" }),
});

const unsubscribe = Hosteday.auth.onUserChanged((user) => {
  console.log("Active user:", user ? user.displayName : "Guest");
});

try {
  const cred = await Hosteday.auth.signInWithEmailAndPassword({
    email: "user@example.com",
    password: "StrongPassword!123",
  });
  console.log("Signed in:", cred.user.id, "Verified:", cred.user.isEmailVerified);

  await Hosteday.auth.updateProfile({ name: "Mustafa" });
  await Hosteday.auth.sendEmailVerification();
} catch (err) {
  if (err instanceof HostedayAuthException) {
    console.error(`Auth error [${err.code}]: ${err.displayMessage}`);
  }
}

unsubscribe();
```

### 4.2 Node.js Initialization (Zero-Config File & Multi-Tenant `HostedayClient`)
```ts
import {
  Hosteday,
  HostedayClient,
  HostedayConfig,
  JsonFileHostedayAuthStorage,
} from "hosteday_js";

// Single-project singleton from hosteday_config.json (auto-merges firebase-config.json)
await Hosteday.initializeApp({
  configPath: "hosteday_config.json",
  authStorage: new JsonFileHostedayAuthStorage(".hosteday_session.json"),
});

// Multi-tenant isolated client
const tenantClient = new HostedayClient({
  config: HostedayConfig.fromEnv({ prefix: "TENANT_A_" }),
});
await tenantClient.initialize();
const products = await tenantClient.index("products", { page: 1, perPage: 20 });
await tenantClient.dispose();

await Hosteday.dispose();
```

### 4.3 Semantic CRUD, Laravel Filters, Static Pages & Media URLs
```ts
import { Hosteday } from "hosteday_js";

interface Note {
  id: number;
  title: string;
  status: string;
}

// 1. Paginated or flat list (no `/api/` prefix needed)
const page = await Hosteday.client.index<Note>("notes", {
  page: 1,
  perPage: 12,
  search: "release",
  filters: { status: ["active", "pinned"], archived: false },
  relationField: "folder_id",
  relationValue: 5,
  withAuth: true,
});

// 2. Show single record (auto-unwrapped)
const note = await Hosteday.client.show<Note>("notes", page.items[0]!.id, { withAuth: true });

// 3. Create record (auto-unwrapped)
const created = await Hosteday.client.create<Note>("notes", {
  title: "Launch hosteday_js",
  status: "active",
});

// 4. Update record (PATCH with automatic PUT fallback on 404/405)
const updated = await Hosteday.client.update<Note>("notes", created.id, {
  title: "Launched hosteday_js v0.1.0!",
});

// 5. Delete record (always returns { deleted: true, ... })
const deleted = await Hosteday.client.delete("notes", updated.id);
console.log("Deleted:", deleted.deleted);

// 6. Static pages & public storage media
const privacyUrl = Hosteday.client.staticPages["privacy"];
const avatarUrl = Hosteday.client.storageUrl("avatars/u1.png");
```

### 4.4 Realtime Channels, Presence, Whispers & REST Publishing
```ts
import { Hosteday } from "hosteday_js";

// Public channel (matches both `NotificationReceived` and `.NotificationReceived`)
const sub = await Hosteday.realtime.listenPublic({
  channel: "announcements",
  event: "NotificationReceived",
  onEvent: (ev) => console.log("Announcement:", ev.payload),
});

// Presence channel with member tracking & whisper
const room = await Hosteday.realtime.subscribePresence("auction.1");
await Hosteday.realtime.listenPresenceMembersList({
  channel: "auction.1",
  onEvent: () => console.log("Online count:", room.membersCount),
});
await Hosteday.realtime.listenPresenceMemberAdded({
  channel: "auction.1",
  onEvent: (ev) => console.log("Joined:", ev.payload),
});

if (room.isSubscribed) {
  await room.whisper("new-bid", { amount: 1500 });
}

// Publish from server via REST API
await Hosteday.client.publishPresenceEvent({
  channel: "auction.1",
  event: "AuctionBidPlaced",
  payload: { amount: 1500, bidder: "Mustafa" },
});

sub.cancel();
```

### 4.5 Push Notifications, Background Jobs, Connectivity & Features
```ts
import { Hosteday } from "hosteday_js";

// Sync FCM token (auto-falls back to /api/device-tokens on 404)
await Hosteday.notifications.syncDeviceToken({
  token: "<real_fcm_token>",
  deviceType: "web",
  deviceId: "chrome-01",
  deviceName: "Chrome Desktop",
});

const devices = await Hosteday.notifications.getRegisteredDevices();
const pushRes = await Hosteday.notifications.sendNotification({
  title: "Order Shipped",
  body: "Your order #105 is on the way!",
  recipientUserId: "user_42",
  data: { order_id: "105" },
});

// Background jobs
const job = await Hosteday.jobs.dispatch({
  name: "GenerateInvoicePdf",
  payload: { order_id: 105 },
  delaySeconds: 5,
});
const jobStatus = await Hosteday.jobs.getStatus(job.jobId!);
const completedJobs = await Hosteday.jobs.listJobs({ page: 1, perPage: 20, status: "completed" });

// Connectivity & plan feature flags
const isOnline = await Hosteday.connectivity.checkNow();
if (Hosteday.features.isRealtimeEnabled && Hosteday.features.isNotificationsEnabled) {
  console.log("Realtime & push enabled. Online:", isOnline, "Devices:", devices.length, "Push:", pushRes.success, "Job:", jobStatus.status, "History:", completedJobs);
}
```

### 4.6 Deterministic Unit Testing (Vitest + Mock `fetch`, Zero Network)
```ts
import { HostedayClient, HostedayConfig, StaticHostedayTokenProvider } from "hosteday_js";

const mockFetch: typeof fetch = async () =>
  new Response(JSON.stringify({ success: true, data: [{ id: 1, title: "Offline test" }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const client = new HostedayClient({
  config: new HostedayConfig({ projectDomain: "demo.hosteday.com", apiToken: "proj_key" }),
  tokenProvider: new StaticHostedayTokenProvider("user_jwt"),
  fetch: mockFetch,
  enableActiveProbe: false,
});

const page = await client.index("notes");
console.log(page.items); // [{ id: 1, title: "Offline test" }]
await client.dispose();
```
