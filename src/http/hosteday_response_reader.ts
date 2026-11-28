/**
 * Strict HosteDay JSON envelope validator and generic `HostedayPage<T>` model.
 */

import { HostedayException } from "../exceptions/index.js";

export interface HostedayPageInit<T> {
  items: T[];
  currentPage: number;
  perPage: number;
  nextPageUrl?: string | null;
  previousPageUrl?: string | null;
  fromIndex?: number | null;
  toIndex?: number | null;
  total?: number | null;
  lastPage?: number | null;
}

export class HostedayPage<T = Record<string, unknown>> {
  public readonly items: T[];
  public readonly currentPage: number;
  public readonly perPage: number;
  public readonly nextPageUrl: string | null;
  public readonly previousPageUrl: string | null;
  public readonly fromIndex: number | null;
  public readonly toIndex: number | null;
  public readonly total: number | null;
  public readonly lastPage: number | null;

  constructor(init: HostedayPageInit<T>) {
    this.items = [...init.items];
    this.currentPage = init.currentPage;
    this.perPage = init.perPage;
    this.nextPageUrl = init.nextPageUrl ?? null;
    this.previousPageUrl = init.previousPageUrl ?? null;
    this.fromIndex = init.fromIndex ?? null;
    this.toIndex = init.toIndex ?? null;
    this.total = init.total ?? null;
    this.lastPage = init.lastPage ?? null;
    Object.freeze(this);
  }

  get hasNextPage(): boolean {
    return this.nextPageUrl !== null;
  }

  get hasPreviousPage(): boolean {
    return this.previousPageUrl !== null;
  }

  mapItems<U>(transform: (item: T) => U): HostedayPage<U> {
    return new HostedayPage<U>({
      items: this.items.map(transform),
      currentPage: this.currentPage,
      perPage: this.perPage,
      nextPageUrl: this.nextPageUrl,
      previousPageUrl: this.previousPageUrl,
      fromIndex: this.fromIndex,
      toIndex: this.toIndex,
      total: this.total,
      lastPage: this.lastPage,
    });
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class HostedayResponseReader {
  /**
   * Reads and validates either a paginated or flat-list `index` response:
   * - Flat list: `{ success: true, data: [...] }`
   * - Paginated: `{ success: true, data: { data: [...], current_page: 1, per_page: 15, ... } }`
   */
  static index<T = Record<string, unknown>>(
    response: Record<string, unknown>,
  ): HostedayPage<T> {
    const success = response["success"];
    if (success === false) {
      HostedayResponseReader.fail(response, "index operation failed");
    }
    if ("success" in response && success !== true) {
      HostedayResponseReader.fail(response, "index.success must be true");
    }

    const rawData = response["data"];

    // 1) Direct unpaginated list: { success: true, data: [...] }
    if (Array.isArray(rawData)) {
      if (rawData.some((item) => !isPlainObject(item))) {
        HostedayResponseReader.fail(response, "index.data must be a list of objects");
      }
      const items = rawData.map((item) => ({ ...(item as Record<string, unknown>) }) as T);
      const count = items.length;
      return new HostedayPage<T>({
        items,
        currentPage: 1,
        perPage: Math.max(count, 1),
        fromIndex: count > 0 ? 1 : 0,
        toIndex: count,
        total: count,
        lastPage: 1,
      });
    }

    // 2) Paginated envelope: { success: true, data: { data: [...], current_page: 1, ... } }
    if (!isPlainObject(rawData)) {
      HostedayResponseReader.fail(response, "index.data must be an object or a list of objects");
    }

    const data = rawData;
    const rawItems = data["data"];
    if (!Array.isArray(rawItems) || rawItems.some((item) => !isPlainObject(item))) {
      HostedayResponseReader.fail(response, "index.data.data must be a list of objects");
    }

    for (const key of ["current_page", "per_page"] as const) {
      const val = data[key];
      if (typeof val !== "number" || !Number.isInteger(val) || val < 1) {
        HostedayResponseReader.fail(response, `index.data.${key} must be a positive integer`);
      }
    }

    for (const key of ["from", "to", "total", "last_page"] as const) {
      const val = data[key];
      if (
        val !== null &&
        val !== undefined &&
        (typeof val !== "number" || !Number.isInteger(val) || val < 0)
      ) {
        HostedayResponseReader.fail(response, `index.data.${key} must be an integer or null`);
      }
    }

    for (const key of ["next_page_url", "prev_page_url"] as const) {
      const val = data[key];
      if (
        val !== null &&
        val !== undefined &&
        (typeof val !== "string" || !val.trim())
      ) {
        HostedayResponseReader.fail(
          response,
          `index.data.${key} must be a non-empty string or null`,
        );
      }
    }

    const items = rawItems.map((item) => ({ ...(item as Record<string, unknown>) }) as T);
    return new HostedayPage<T>({
      items,
      currentPage: data["current_page"] as number,
      perPage: data["per_page"] as number,
      nextPageUrl: (data["next_page_url"] as string | null | undefined) ?? null,
      previousPageUrl: (data["prev_page_url"] as string | null | undefined) ?? null,
      fromIndex: (data["from"] as number | null | undefined) ?? null,
      toIndex: (data["to"] as number | null | undefined) ?? null,
      total: (data["total"] as number | null | undefined) ?? null,
      lastPage: (data["last_page"] as number | null | undefined) ?? null,
    });
  }

  /** Reads and strictly validates a single-record `show` response. */
  static show<T = Record<string, unknown>>(response: Record<string, unknown>): T {
    const data = HostedayResponseReader.extractData(response, "show");
    return { ...data } as T;
  }

  /** Unwraps `{ success: true, data: {...} }` to the record object, or returns clean object as-is. */
  static unwrapRecord<T = Record<string, unknown>>(response: Record<string, unknown>): T {
    if (response["success"] === false) {
      HostedayResponseReader.fail(response, "record operation failed");
    }
    const data = response["data"];
    if (isPlainObject(data)) {
      return { ...data } as T;
    }
    return { ...response } as T;
  }

  /** Unwraps a delete response and ensures `{ deleted: true, ... }`. */
  static unwrapDelete(response: Record<string, unknown>): Record<string, unknown> & {
    deleted: boolean;
  } {
    if (response["success"] === false) {
      HostedayResponseReader.fail(response, "delete operation failed");
    }
    const data = response["data"];
    if (isPlainObject(data)) {
      return { deleted: true, ...data };
    }
    if (Object.keys(response).length === 0) {
      return { deleted: true };
    }
    return { deleted: true, ...response };
  }

  private static extractData(
    response: Record<string, unknown>,
    operation: string,
  ): Record<string, unknown> {
    const success = response["success"];
    if (success === false) {
      HostedayResponseReader.fail(response, `${operation} operation failed`);
    }
    if (success !== true) {
      HostedayResponseReader.fail(response, `${operation}.success must be true`);
    }
    const data = response["data"];
    if (!isPlainObject(data)) {
      HostedayResponseReader.fail(response, `${operation}.data must be an object`);
    }
    return data;
  }

  private static fail(response: Record<string, unknown>, detail: string): never {
    const hostedayError = HostedayException.fromResponse(response);
    throw new HostedayException(
      `Invalid Hosteday response: ${detail}. ${hostedayError.message}`,
      {
        response,
        validationErrors: hostedayError.validationErrors,
        error: new Error(detail),
      },
    );
  }
}
