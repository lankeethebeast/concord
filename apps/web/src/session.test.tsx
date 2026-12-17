import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, showOrg, UNAUTHORIZED, type Me } from "./api";
import { SessionProvider, useSession } from "./session";

const me: Me = {
  user: { id: "u1", email: "owner@example.com", name: "Owner", hasPassword: true, hasGoogle: false },
  org: { id: "org-one", name: "Test workspace" },
  role: "owner",
  orgs: [{ id: "org-one", name: "Test workspace", role: "owner" }],
};

const config = {
  signup: "open",
  google: false,
  ephemeral: false,
  networks: ["testnet", "mainnet"],
  defaultNetwork: "testnet",
};

const requests: { path: string; headers?: HeadersInit }[] = [];

function SessionView() {
  const { me: current } = useSession();
  return <div data-testid="email">{current?.user.email ?? "signed-out"}</div>;
}

function mount() {
  return render(
    <SessionProvider fallback={() => <div>starting</div>}>
      <SessionView />
    </SessionProvider>,
  );
}

describe("SessionProvider unauthorized handling", () => {
  beforeEach(() => {
    requests.length = 0;
    showOrg(undefined);
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url);
      requests.push({ path, headers: init?.headers });
      const body = path === "/api/auth/config" ? config
        : path === "/api/auth/session" ? { me }
        : { ok: true };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }));
  });

  afterEach(() => {
    showOrg(undefined);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("clears the user and shown workspace after UNAUTHORIZED", async () => {
    mount();
    expect(await screen.findByTestId("email")).toHaveTextContent("owner@example.com");
    await api("/probe-before");
    const before = requests.find((r) => r.path === "/api/probe-before");
    expect(before?.headers).toHaveProperty("x-concord-org", "org-one");

    await act(async () => { window.dispatchEvent(new Event(UNAUTHORIZED)); });
    expect(screen.getByTestId("email")).toHaveTextContent("signed-out");

    await api("/probe-after");
    const after = requests.find((r) => r.path === "/api/probe-after");
    expect(after?.headers).not.toHaveProperty("x-concord-org");
  });

  it("removes the global unauthorized listener on unmount", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const add = vi.spyOn(window, "addEventListener");
    const view = mount();
    expect(await screen.findByTestId("email")).toHaveTextContent("owner@example.com");
    expect(add.mock.calls.some(([type]) => type === UNAUTHORIZED)).toBe(true);
    view.unmount();
    await waitFor(() => expect(remove.mock.calls.some(([type]) => type === UNAUTHORIZED)).toBe(true));
  });
});

describe("SessionProvider boot sequence", () => {
  /** A fetch whose answers the test releases one at a time, recording the order of requests. */
  function controlledFetch() {
    const order: string[] = [];
    const pending = new Map<string, (r: Response) => void>();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      const path = String(url);
      order.push(path);
      return new Promise<Response>((resolve) => pending.set(path, resolve));
    }));
    const answer = (path: string, status: number, body: unknown) => {
      const resolve = pending.get(path);
      if (!resolve) throw new Error(`${path} was not requested`);
      resolve(new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }));
    };
    return { order, answer };
  }

  function mountBoot() {
    return render(
      <SessionProvider fallback={(error) => <div data-testid="fallback">{error ?? "starting"}</div>}>
        <SessionView />
      </SessionProvider>,
    );
  }

  beforeEach(() => {
    showOrg(undefined);
    localStorage.clear();
  });

  afterEach(() => {
    showOrg(undefined);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows the fallback until config and then session have both answered, and signs in", async () => {
    const { order, answer } = controlledFetch();
    mountBoot();
    expect(screen.getByTestId("fallback")).toHaveTextContent("starting");
    expect(order).toEqual(["/api/auth/config"]);

    await act(async () => answer("/api/auth/config", 200, config));
    // Session is asked only after config, and the fallback stays until it answers.
    await waitFor(() => expect(order).toEqual(["/api/auth/config", "/api/auth/session"]));
    expect(screen.getByTestId("fallback")).toHaveTextContent("starting");

    await act(async () => answer("/api/auth/session", 200, { me }));
    expect(await screen.findByTestId("email")).toHaveTextContent("owner@example.com");
    expect(screen.queryByTestId("fallback")).toBeNull();

    // showOrg received the signed-in org: later requests carry it.
    const seen: { headers?: HeadersInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      seen.push({ headers: init?.headers });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }));
    await api("/probe");
    expect(seen[0]?.headers).toHaveProperty("x-concord-org", "org-one");
  });

  it("renders the children with no user when the session answers me: null", async () => {
    const { answer } = controlledFetch();
    mountBoot();
    await act(async () => answer("/api/auth/config", 200, config));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await act(async () => answer("/api/auth/session", 200, { me: null }));

    expect(await screen.findByTestId("email")).toHaveTextContent("signed-out");
    expect(screen.queryByTestId("fallback")).toBeNull();
  });

  it("shows the config error in the fallback and never asks for the session", async () => {
    const { order, answer } = controlledFetch();
    mountBoot();
    await act(async () => answer("/api/auth/config", 500, { error: "Config is unavailable" }));

    await waitFor(() => expect(screen.getByTestId("fallback")).toHaveTextContent("Config is unavailable"));
    expect(order).toEqual(["/api/auth/config"]);
    expect(screen.queryByTestId("email")).toBeNull();
  });

  it("shows the session error in the fallback when config succeeded", async () => {
    const { answer } = controlledFetch();
    mountBoot();
    await act(async () => answer("/api/auth/config", 200, config));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await act(async () => answer("/api/auth/session", 503, { error: "Session store is down" }));

    await waitFor(() => expect(screen.getByTestId("fallback")).toHaveTextContent("Session store is down"));
    expect(screen.queryByTestId("email")).toBeNull();
  });

  it("removes the legacy concord.token and concord.author keys", async () => {
    localStorage.setItem("concord.token", "old-shared-token");
    localStorage.setItem("concord.author", "someone");
    localStorage.setItem("unrelated", "kept");
    controlledFetch();

    mountBoot();

    expect(localStorage.getItem("concord.token")).toBeNull();
    expect(localStorage.getItem("concord.author")).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("kept");
  });
});
