/**
 * Mock API helper for component tests.
 *
 * Usage:
 *   const mock = mockApi({
 *     'GET /overview': { ok: true },
 *     'POST /assets': (body) => ({ id: "1", ...body }),
 *   });
 *
 * The mock stubs global `fetch`, records all calls (method, path, headers, parsed body),
 * and returns 404 JSON for unmatched routes. Unexpected requests (no matching route)
 * fail the test with a readable message.
 *
 * Call `mock.cleanup()` in `afterEach` to restore `fetch`.
 */

import { vi } from "vitest";

export interface MockRoute {
  handler: (body: unknown) => unknown | Promise<unknown>;
  status?: number;
  headers?: Record<string, string>;
}

export interface MockCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
  timestamp: number;
}

function parsePath(path: string): { method: string; route: string } {
  const [method, ...rest] = path.split(" ");
  return { method: (method ?? "GET").toUpperCase(), route: rest.join(" ") };
}

type Handler = (body: unknown) => unknown;
type RouteDef = MockRoute | Handler | object;

function isMockRoute(def: RouteDef): def is MockRoute {
  return typeof (def as { handler?: unknown }).handler === "function";
}

export function mockApi(routes: Record<string, RouteDef>) {
  const calls: MockCall[] = [];

  // Normalize routes to a standard format
  const normalizedRoutes: Record<string, MockRoute> = {};
  for (const [key, handler] of Object.entries(routes)) {
    const { method, route } = parsePath(key);
    if (typeof handler === "function") {
      normalizedRoutes[`${method} ${route}`] = { handler: handler as Handler };
    } else if (isMockRoute(handler)) {
      normalizedRoutes[`${method} ${route}`] = handler;
    } else {
      normalizedRoutes[`${method} ${route}`] = { handler: () => handler };
    }
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = new URL(url, "http://localhost").pathname.replace(/^\/api(?=\/)/, "");
    const method = (init?.method ?? "GET").toUpperCase();

    // Find matching route
    const routeKey = `${method} ${path}`;
    const route = normalizedRoutes[routeKey];

    // Record the call
    let body: unknown = undefined;
    if (init?.body) {
      try {
        body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      } catch {
        body = init.body;
      }
    }

    const headers: Record<string, string> = {};
    if (init?.headers) {
      const h = init.headers as Record<string, string> | Headers | string[][];
      if (h instanceof Headers) {
        h.forEach((v, k) => {
          headers[k] = v;
        });
      } else if (Array.isArray(h)) {
        for (const [k, v] of h) if (k !== undefined && v !== undefined) headers[k] = v;
      } else {
        Object.assign(headers, h);
      }
    }

    const call: MockCall = { method, path, headers, body, timestamp: Date.now() };
    calls.push(call);

    if (!route) {
      // Unexpected request - fail the test with a readable message
      const available = Object.keys(normalizedRoutes).join(", ") || "none";
      const msg =
        `Unexpected API request: ${method} ${path}\n` +
        `Available routes: ${available}\n` +
        `Headers: ${JSON.stringify(headers)}\n` +
        `Body: ${JSON.stringify(body)}`;
      throw new Error(msg);
    }

    // Execute handler
    let result: unknown;
    try {
      result = await route.handler(call.body);
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }

    return new Response(JSON.stringify(result), {
      status: route.status ?? 200,
      headers: { "content-type": "application/json", ...(route.headers ?? {}) },
    });
  });

  vi.stubGlobal("fetch", fetchMock);

  return {
    calls,
    getCalls: () => calls,
    clearCalls: () => {
      calls.length = 0;
    },
    cleanup: () => {
      vi.unstubAllGlobals();
    },
  };
}

export type MockApi = ReturnType<typeof mockApi>;
