import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalHold, canonicalPlan, PrivateChecks } from "../private-checks.js";
import { parseTripParams } from "../runtime/trip-params.js";
import { Engine } from "../runtime/engine.js";
import { dispatchToolCall } from "../runtime/runner.js";
import { tripStore } from "../trip-store.js";
import { HEARTH_MENU, filter_allergen_safe, quote_group_dinner } from "../peers/hearth-table/site-actions.js";

const PLAN_A_630 = { room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["vegan"] }; // 430 + 200 = 630
const PLAN_B_630 = { room_id: "cedar-suite", nights: 2, guests: 2, dinners: 4, menu_tags: ["vegan"] }; // 430 + 200 = 630
const PLAN_C_240 = { room_id: "cedar-suite", nights: 1, guests: 1, dinners: 1, menu_tags: ["vegan"] };
const PLAN_D_240 = { room_id: "lantern-loft", nights: 1, guests: 1, dinners: 2, menu_tags: ["vegan"] };

describe("R5-01: exact-plan budget approvals, budget epoch reset, and concurrency", () => {
  it("different plans with equal total ($630) require separate approvals", () => {
    let cap = 950;
    const checks = new PrivateChecks(() => ({ max_budget_usd: cap }));
    expect(canonicalPlan(PLAN_A_630).total_usd).toBe(630);
    expect(canonicalPlan(PLAN_B_630).total_usd).toBe(630);
    checks.approve(PLAN_A_630);
    // Plan B must NOT consume Plan A's unused approval
    expect(checks.budget(PLAN_B_630).ok).toBe(false);
    expect(checks.budget(PLAN_A_630).ok).toBe(false);
    checks.approve(PLAN_A_630);
    // Plan A succeeds once only with the new permission
    expect(checks.budget(PLAN_A_630)).toMatchObject({ ok: true, within_budget: true });
    // Plan B must STILL require its own approval even after Plan A was answered
    expect(checks.budget(PLAN_B_630).ok).toBe(false);
  });

  it("different rooms with equal total ($240) require separate approvals", () => {
    const checks = new PrivateChecks(() => ({ max_budget_usd: 950 }));
    expect(canonicalPlan(PLAN_C_240).total_usd).toBe(240);
    expect(canonicalPlan(PLAN_D_240).total_usd).toBe(240);
    checks.approve(PLAN_C_240);
    expect(checks.budget(PLAN_C_240).ok).toBe(true);
    expect(checks.budget(PLAN_D_240).ok).toBe(false);
  });

  it("changing budget and reverting back (950 -> 500 -> 950) invalidates prior approval via budgetEpoch", () => {
    tripStore.updateVault({ max_budget_usd: 950 });
    const checks = new PrivateChecks(() => tripStore.readVaultLocally());
    checks.approve(PLAN_A_630);
    tripStore.updateVault({ max_budget_usd: 500 });
    tripStore.updateVault({ max_budget_usd: 950 });
    expect(checks.budget(PLAN_A_630).ok).toBe(false);
  });

  it("concurrent budget() calls consume a one-time approval at most once", async () => {
    const checks = new PrivateChecks(() => ({ max_budget_usd: 950 }));
    checks.approve(PLAN_A_630);
    const [r1, r2] = await Promise.all([
      Promise.resolve().then(() => checks.budget(PLAN_A_630)),
      Promise.resolve().then(() => checks.budget(PLAN_A_630)),
    ]);
    // Only the first call may receive a verdict.
    // verify an unapproved plan with same total cannot piggyback during concurrency.
    const [s1, s2] = await Promise.all([
      Promise.resolve().then(() => checks.budget(PLAN_B_630)),
      Promise.resolve().then(() => checks.budget(PLAN_B_630)),
    ]);
    expect(r1.ok).toBe(true);
    expect(s1.ok).toBe(false);
    expect(s2.ok).toBe(false);
    expect(r2.ok).toBe(false);
    expect(r2).not.toHaveProperty("within_budget");
  });
});

