import { describe, expect, it } from "vitest";
import {
  HostedayClient,
  HostedayConfig,
  HostedayException,
  QueryBuilder,
  StaticHostedayTokenProvider,
} from "../src/index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("QueryBuilder", () => {
  it("encodes Laravel bracket filters and scalars", () => {
    const query = QueryBuilder.buildResourceQueryParameters({
      search: "watch",
      filters: { status: ["active", "featured"], in_stock: true },
      relationField: "category_id",
      relationValue: 3,
    });
    const url = QueryBuilder.buildUrlWithQuery("https://demo.hosteday.com/api/products", query);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("search")).toBe("watch");
    expect(parsed.searchParams.getAll("filters[status][]")).toEqual(["active", "featured"]);
    expect(parsed.searchParams.get("filters[in_stock]")).toBe("true");
    expect(parsed.searchParams.get("relation_field")).toBe("category_id");
    expect(parsed.searchParams.get("relation_value")).toBe("3");
  });

  it("enforces max 20 filters and max 100 values per filter", () => {
    const tooManyFilters: Record<string, string> = {};
    for (let i = 0; i < 21; i += 1) {
      tooManyFilters[`f_${i}`] = "v";
    }
    expect(() => QueryBuilder.normalizeFilters(tooManyFilters)).toThrow(/maximum of 20/i);

    const tooManyValues = Array.from({ length: 101 }, (_, i) => `v${i}`);
    expect(() => QueryBuilder.normalizeFilters({ status: tooManyValues })).toThrow(
      /maximum of 100/i,
    );
  });
});

describe("HostedayClient Semantic CRUD & Publishing", () => {
  it("supports paginated and flat-list index, show, create, update (PATCH->PUT fallback), and delete", async () => {
    const calls: Array<{ method: string; url: string; body?: string; auth?: string | null }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({
        method,
        url,
        body: typeof init?.body === "string" ? init.body : undefined,
        auth: headers.get("Authorization"),
      });

      const parsed = new URL(url);
      if (method === "GET" && parsed.pathname === "/api/notes" && parsed.searchParams.get("page") === "1") {
        return jsonResponse({
          success: true,
          data: {
            data: [{ id: 1, title: "Paginated" }],
            current_page: 1,
            per_page: 10,
            total: 1,
            last_page: 1,
            from: 1,
            to: 1,
            next_page_url: null,
            prev_page_url: null,
          },
        });
      }
      if (method === "GET" && parsed.pathname === "/api/flat-notes") {
        return jsonResponse({
          success: true,
          data: [{ id: 10, title: "Flat" }],
        });
      }
      if (method === "GET" && parsed.pathname === "/api/notes/1") {
        return jsonResponse({ success: true, data: { id: 1, title: "Single" } });
      }
      if (method === "POST" && parsed.pathname === "/api/notes") {
        return jsonResponse({ success: true, data: { id: 2, title: "Created" } }, 201);
      }
      if (method === "PATCH" && parsed.pathname === "/api/notes/2") {
        return jsonResponse({ message: "Method Not Allowed" }, 405);
      }
      if (method === "PUT" && parsed.pathname === "/api/notes/2") {
        return jsonResponse({ success: true, data: { id: 2, title: "Updated via PUT" } });
      }
      if (method === "DELETE" && parsed.pathname === "/api/notes/2") {
        return jsonResponse({ success: true, data: { id: 2 } });
      }
      if (method === "POST" && parsed.pathname === "/api/realtime/events/presence") {
        return jsonResponse({ success: true });
      }
      return jsonResponse({ message: "Not Found" }, 404);
    };

    const client = new HostedayClient({
      config: new HostedayConfig({
        projectDomain: "demo.hosteday.com",
        apiToken: "proj_key",
      }),
      tokenProvider: new StaticHostedayTokenProvider("user_jwt"),
      fetch: mockFetch,
      enableActiveProbe: false,
    });

    try {
      // 1) Paginated index
      const page = await client.index<{ id: number; title: string }>("notes", {
        page: 1,
        perPage: 10,
        search: "pag",
      });
      expect(page.items).toEqual([{ id: 1, title: "Paginated" }]);
      expect(page.currentPage).toBe(1);
      expect(page.total).toBe(1);

      // 2) Flat-list index
      const flat = await client.index<{ id: number; title: string }>("flat-notes");
      expect(flat.items).toEqual([{ id: 10, title: "Flat" }]);
      expect(flat.lastPage).toBe(1);

      // 3) show
      const item = await client.show<{ id: number; title: string }>("notes", 1);
      expect(item).toEqual({ id: 1, title: "Single" });

      // 4) create (auto-unwrapped)
      const created = await client.create<{ id: number; title: string }>("notes", {
        title: "Created",
      });
      expect(created).toEqual({ id: 2, title: "Created" });

      // 5) update (PATCH -> 405 -> PUT fallback)
      const updated = await client.update<{ id: number; title: string }>("notes", 2, {
        title: "Updated via PUT",
      });
      expect(updated).toEqual({ id: 2, title: "Updated via PUT" });

      // 6) delete
      const deleted = await client.delete("notes", 2);
      expect(deleted.deleted).toBe(true);
      expect(deleted["id"]).toBe(2);

      // 7) publishPresenceEvent sends both data and payload keys
      await client.publishPresenceEvent({
        channel: "auction.1",
        event: "BidPlaced",
        payload: { amount: 500 },
      });
      const pubCall = calls[calls.length - 1];
      expect(pubCall?.auth).toBe("Bearer user_jwt");
      expect(JSON.parse(pubCall?.body ?? "{}")).toEqual({
        channel: "presence-auction.1",
        event: "BidPlaced",
        data: { amount: 500 },
        payload: { amount: 500 },
      });
    } finally {
      await client.dispose();
    }
  });

  it("extracts Laravel 422 validation errors into HostedayException", () => {
    const err = HostedayException.fromResponse(
      {
        message: "The given data was invalid.",
        errors: {
          email: ["The email has already been taken."],
        },
      },
      { statusCode: 422 },
    );
    expect(err.isValidationError).toBe(true);
    expect(err.hasValidationErrors).toBe(true);
    expect(err.firstErrorFor("email")).toBe("The email has already been taken.");
    expect(err.displayMessage).toBe("The email has already been taken.");
  });
});
