/**
 * Laravel-compatible query parameter builder with strict filter validation.
 *
 * Enforces:
 * - Maximum 20 filters
 * - Maximum 100 values per filter
 * - Alphanumeric + underscore filter field names
 * - Laravel bracket syntax (`filters[status]=active`, `filters[status][]=active`)
 */

import { HostedayOptionKeys } from "../config/hosteday_option_keys.js";

export const FILTERS_QUERY_KEY = "filters";
export const MAX_FILTERS = 20;
export const MAX_FILTER_VALUES = 100;
const FILTER_FIELD_PATTERN = /^[a-zA-Z0-9_]+$/;

export interface BuildResourceQueryOptions {
  queryParameters?: Record<string, unknown> | null;
  search?: string | null;
  filters?: Record<string, unknown> | null;
  relationField?: string | null;
  relationValue?: unknown;
}

export class QueryBuilder {
  static buildResourceQueryParameters(
    options: BuildResourceQueryOptions,
  ): Record<string, unknown> | null {
    const cleanSearch = options.search !== undefined && options.search !== null
      ? options.search.trim()
      : null;
    const cleanRelationField =
      options.relationField !== undefined && options.relationField !== null
        ? options.relationField.trim()
        : null;

    const hasRelationField = Boolean(cleanRelationField);
    const hasRelationValue =
      options.relationValue !== undefined &&
      options.relationValue !== null &&
      (typeof options.relationValue !== "string" || Boolean(options.relationValue.trim()));

    if (hasRelationField !== hasRelationValue) {
      throw new Error("relationField and relationValue must be provided together.");
    }

    const result: Record<string, unknown> = options.queryParameters
      ? { ...options.queryParameters }
      : {};

    if (cleanSearch) {
      result[HostedayOptionKeys.SEARCH] = cleanSearch;
    }

    const normalizedFilters = QueryBuilder.normalizeFilters(options.filters);
    if (normalizedFilters !== null) {
      result[FILTERS_QUERY_KEY] = normalizedFilters;
    }

    if (hasRelationField && cleanRelationField) {
      result[HostedayOptionKeys.RELATION_FIELD] = cleanRelationField;
      result[HostedayOptionKeys.RELATION_VALUE] =
        typeof options.relationValue === "string"
          ? options.relationValue.trim()
          : options.relationValue;
    }

    return Object.keys(result).length > 0 ? result : null;
  }

  static normalizeFilters(
    filters?: Record<string, unknown> | null,
  ): Record<string, unknown> | null {
    if (!filters) {
      return null;
    }

    const entries = Object.entries(filters);
    if (entries.length === 0) {
      return null;
    }

    if (entries.length > MAX_FILTERS) {
      throw new Error(`A maximum of ${MAX_FILTERS} filters is allowed.`);
    }

    const normalized: Record<string, unknown> = {};
    for (const [rawField, rawValue] of entries) {
      const field = rawField.trim();
      if (!field || !FILTER_FIELD_PATTERN.test(field)) {
        throw new Error(
          "Filter field names may contain letters, numbers, and underscores only.",
        );
      }

      const value = QueryBuilder.normalizeFilterValue(field, rawValue);
      if (value !== null) {
        normalized[field] = value;
      }
    }

    return Object.keys(normalized).length > 0 ? normalized : null;
  }

  private static normalizeFilterValue(field: string, value: unknown): unknown {
    if (value === null || value === undefined) {
      return null;
    }

    if (Array.isArray(value) || value instanceof Set) {
      const arr = Array.from(value);
      if (arr.length > MAX_FILTER_VALUES) {
        throw new Error(
          `A maximum of ${MAX_FILTER_VALUES} values is allowed per filter (${field}).`,
        );
      }
      const values: (string | number | boolean)[] = [];
      for (const item of arr) {
        const normalizedItem = QueryBuilder.normalizeFilterScalar(field, item);
        if (
          normalizedItem !== null &&
          !values.some(
            (existing) => typeof existing === typeof normalizedItem && existing === normalizedItem,
          )
        ) {
          values.push(normalizedItem);
        }
      }
      return values.length > 0 ? values : null;
    }

    return QueryBuilder.normalizeFilterScalar(field, value);
  }

