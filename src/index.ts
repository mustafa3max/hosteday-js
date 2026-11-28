/**
 * Official HosteDay JavaScript / TypeScript SDK (`hosteday_js`).
 *
 * Usage:
 *   import { Hosteday } from "hosteday_js";
 */

export { SDK_VERSION } from "./version.js";

// Facade & Composition Root
export { Hosteday, type HostedayInitializeOptions } from "./hosteday.js";
export {
  HostedayClient,
  type HostedayClientOptions,
  type CrudIndexOptions,
  type CrudShowOptions,
  type CrudCreateOptions,
  type CrudUpdateOptions,
  type CrudDeleteOptions,
  type PublishEventOptions,
} from "./hosteday_client.js";

// Configuration & URL Policy
export {
  HostedayConfig,
  HostedayOptionKeys,
  type HostedayConfigInit,
  type HostedayOptionKey,
} from "./config/index.js";
export {
  HostedayUrlResolver,
  HostedayStaticPages,
  type HostedayUrlResolverOptions,
  type HostedayStaticPagesMap,
} from "./urls/index.js";

// HTTP, QueryBuilder & Pagination
export {
  HostedayHttpClient,
  QueryBuilder,
  FILTERS_QUERY_KEY,
  MAX_FILTERS,
  MAX_FILTER_VALUES,
  HostedayPage,
  HostedayResponseReader,
  type FetchLike,
  type HostedayHttpClientOptions,
  type HttpGetOptions,
  type HttpPostOptions,
  type HttpMutationOptions,
  type HttpRequestOptions,
  type BuildResourceQueryOptions,
  type HostedayPageInit,
} from "./http/index.js";

// Authentication & Storage
export {
  HostedayAuth,
  HostedayUser,
  HostedaySession,
  HostedayAuthStorageKeys,
  MemoryHostedayAuthStorage,
  LocalStorageHostedayAuthStorage,
  JsonFileHostedayAuthStorage,
  StaticHostedayTokenProvider,
  HostedayAuthTokenProvider,
  HostedayCombinedTokenProvider,
  type HostedayAuthOptions,
  type HostedayUserCredential,
  type HostedayUserInit,
  type HostedaySessionInit,
  type HostedayAuthStorage,
  type WebStorageLike,
  type HostedayTokenProvider,
} from "./auth/index.js";

// Realtime (Pusher v7 / Laravel Reverb)
export {
  RealtimeConnectionState,
  HostedayChannelType,
  normalizeChannelName,
  inferChannelType,
  HostedayRealtimeEvent,
  HostedayChannelAuthorizationDelegate,
  ChannelSubscription,
  HostedayChannel,
  PresenceChannel,
  HostedayRealtimeClient,
  type HostedayRealtimeEventInit,
  type ChannelAuthData,
  type HeadersBuilder,
  type HostedayChannelAuthorizationDelegateOptions,
  type RealtimeEventHandler,
  type EncryptedPayloadDecryptor,
  type RealtimeChannelSender,
  type HostedayRealtimeCallback,
  type WebSocketLike,
  type WebSocketFactory,
  type HostedayRealtimeClientOptions,
} from "./realtime/index.js";

// Push Notifications
export {
  HostedayNotificationClient,
  HostedayNotificationResponse,
  type HostedayNotificationClientOptions,
  type HostedayNotificationResponseInit,
  type SyncDeviceTokenOptions,
  type UnregisterDeviceTokenOptions,
  type SendNotificationOptions,
} from "./notifications/index.js";

// Background Jobs
export {
  HostedayJobsClient,
  HostedayJobResponse,
  type HostedayJobsClientOptions,
  type HostedayJobResponseInit,
  type DispatchJobOptions,
  type ListJobsOptions,
} from "./jobs/index.js";

// Connectivity, Features & Reactive State
export {
  ObservableState,
  HostedayConnectivity,
  type ObservableStateOptions,
  type StateListener,
  type HostedayConnectivityOptions,
} from "./connectivity/index.js";
export { HostedayFeatures } from "./features/index.js";

// Exceptions
export {
  HostedayException,
  HostedayAuthException,
  HostedayRealtimeAuthorizationException,
  type HostedayExceptionOptions,
  type HostedayAuthExceptionOptions,
} from "./exceptions/index.js";
