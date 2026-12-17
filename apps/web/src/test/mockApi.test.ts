import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "./mockApi";

describe("mockApi", () => {
  let mock: ReturnType<typeof mockApi>;

  afterEach(() => {
    mock?.cleanup();
  });

  it("returns mocked response for matched route", async () => {
    mock = mockApi({
      "GET /overview": { ok: true, data: "test" },
    });

    const res = await fetch("/api/overview");
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ ok: true, data: "test" });
  });

  it("calls handler with parsed body for POST", async () => {
    const handler = vi.fn((body) => ({ received: body }));
    mock = mockApi({
      "POST /assets": handler,
    });

    await fetch("/api/assets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "FUND" }),
    });

    expect(handler).toHaveBeenCalledWith({ code: "FUND" });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("records calls with method, path, headers, and body", async () => {
    mock = mockApi({
      "GET /overview": { ok: true },
      "POST /assets": (body) => ({ received: body }),
    });

    await fetch("/api/overview");
    await fetch("/api/assets", {
      method: "POST",
      headers: { "content-type": "application/json", "x-custom": "test" },
      body: JSON.stringify({ code: "FUND" }),
    });

    const calls = mock.getCalls();
    expect(calls).toHaveLength(2);

    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.path).toBe("/overview");
    expect(calls[0]?.body).toBeUndefined();

    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.path).toBe("/assets");
    expect(calls[1]?.body).toEqual({ code: "FUND" });
    expect(calls[1]?.headers["content-type"]).toBe("application/json");
  });

  it("returns 404 for unmatched route and fails test with readable message", async () => {
    mock = mockApi({
      "GET /overview": { ok: true },
    });

    await expect(fetch("/api/unknown")).rejects.toThrow("Unexpected API request: GET /unknown");
  });

  it("includes available routes in error message for unmatched request", async () => {
    mock = mockApi({
      "GET /overview": { ok: true },
    });

    await expect(fetch("/api/unknown")).rejects.toThrow("Available routes: GET /overview");
  });

  it("supports custom status and headers in route definition", async () => {
    mock = mockApi({
      "GET /custom": { handler: () => ({ ok: true }), status: 201, headers: { "x-custom": "value" } },
    });

    const res = await fetch("/api/custom");
    expect(res.status).toBe(201);
    expect(res.headers.get("x-custom")).toBe("value");
  });

  it("records x-concord-org header for assertions", async () => {
    mock = mockApi({
      "POST /assets": () => ({ ok: true }),
    });

    await fetch("/api/assets", {
      method: "POST",
      headers: { "content-type": "application/json", "x-concord-org": "org-123" },
      body: JSON.stringify({ code: "FUND" }),
    });

    const calls = mock.getCalls();
    expect(calls[0]?.headers["x-concord-org"]).toBe("org-123");
  });

  it("cleanup restores original fetch", async () => {
    const original = globalThis.fetch;
    mock = mockApi({ "GET /overview": { ok: true } });
    expect(globalThis.fetch).not.toBe(original);
    mock.cleanup();
    expect(globalThis.fetch).toBe(original);
  });

  it("clearCalls resets recorded calls", async () => {
    mock = mockApi({ "GET /overview": { ok: true } });
    await fetch("/api/overview");
    expect(mock.getCalls()).toHaveLength(1);

    mock.clearCalls();
    expect(mock.getCalls()).toHaveLength(0);
  });
});