  private static normalizeFilterScalar(
    field: string,
    value: unknown,
  ): string | number | boolean | null {
    if (value === null || value === undefined) {
      return null;
    }

    if (typeof value === "string") {
      const clean = value.trim();
      return clean ? clean : null;
    }

    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      return value;
    }

    throw new Error(
      `Filter values for '${field}' must be strings, numbers, booleans, or arrays of them.`,
    );
  }

  static appendIdToUrl(baseUrl: string, resourceId: string | number): string {
    const cleanId = String(resourceId).trim();
    if (!cleanId) {
      throw new Error("The resource ID cannot be empty.");
    }

    const parsed = new URL(baseUrl);
    const trimmedPath = parsed.pathname.replace(/\/+$/, "");
    parsed.pathname = `${trimmedPath}/${encodeURIComponent(cleanId)}`;
    parsed.hash = "";
    return parsed.toString();
  }

  static flattenQueryParameters(
    urlWithExistingQuery: string,
    queryParameters?: Record<string, unknown> | null,
  ): { baseUrl: string; params: Array<[string, string]> } {
    const parsed = new URL(urlWithExistingQuery);
    const existingPairs: Array<[string, string]> = [];
    for (const [k, v] of parsed.searchParams.entries()) {
      if (v !== "") {
        existingPairs.push([k, v]);
      }
    }

    parsed.search = "";
    parsed.hash = "";
    const baseUrl = parsed.toString();

    if (!queryParameters || Object.keys(queryParameters).length === 0) {
      return { baseUrl, params: existingPairs };
    }

    const newPairs: Array<[string, string]> = [];
    const overriddenKeys = new Set<string>();

    for (const [key, value] of Object.entries(queryParameters)) {
      const pairsForKey: Array<[string, string]> = [];
      QueryBuilder.appendQueryParam(pairsForKey, key, value);
      for (const [k] of pairsForKey) {
        overriddenKeys.add(k);
      }
      newPairs.push(...pairsForKey);
    }

    const merged: Array<[string, string]> = existingPairs.filter(
      ([k]) => !overriddenKeys.has(k),
    );
    merged.push(...newPairs);
    return { baseUrl, params: merged };
  }

  static buildUrlWithQuery(
    urlWithExistingQuery: string,
    queryParameters?: Record<string, unknown> | null,
  ): string {
    const { baseUrl, params } = QueryBuilder.flattenQueryParameters(
      urlWithExistingQuery,
      queryParameters,
    );
    if (params.length === 0) {
      return baseUrl;
    }
    const qs = params
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&");
    return `${baseUrl}?${qs}`;
  }

  private static appendQueryParam(
    result: Array<[string, string]>,
    key: string,
    value: unknown,
  ): void {
    if (value === null || value === undefined) {
      return;
    }

    const cleanKey = key.trim();
    if (!cleanKey) {
      throw new Error("Query parameter names cannot be empty.");
    }

    if (Array.isArray(value) || value instanceof Set) {
      for (const item of value) {
        if (item === null || item === undefined) {
          continue;
        }
        if (typeof item === "object") {
          throw new Error("Query parameter lists may contain scalar values only.");
        }
        result.push([`${cleanKey}[]`, QueryBuilder.stringifyValue(item)]);
      }
      return;
    }

    if (typeof value === "object") {
      for (const [nestedKeyRaw, nestedValue] of Object.entries(
        value as Record<string, unknown>,
      )) {
        const nestedKey = nestedKeyRaw.trim();
        if (!nestedKey) {
          throw new Error("Nested query parameter names cannot be empty.");
        }
        QueryBuilder.appendQueryParam(result, `${cleanKey}[${nestedKey}]`, nestedValue);
      }
      return;
    }

    result.push([cleanKey, QueryBuilder.stringifyValue(value)]);
  }

  private static stringifyValue(value: unknown): string {
    if (typeof value === "boolean") {
      return value ? "true" : "false";
    }
    return String(value);
  }
}
