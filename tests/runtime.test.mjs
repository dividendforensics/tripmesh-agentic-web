import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AgenticWebRuntime,
  filterSlyData,
  resolvePeerReference,
  validateNetwork
} from "../runtime/agentic-runtime.js";
import { check_availability } from "../peers/harbor-stay/site-actions.js";
import { filter_allergen_safe, quote_group_dinner } from "../peers/hearth-table/site-actions.js";

function loadJson(path) {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

describe("AgenticWebRuntime", () => {
  it("strips unapproved sly_data fields by default", () => {
    const result = filterSlyData(
      {
        max_budget_usd: 950,
        dietary_allergies: "nut-free",
        private_notes: "birthday surprise",
        apiKey: "placeholder-not-real",
        party_size: 4
      },
      ["party_size"]
    );
    expect(result.forwarded).toEqual({ party_size: 4 });
    expect(result.redactedKeys).toEqual([
      "max_budget_usd",
      "dietary_allergies",
      "private_notes",
      "apiKey"
    ]);
  });

  it("resolves peer URLs per MVP Profile 0.3 section 3.2", () => {
    const ref = resolvePeerReference("https://peer.example/agents/harbor_stay");
    expect(ref.origin).toBe("https://peer.example");
    expect(ref.siteBase).toBe("https://peer.example/agents/");
    expect(ref.manifestUrl).toBe("https://peer.example/agents/agent-manifest.json");
    expect(ref.networkName).toBe("harbor_stay");
  });

  it("blocks fetch completely when visitor declines the Consent Card", async () => {
    const fetchSpy = vi.fn();
    const events = [];
    const runtime = new AgenticWebRuntime({
      fetchImpl: fetchSpy,
      requestConsent: async () => "decline",
      onTrace: (e) => events.push(e)
    });

    const result = await runtime.inspectPeer("https://peer.example/harbor_stay", {
      slyData: { max_budget_usd: 950, apiKey: "placeholder-key" }
    });

    expect(result.ok).toBe(false);
    expect(result.declined).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(events.some((e) => e.kind === "sly_data.redacted")).toBe(true);
    expect(events.some((e) => e.kind === "peer.consent.denied")).toBe(true);
  });

  it("loads a conforming peer network on approval and fails closed on missing network name", async () => {
    const manifest = loadJson("peers/harbor-stay/agent-manifest.json");
    const network = loadJson("peers/harbor-stay/harbor_stay.network.json");

    const fetchMock = vi.fn(async (url) => {
      if (String(url).endsWith("agent-manifest.json")) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      return new Response(JSON.stringify(network), { status: 200 });
    });

    const runtime = new AgenticWebRuntime({
      fetchImpl: fetchMock,
      baseHref: "https://dividendforensics.github.io/tripmesh-agentic-web/",
      requestConsent: async () => "allow-origin"
    });

    const okRes = await runtime.inspectPeer("./peers/harbor-stay/harbor_stay", {
      slyData: { max_budget_usd: 950, private_notes: "secret" }
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.conformanceOk).toBe(true);
    expect(okRes.redactedKeys).toContain("max_budget_usd");

    const badRes = await runtime.inspectPeer("./peers/harbor-stay/nonexistent_network");
    expect(badRes.ok).toBe(false);
    expect(badRes.reason).toContain("failed closed");
  });

  it("gates write site actions behind visitor confirmation and enforces step budgets", async () => {
    const runtime = new AgenticWebRuntime({
      maxSteps: 2,
      requestWriteConfirmation: async () => false
    });

    const writeDef = { name: "save_demo_hold", purpose: "Save hold", effect: "write" };
    const handler = vi.fn(() => ({ ok: true }));
    const res = await runtime.executeLocalAction(writeDef, handler, { holdCode: "HS-1" });

    expect(res.cancelled).toBe(true);
    expect(handler).not.toHaveBeenCalled();

    runtime.consumeStep("extra-1");
    expect(() => runtime.consumeStep("extra-2")).toThrow(/Execution budget exceeded/);
  });

  it("filters Harbor Stay accessibility and Hearth Table allergen-safe dishes accurately", () => {
    const stay = check_availability({ guests: 4, nights: 2, requireStepFree: true });
    expect(stay.matches).toHaveLength(1);
    expect(stay.matches[0].id).toBe("cedar-suite");

    const safe = filter_allergen_safe({ requiredTags: ["nut-free", "vegan"] });
    expect(safe.safeDishes.every((d) => d.tags.includes("vegan") && d.tags.includes("nut-free"))).toBe(true);
    expect(safe.safeDishes.some((d) => d.id === "walnut-pesto-gnocchi")).toBe(false);

    const quote = quote_group_dinner({ guests: 4, dinners: 2, requiredTags: ["nut-free"] });
    expect(quote.estimatedTotalUsd).toBeGreaterThan(0);
    expect(quote.holdCode).toBe("HT-4G-2D");
  });

  it("treats omitted sly_data allowlist as implicit deny-by-default and rejects wildcard '*'", () => {
    const implicitDeny = validateNetwork(
      {
        metadata: { description: "Implicit deny-by-default network" },
        tools: [{ name: "front_guide" }]
      },
      "front_guide"
    );
    expect(implicitDeny.ok).toBe(true);
    expect(implicitDeny.errors).toEqual([]);

    const wildcard = validateNetwork(
      {
        metadata: { description: "Unsafe wildcard network" },
        tools: [{ name: "front_guide", allow: { to_downstream: { sly_data: ["*"] } } }]
      },
      "front_guide"
    );
    expect(wildcard.ok).toBe(false);
    expect(wildcard.errors.some((e) => e.includes("Wildcard"))).toBe(true);
  });
});
