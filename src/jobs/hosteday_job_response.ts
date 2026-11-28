/**
 * Typed response model for HosteDay background jobs.
 */

export interface HostedayJobResponseInit {
  raw: Record<string, unknown>;
  jobId?: string | null;
  status?: string | null;
  success?: boolean;
  message?: string | null;
  payload?: Record<string, unknown> | null;
  data?: unknown;
}

export class HostedayJobResponse {
  public readonly raw: Readonly<Record<string, unknown>>;
  public readonly jobId: string | null;
  public readonly status: string | null;
  public readonly success: boolean;
  public readonly message: string | null;
  public readonly payload: Record<string, unknown> | null;
  public readonly data: unknown;

  constructor(init: HostedayJobResponseInit) {
    this.raw = Object.freeze({ ...init.raw });
    this.jobId = init.jobId ?? null;
    this.status = init.status ?? null;
    this.success = init.success ?? true;
    this.message = init.message ?? null;
    this.payload = init.payload ? { ...init.payload } : null;
    this.data = init.data ?? null;
    Object.freeze(this);
  }

  static fromJSON(payload: Record<string, unknown>): HostedayJobResponse {
    const rawStatus = payload["status"];
    const statusStr = rawStatus !== null && rawStatus !== undefined ? String(rawStatus) : null;
    const isSuccess =
      payload["success"] === true || (statusStr !== null && statusStr !== "failed");

    const rawPayload = payload["payload"];
    const payloadDict =
      rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload)
        ? { ...(rawPayload as Record<string, unknown>) }
        : null;

    const rawId = payload["job_id"] ?? payload["id"] ?? payload["jobId"] ?? null;
    const rawMessage = payload["message"];

    return new HostedayJobResponse({
      raw: payload,
      jobId: rawId !== null && rawId !== undefined ? String(rawId) : null,
      status: statusStr,
      success: isSuccess,
      message: rawMessage !== null && rawMessage !== undefined ? String(rawMessage) : null,
      payload: payloadDict,
      data: payload["data"],
    });
  }

  toJSON(): Record<string, unknown> {
    return { ...this.raw };
  }
}