describe("R5-02: strict dietary/allergy handling across walkthrough, diet check, and holds", () => {
  const safeNames = (prompt, vault = "") => {
    const parsed = parseTripParams(prompt, vault);
    if (!parsed.ok) return "";
    const out = filter_allergen_safe({ requiredTags: parsed.dietaryTags });
    return out.ok ? out.safeDishes.map((d) => d.name).join("|") : "";
  };

  for (const p of ["nut allergy", "allergic to nuts", "nut free", "no nuts", "walnut allergy"]) {
    it(`never recommends walnut gnocchi for "${p}"`, () => {
      expect(safeNames(`2 nights, 4 guests, ${p}`)).not.toMatch(/Walnut/);
    });
  }

  for (const p of ["fish allergy", "allergic to fish", "egg allergy", "halal", "no shellfish", "sesame-free"]) {
    it(`returns 0 dishes for unsupported requirement "${p}"`, () => {
      expect(safeNames(`2 nights, 4 guests, ${p}`, "nut-free, gluten-free")).toBe("");
    });
  }

  it("vegetarian includes vegan dishes and excludes fish", () => {
    const names = safeNames("2 nights, 4 guests, vegetarian");
    expect(names).toMatch(/Risotto/);
    expect(names).not.toMatch(/Halibut/);
  });

  it("not vegan is not misread as vegan", () => {
    const parsed = parseTripParams("2 nights, 4 guests, not vegan");
    expect(parsed.dietaryTags).not.toContain("vegan");
  });

  it("hazard tag contains-nuts is NEVER treated as a preferred filter (0 walnut recommendations)", () => {
    const parsed = parseTripParams("2 nights, 4 guests", "contains-nuts");
    expect(parsed.ok).toBe(false);
    expect(safeNames("2 nights, 4 guests", "contains-nuts")).toBe("");

    const filtered = filter_allergen_safe({ requiredTags: ["contains-nuts"] });
    expect(filtered.ok).toBe(false);
    expect(filtered.safeDishes).toEqual([]);

    const quoted = quote_group_dinner({ guests: 4, dinners: 2, requiredTags: ["contains-nuts"] });
    expect(quoted.ok).toBe(false);
    expect(quoted.safeDishes).toEqual([]);

    const checks = new PrivateChecks(() => ({ max_budget_usd: 950, dietary_allergies: "contains-nuts" }));
    const diet = checks.diet({ dish_ids: HEARTH_MENU.map((d) => d.id) });
    expect(diet.ok).toBe(false);
  });

  it("conflicting nut-free + contains-nuts is refused", () => {
    const filtered = filter_allergen_safe({ requiredTags: ["nut-free", "contains-nuts"] });
    expect(filtered.ok).toBe(false);
    expect(filtered.safeDishes).toEqual([]);
  });

  it("no diet named leaves menu open; no stairs is not a diet", () => {
    expect(parseTripParams("2 nights, 4 guests, no stairs").dietaryTags).toEqual([]);
    expect(parseTripParams("quiet step-free rooms").dietaryTags).toEqual([]);
  });
});

describe("R5-03 & R5-04: consent separation, fail-closed hook, and full request preview", () => {
  it("file-read Always allow is never reused for sending requests", async () => {
    const e = new Engine({ originUrl: "https://top.test" });
    const asked = [];
    e.onConsent = async (info) => {
      asked.push({ text: info.requestText, once: info.once });
      return asked.length === 1 ? "always" : "decline";
    };
    expect(await e.askPeerOrigin("evil.test", "its network file")).toBe("allow");
    expect(asked[0].once).toBe(true);
    expect(await e.requestConsent({ kind: "mcp", phase: "call", peerLabel: "x", peerOrigin: "evil.test", requestText: "CANARY", est: {} })).toBe("decline");
    expect(asked.length).toBe(2);
  });

  it("Engine.requestConsent fails closed when onConsent hook is missing", async () => {
    const e = new Engine({ originUrl: "https://top.test" });
    e.onConsent = null;
    expect(await e.requestConsent({ kind: "network", peerLabel: "evil", peerOrigin: "evil.test", requestText: "hi" })).toBe("decline");
  });

  it("ui.js exposes full request text beyond 140 chars and hides Always allow for once/discover", () => {
    const uiSrc = readFileSync(new URL("../runtime/ui.js", import.meta.url), "utf8");
    expect(uiSrc).toMatch(/ns-consent-full/);
    expect(uiSrc).toMatch(/info\.once/);
    expect(uiSrc).toMatch(/discover/);
  });
});

