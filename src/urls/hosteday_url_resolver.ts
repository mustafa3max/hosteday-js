/**
 * Single URL policy for HosteDay REST APIs, public static pages, storage media, and WebSockets.
 *
 * Enforces:
 * - Automatic `/api` deduplication (`"notes"`, `"/notes"`, `"/api/notes"` -> `https://<host>/api/notes`)
 * - Origin Lock (rejects absolute URLs whose origin does not match `apiBaseUrl`)
 * - Path Traversal Guard (rejects `.`, `..`, `\`, `%2e%2e`, `%2f`, `%5c`, and `#fragments`)
 * - Legacy WebSocket host normalization (`ws3.hosteday.com` -> `ws.hosteday.com`) & TLS port 443
 */

const WHITESPACE_RE = /\s/;

function originOf(url: URL): string {
  const scheme = url.protocol.replace(/:$/, "").toLowerCase();
  const host = url.hostname.toLowerCase();
  const port = url.port;
  const defaultPort = scheme === "https" ? "443" : "80";
  if (port && port !== defaultPort) {
    return `${scheme}://${host}:${port}`;
  }
  return `${scheme}://${host}`;
}

function parseHttpUrl(value: string): URL {
  const text = value.trim();
  if (!text || WHITESPACE_RE.test(text)) {
    throw new Error("A valid HTTP(S) domain or URL is required.");
  }

  const candidate = text.includes("://") ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("A valid HTTP(S) domain or URL is required.");
  }

  const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
  if (
    (scheme !== "http" && scheme !== "https") ||
    !parsed.hostname ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error("A valid HTTP(S) domain or URL is required.");
  }

  return parsed;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new Error("Path traversal is not supported.");
  }
}

function validateRawPath(value: string): void {
  const pathOnly = value.split("?")[0]?.split("#")[0] ?? "";
  for (const part of pathOnly.split("/")) {
    if (part === "." || part === ".." || part.includes("\\")) {
      throw new Error("Path traversal is not supported.");
    }
    const decoded = safeDecode(part);
    if (decoded === "." || decoded === ".." || decoded.includes("\\") || decoded.includes("/")) {
      throw new Error("Path traversal is not supported.");
    }
  }
}

function splitSegments(path: string): string[] {
  const parts = path.split("/").filter(Boolean);
  for (const part of parts) {
    if (part === "." || part === ".." || part.includes("\\")) {
      throw new Error("Traversal and encoded path separators are not supported.");
    }
    const decoded = safeDecode(part);
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
      throw new Error("Traversal and encoded path separators are not supported.");
    }
  }
  return parts;
}

export interface HostedayUrlResolverOptions {
  projectDomain: string;
  apiBaseUrl?: string | null;
}

export class HostedayUrlResolver {
  private readonly _hostOrigin: string;
  private readonly _apiOrigin: string;
  private readonly _apiPrefixSegments: string[];

  constructor(options: HostedayUrlResolverOptions) {
    this._hostOrigin = HostedayUrlResolver.root(options.projectDomain);
    const apiRoot = HostedayUrlResolver.parseApiRoot(options.apiBaseUrl || options.projectDomain);
    this._apiOrigin = apiRoot.origin;
    this._apiPrefixSegments = apiRoot.prefixSegments;
  }

  /** Project origin without trailing slash or `/api` prefix. */
  get host(): string {
    return this._hostOrigin;
  }

  /** Effective API base URL without trailing slash. */
  get apiBaseUrl(): string {
    return `${this._apiOrigin}/${this._apiPrefixSegments.join("/")}`;
  }

  /** Parses a project domain while preserving explicit HTTP scheme and port. */
  static root(value: string): string {
    const parsed = parseHttpUrl(value);
    if (
      parsed.pathname !== "" &&
      parsed.pathname !== "/" &&
      parsed.pathname !== "/api" &&
      parsed.pathname !== "/api/"
    ) {
      throw new Error(
        `Invalid project_domain '${value}': Use a domain or origin, not a resource path.`,
      );
    }
    return originOf(parsed);
  }

  private static parseApiRoot(value: string): { origin: string; prefixSegments: string[] } {
    const parsed = parseHttpUrl(value);
    const segs = splitSegments(parsed.pathname);
    return {
      origin: originOf(parsed),
      prefixSegments: segs.length > 0 ? segs : ["api"],
    };
  }

  /** Normalizes legacy `ws3.hosteday.com` to `ws.hosteday.com`. */
  static normalizeRealtimeHost(host: string): string {
    const cleaned = host.trim();
    if (cleaned.toLowerCase() === "ws3.hosteday.com") {
      return "ws.hosteday.com";
    }
    return cleaned;
  }

