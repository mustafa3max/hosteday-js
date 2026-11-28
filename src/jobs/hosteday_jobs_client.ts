/**
 * Smart background jobs client for HosteDay.
 */

import type { HostedayTokenProvider } from "../auth/hosteday_token_provider.js";
import type { HostedayConfig } from "../config/hosteday_config.js";
import { HostedayException } from "../exceptions/index.js";
import type { HostedayHttpClient } from "../http/hosteday_http_client.js";
import { HostedayJobResponse } from "./hosteday_job_response.js";

export interface HostedayJobsClientOptions {
  config: HostedayConfig;
  http: HostedayHttpClient;
  tokenProvider?: HostedayTokenProvider | null;
}

export interface DispatchJobOptions {
  name: string;
  payload?: Record<string, unknown> | null;
  delaySeconds?: number | null;
  withAuth?: boolean;
}

export interface ListJobsOptions {
  page?: number | null;
  perPage?: number | null;
  status?: string | null;
  withAuth?: boolean;
}

export class HostedayJobsClient {
  public readonly config: HostedayConfig;
  public readonly http: HostedayHttpClient;
  public readonly tokenProvider: HostedayTokenProvider | null;
  private _disposed = false;

  constructor(options: HostedayJobsClientOptions) {
    this.config = options.config;
    this.http = options.http;
    this.tokenProvider = options.tokenProvider ?? null;
  }

  get isEnabled(): boolean {
    return this.config.jobsEnabled;
  }

  async dispatch(options: DispatchJobOptions): Promise<HostedayJobResponse> {
    this.ensureNotDisposed();
    const cleanName = options.name.trim();
    if (!cleanName) {
      throw new HostedayException("A valid job name is required.");
    }

    const body: Record<string, unknown> = { job: cleanName };
    if (options.payload !== undefined && options.payload !== null) {
      body["payload"] = { ...options.payload };
    }
    if (options.delaySeconds !== undefined && options.delaySeconds !== null) {
      body["delay_seconds"] = options.delaySeconds;
    }

    const response = await this.http.post(this.config.jobsPath, {
      body,
      withAuth: options.withAuth ?? true,
    });
    return HostedayJobResponse.fromJSON(response);
  }

  async getStatus(
    jobId: string,
    options: { withAuth?: boolean } = {},
  ): Promise<HostedayJobResponse> {
    this.ensureNotDisposed();
    const cleanId = jobId.trim();
    if (!cleanId) {
      throw new HostedayException("A valid job ID is required.");
    }

    const response = await this.http.get(this.config.jobsPath, {
      id: cleanId,
      withAuth: options.withAuth ?? true,
    });
    return HostedayJobResponse.fromJSON(response);
  }

  async listJobs(options: ListJobsOptions = {}): Promise<Record<string, unknown>> {
    this.ensureNotDisposed();
    const queryParameters: Record<string, unknown> = {};
    if (options.page !== undefined && options.page !== null) {
      queryParameters["page"] = options.page;
    }
    if (options.perPage !== undefined && options.perPage !== null) {
      queryParameters["per_page"] = options.perPage;
    }
    if (options.status && options.status.trim()) {
      queryParameters["status"] = options.status.trim();
    }

    return this.http.get(this.config.jobsPath, {
      queryParameters: Object.keys(queryParameters).length > 0 ? queryParameters : null,
      withAuth: options.withAuth ?? true,
    });
  }

  async dispose(): Promise<void> {
    this._disposed = true;
  }

  private ensureNotDisposed(): void {
    if (this._disposed) {
      throw new HostedayException("HostedayJobsClient is disposed.");
    }
  }
}