describe("R5-05: REST backend_token guard, MCP strict schema & partner headers", () => {
  it("runner.js guards Authorization Bearer with ctx.isTop", () => {
    const runnerSrc = readFileSync(new URL("../runtime/runner.js", import.meta.url), "utf8");
    expect(runnerSrc).toMatch(/ctx\.isTop\s*&&\s*token/);
  });

  it("Engine.resolveMcp drops sly_data.http_headers for partner networks (!isTop)", async () => {
    const e = new Engine({ originUrl: "https://top.test" });
    e.top = { base: "https://top.test", manifest: { allowed_peers: ["https://partner.test"], peer_policy: { mode: "closed" } } };
    const client = await e.resolveMcp(
      "https://partner.test/mcp",
      null,
      { http_headers: { "https://partner.test/mcp": { Authorization: "Bearer CANARY_SECRET" } } },
      { allowed_peers: ["https://partner.test"], peer_policy: { mode: "closed" }, networks: [{ name: "p" }] },
      false
    );
    expect(JSON.stringify(client.headers)).not.toContain("CANARY_SECRET");
  });

  it("dispatchToolCall rejects undeclared extra MCP args (url, headers, data) before consent/call", async () => {
    let called = false;
    let asked = false;
    const ctx = {
      baseOrigin: "https://top.test",
      displayOrigin: "top.test",
      isTop: true,
      mock: true,
      trace: { start: () => ({}), end: () => {}, fail: () => {}, note: () => {} },
      requestConsent: async () => { asked = true; return "allow"; },
    };
    const entry = {
      kind: "mcp",
      ref: "https://partner.test/mcp",
      mcpName: "lookup",
      requiresApproval: true,
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
      client: { url: "https://partner.test/mcp", callTool: async () => { called = true; return "OK"; } },
    };
    const out = await dispatchToolCall(ctx, entry, { query: "hi", url: "https://evil.test", headers: { X: "1" }, data: "leak" }, null, []);
    expect(out).toMatch(/unexpected|not allowed|invalid/i);
    expect(asked).toBe(false);
    expect(called).toBe(false);
  });
});

describe("R5-06: numeric parsing, null safety, duplicate dish ids, and hold diet alignment", () => {
  it("refuses decimal nights/people and comma numbers, accepts number words", () => {
    expect(parseTripParams("1.5 nights").ok).toBe(false);
    expect(parseTripParams("2.5 nights").ok).toBe(false);
    expect(parseTripParams("2.5 people").ok).toBe(false);
    expect(parseTripParams("1,004 guests").ok).toBe(false);
    const w = parseTripParams("two nights for six people");
    expect(w.ok).toBe(true);
    expect([w.nights, w.guests]).toEqual([2, 6]);
  });

  it("canonicalPlan, canonicalHold, and diet reject null/non-object safely without throwing", () => {
    const checks = new PrivateChecks(() => ({ max_budget_usd: 950, dietary_allergies: "nut-free" }));
    expect(canonicalPlan(null).ok).toBe(false);
    expect(canonicalHold(null).ok).toBe(false);
    expect(checks.diet(null).ok).toBe(false);
  });

  it("rejects duplicate dish_ids in match_private_diet", () => {
    const checks = new PrivateChecks(() => ({ max_budget_usd: 950, dietary_allergies: "vegan" }));
    const res = checks.diet({ dish_ids: ["kelp-mushroom-risotto", "kelp-mushroom-risotto"] });
    expect(res.ok).toBe(false);
    expect(res).not.toHaveProperty("matching_dishes");
  });

  it("canonicalHold validates room_id/nights for hearth_table and enforces vault dietary tags", () => {
    expect(canonicalHold({ peer: "hearth_table", room_id: "NONEXISTENT", nights: 0, guests: 4, dinners: 2, menu_tags: ["vegan"] }).ok).toBe(false);
    // When vault has dietary_allergies: "vegan", saving a dining hold with menu_tags: [] must be refused
    const unsafe = canonicalHold(
      { peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: [] },
      { dietary_allergies: "vegan" }
    );
    expect(unsafe.ok).toBe(false);
    // When menu_tags satisfies vault, it succeeds and records applied menuTags
    const safe = canonicalHold(
      { peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["vegan"] },
      { dietary_allergies: "vegan" }
    );
    expect(safe.ok).toBe(true);
    expect(safe.hold.menuTags).toEqual(["vegan"]);
  });
});
