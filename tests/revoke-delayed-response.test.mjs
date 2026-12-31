import { describe, it, expect, vi } from "vitest";
import { AgenticWebRuntime } from "../runtime/agentic-runtime.js";

const peer = "https://sample.test/harbor_stay";
const manifestJson = () => ({
  networks: [{ name: "harbor_stay", front_man: "front", hocon: "./harbor_stay.json" }],
  peer_policy: {},
  llm_router: {},
});
const netJson = () => ({ metadata: { description: "sample" }, tools: [{ name: "front" }] });

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("delayed responses after revokeReadGrants()", () => {
  it("positive control: unrevoked delayed manifest and network succeed", async () => {
    const events = [];
    const fetchImpl = vi.fn(async (u) =>
      new Response(JSON.stringify(String(u).endsWith("agent-manifest.json") ? manifestJson() : netJson()), { status: 200 }),
    );
    const rt = new AgenticWebRuntime({
      fetchImpl,
      requestConsent: async () => "allow-origin",
      onTrace: (e) => events.push(e.kind),
    });
    const out = await rt.inspectPeer(peer);
    expect(out.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(events).toContain("peer.network.loaded");
  });

  it("drops delayed manifest 200/500/rejection after revoke without follow-up fetch or peer.error", async () => {
    for (const mode of ["200", "500", "reject"]) {
      const gate = deferred();
      const events = [];
      const fetchImpl = vi.fn(async () => gate.promise);
      const rt = new AgenticWebRuntime({
        fetchImpl,
        requestConsent: async () => "allow-origin",
        onTrace: (e) => events.push(e.kind),
      });
      const p = rt.inspectPeer(peer);
      await Promise.resolve();
      await Promise.resolve();
      rt.revokeReadGrants();
      if (mode === "200") gate.resolve(new Response(JSON.stringify(manifestJson()), { status: 200 }));
      if (mode === "500") gate.resolve(new Response("err", { status: 500 }));
      if (mode === "reject") gate.reject(new Error("delayed network failure"));
      const out = await p;
      expect(out).toMatchObject({ ok: false, declined: true, revoked: true });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(events).not.toContain("peer.error");
      expect(events).not.toContain("peer.network.loaded");
    }
  });

  it("drops delayed network 200/500 after revoke and requires fresh consent afterward", async () => {
    for (const mode of ["200", "500"]) {
      const netGate = deferred();
      const events = [];
      const consent = vi.fn(async () => "allow-origin");
      const fetchImpl = vi.fn(async (u) => {
        if (String(u).endsWith("agent-manifest.json")) {
          return new Response(JSON.stringify(manifestJson()), { status: 200 });
        }
        return netGate.promise;
      });
      const rt = new AgenticWebRuntime({
        fetchImpl,
        requestConsent: consent,
        onTrace: (e) => events.push(e.kind),
      });
      const p = rt.inspectPeer(peer);
      await new Promise((r) => setTimeout(r, 10));
      rt.revokeReadGrants();
      netGate.resolve(
        mode === "200"
          ? new Response(JSON.stringify(netJson()), { status: 200 })
          : new Response("err", { status: 500 }),
      );
      const out = await p;
      expect(out).toMatchObject({ ok: false, declined: true, revoked: true });
      expect(events).not.toContain("peer.network.loaded");
      expect(events).not.toContain("peer.error");
      // Next call must re-prompt consent (zero allow-origin reuse)
      const nextFetch = deferred();
      fetchImpl.mockImplementationOnce(async () => nextFetch.promise);
      const p2 = rt.inspectPeer(peer);
      await Promise.resolve();
      await Promise.resolve();
      expect(consent).toHaveBeenCalledTimes(2);
      nextFetch.resolve(new Response("abort", { status: 503 }));
      await p2;
    }
  });

  it("cancels executeLocalAction if permissions are revoked while write confirmation is pending", async () => {
    const confirmGate = deferred();
    const handler = vi.fn(() => ({ ok: true }));
    const rt = new AgenticWebRuntime({
      requestWriteConfirmation: () => confirmGate.promise,
    });
    const p = rt.executeLocalAction({ name: "save_demo_hold", effect: "write", purpose: "test" }, handler, { x: 1 });
    await Promise.resolve();
    rt.revokeReadGrants();
    confirmGate.resolve(true);
    const out = await p;
    expect(out).toMatchObject({ ok: false, cancelled: true, revoked: true });
    expect(handler).not.toHaveBeenCalled();
  });
});

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

describe("app.js confirmedDietarySession invalidation contract (#177)", () => {
  const appPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "app.js");
  const appSrc = fs.readFileSync(appPath, "utf8");

  it("invalidates confirmedDietarySession on cancel, lodging-only, and vault-invalid holds", () => {
    expect(appSrc).toMatch(/cancelBtn\.addEventListener\("click",\s*\(\)\s*=>\s*\{\s*invalidateConfirmedDietSession\(\);/);
    expect(appSrc).toMatch(/lodgingOnlyBtn\.addEventListener\("click"[\s\S]{0,220}invalidateConfirmedDietSession\(\);\s*lockCard\("Confirmed locally: checking lodging only/);
    expect(appSrc).toMatch(/startsWith\("contains-"\)[\s\S]{0,80}invalidateConfirmedDietSession\(\);/);
    expect(appSrc).toMatch(/!SAMPLE_DIET_TAGS\.includes\(t\)[\s\S]{0,80}invalidateConfirmedDietSession\(\);/);
  });

  it("invalidates confirmedDietarySession on !params.ok and whenever !sameConfirmed in handleTripPrompt", () => {
    expect(appSrc).toMatch(/if\s*\(!params\.ok\)\s*\{\s*invalidateConfirmedDietSession\(\);/);
    expect(appSrc).toMatch(/if\s*\(sameConfirmed\)\s*\{[\s\S]{0,240}return;\s*\}\s*invalidateConfirmedDietSession\(\);\s*renderDietaryConfirmCard\(/);
  });
});