  /** Normalizes TLS port 8080 to 443 on `*.hosteday.com` hosts when using `wss`. */
  static resolveRealtimePort(options: { scheme: string; host: string; port: number }): number {
    const normalizedScheme = options.scheme.trim().toLowerCase();
    const normalizedHost = HostedayUrlResolver.normalizeRealtimeHost(options.host).toLowerCase();
    if (
      normalizedScheme === "wss" &&
      normalizedHost.endsWith(".hosteday.com") &&
      options.port === 8080
    ) {
      return 443;
    }
    return options.port;
  }

  /** Resolves a REST API path, preventing duplicate `/api` and enforcing Origin Lock. */
  api(path: string): string {
    const trimmed = path.trim();
    if (trimmed.includes("#")) {
      throw new Error("REST URLs cannot contain fragments.");
    }

    let rawPath: string;
    let rawQuery = "";

    const hasSchemeOrAuthority = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//");
    if (hasSchemeOrAuthority) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error("REST URLs must use the configured API origin.");
      }

      const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
      if (
        (scheme !== "http" && scheme !== "https") ||
        !parsed.hostname ||
        parsed.username !== "" ||
        parsed.password !== "" ||
        originOf(parsed) !== this._apiOrigin
      ) {
        throw new Error("REST URLs must use the configured API origin.");
      }

      // Extract raw pathname before URL normalization collapses `..`
      const afterOrigin = trimmed.slice(trimmed.indexOf("://") + 3);
      const slashIdx = afterOrigin.indexOf("/");
      const rawPathWithQuery = slashIdx >= 0 ? afterOrigin.slice(slashIdx) : "";
      validateRawPath(rawPathWithQuery);

      rawPath = parsed.pathname;
      rawQuery = parsed.search;
    } else {
      validateRawPath(trimmed);
      const qIdx = trimmed.indexOf("?");
      if (qIdx >= 0) {
        rawPath = trimmed.slice(0, qIdx);
        rawQuery = trimmed.slice(qIdx);
      } else {
        rawPath = trimmed;
      }
    }

    let parts = splitSegments(rawPath);
    const prefix = this._apiPrefixSegments;

    const hasPrefix =
      parts.length >= prefix.length && prefix.every((seg, i) => parts[i] === seg);
    if (hasPrefix) {
      parts = parts.slice(prefix.length);
    } else if (parts.length > 0 && parts[0] === "api") {
      parts = parts.slice(1);
    }

    const combined = [...prefix, ...parts];
    return `${this._apiOrigin}/${combined.join("/")}${rawQuery}`;
  }

  /** Resolves a single public static page slug under the project host. */
  page(slug: string): string {
    const trimmed = slug.trim();
    if (
      !trimmed ||
      trimmed.includes("://") ||
      trimmed.startsWith("//") ||
      trimmed.includes("?") ||
      trimmed.includes("#")
    ) {
      throw new Error(`Invalid slug '${slug}': One non-empty page slug is required.`);
    }
    validateRawPath(trimmed);
    const parts = splitSegments(trimmed);
    if (parts.length !== 1 || !parts[0]) {
      throw new Error(`Invalid slug '${slug}': One non-empty page slug is required.`);
    }
    return `${this._hostOrigin}/${parts[0]}`;
  }

  /** Resolves public media under `/storage`; preserves external HTTP(S) URLs. */
  storage(path: string): string {
    const text = path.trim();
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) {
      let parsed: URL;
      try {
        parsed = new URL(text);
      } catch {
        throw new Error("Media URLs must use HTTP(S).");
      }
      const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
      if (
        (scheme !== "http" && scheme !== "https") ||
        !parsed.hostname ||
        parsed.username !== "" ||
        parsed.password !== ""
      ) {
        throw new Error("Media URLs must use HTTP(S).");
      }
      return text;
    }

    if (text.startsWith("//") || text.includes("?") || text.includes("#")) {
      throw new Error("Use a relative file path or a full HTTP(S) URL.");
    }

    validateRawPath(text);
    let parts = splitSegments(text);
    if (parts.length === 0) {
      throw new Error("A file path is required.");
    }
    if (parts[0] === "storage") {
      parts = parts.slice(1);
    }
    if (parts.length === 0) {
      throw new Error("A file path is required.");
    }

    return `${this._hostOrigin}/storage/${parts.join("/")}`;
  }
}

export interface HostedayStaticPagesMap {
  get(slug: string): string;
  readonly [slug: string]: string | ((slug: string) => string);
}

/**
 * Dictionary-style accessor for HosteDay public static pages.
 * Supports `staticPages['privacy']`, `staticPages.privacy`, and `staticPages.get('privacy')`.
 */
export class HostedayStaticPages {
  private readonly _resolver: HostedayUrlResolver;

  constructor(resolver: HostedayUrlResolver) {
    this._resolver = resolver;
    return new Proxy(this, {
      get: (target, prop, receiver) => {
        if (prop === "get") {
          return target.get.bind(target);
        }
        if (typeof prop === "string" && !(prop in target)) {
          return target._resolver.page(prop);
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  get(slug: string): string {
    return this._resolver.page(slug);
  }

  [slug: string]: unknown;
}
