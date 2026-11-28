/**
 * Typed response model for HosteDay push notifications.
 */

export interface HostedayNotificationResponseInit {
  success: boolean;
  messageId?: string | null;
  error?: string | null;
  data?: Record<string, unknown> | null;
  raw?: Record<string, unknown>;
}

export class HostedayNotificationResponse {
  public readonly success: boolean;
  public readonly messageId: string | null;
  public readonly error: string | null;
  public readonly data: Record<string, unknown> | null;
  public readonly raw: Readonly<Record<string, unknown>>;

  constructor(init: HostedayNotificationResponseInit) {
    this.success = init.success;
    this.messageId = init.messageId ?? null;
    this.error = init.error ?? null;
    this.data = init.data ? { ...init.data } : null;
    this.raw = Object.freeze(
      init.raw
        ? { ...init.raw }
        : {
            success: this.success,
            ...(this.messageId !== null ? { message_id: this.messageId } : {}),
            ...(this.error !== null ? { error: this.error } : {}),
            ...(this.data !== null ? { data: this.data } : {}),
          },
    );
    Object.freeze(this);
  }

  static fromJSON(payload: Record<string, unknown>): HostedayNotificationResponse {
    const success = payload["success"] === true;
    const rawData = payload["data"];
    const dataDict =
      rawData && typeof rawData === "object" && !Array.isArray(rawData)
        ? { ...(rawData as Record<string, unknown>) }
        : null;

    const rawMsgId =
      payload["message_id"] ??
      payload["messageId"] ??
      dataDict?.["message_id"] ??
      dataDict?.["messageId"] ??
      null;

    let rawError = payload["error"];
    if ((rawError === null || rawError === undefined) && !success) {
      rawError = payload["message"] ?? "Notification dispatch failed.";
    }

    return new HostedayNotificationResponse({
      success,
      messageId: rawMsgId !== null && rawMsgId !== undefined ? String(rawMsgId) : null,
      error: rawError !== null && rawError !== undefined ? String(rawError) : null,
      data: dataDict,
      raw: payload,
    });
  }

  toJSON(): Record<string, unknown> {
    return { ...this.raw };
  }
}
