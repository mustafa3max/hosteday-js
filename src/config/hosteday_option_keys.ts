/**
 * Official and legacy option key constants accepted when initializing HosteDay.
 *
 * Authentication and user API paths are owned by HosteDay and are intentionally
 * not configurable from initialization options.
 */
export const HostedayOptionKeys = Object.freeze({
  PROJECT_DOMAIN: "project_domain",
  API_BASE_URL: "api_base_url",
  BASE_URL: "base_url",

  PROJECT_API_KEY: "project_api_key",
  API_TOKEN_HEADER: "api_token_header",
  LEGACY_API_TOKEN: "X-Api-Token",

  REALTIME_APP_KEY: "realtime_app_key",
  REALTIME_HOST: "realtime_host",
  REALTIME_SCHEME: "realtime_scheme",
  REALTIME_PORT: "realtime_port",
  REALTIME_CHANNEL: "realtime_channel",

  BROADCASTING_AUTH_PATH: "broadcasting_auth_path",
  PUBLIC_EVENTS_PATH: "public_events_path",
  PRIVATE_EVENTS_PATH: "private_events_path",
  PRESENCE_EVENTS_PATH: "presence_events_path",

  NOTIFICATIONS_ENABLED: "notifications_enabled",
  SEND_NOTIFICATION_PATH: "send_notification_path",
  REGISTER_DEVICE_TOKEN_PATH: "register_device_token_path",
  UNREGISTER_DEVICE_TOKEN_PATH: "unregister_device_token_path",
  REGISTERED_DEVICES_PATH: "registered_devices_path",
  DEFAULT_NOTIFICATION_TOPIC: "default_notification_topic",

  FIREBASE_API_KEY: "firebase_api_key",
  FCM_API_KEY: "fcm_api_key",
  FIREBASE_APP_ID: "firebase_app_id",
  FCM_APP_ID: "fcm_app_id",
  FIREBASE_MESSAGING_SENDER_ID: "firebase_messaging_sender_id",
  FCM_SENDER_ID: "fcm_sender_id",
  FIREBASE_PROJECT_ID: "firebase_project_id",
  FCM_PROJECT_ID: "fcm_project_id",
  FIREBASE_VAPID_KEY: "firebase_vapid_key",
  FCM_VAPID_KEY: "fcm_vapid_key",
  WEB_PUSH_VAPID_KEY: "web_push_vapid_key",
  FIREBASE_AUTH_DOMAIN: "firebase_auth_domain",
  FIREBASE_STORAGE_BUCKET: "firebase_storage_bucket",
  FIREBASE_MEASUREMENT_ID: "firebase_measurement_id",

  JOBS_ENABLED: "jobs_enabled",
  BACKGROUND_JOBS_ENABLED: "background_jobs_enabled",
  JOBS_PATH: "jobs_path",

  SEARCH: "search",
  RELATION_FIELD: "relation_field",
  RELATION_VALUE: "relation_value",
} as const);

export type HostedayOptionKey = (typeof HostedayOptionKeys)[keyof typeof HostedayOptionKeys];
