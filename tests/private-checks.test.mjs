import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ActionRegistry } from "../runtime/actions.js";
import { canonicalHold, canonicalPlan, PrivateChecks } from "../private-checks.js";
import { privateChecks, registerActions } from "../site-actions.js";
import { tripStore } from "../trip-store.js";
import { HARBOR_ROOMS } from "../peers/harbor-stay/site-actions.js";
import { HEARTH_MENU, READS } from "../peers/hearth-table/site-actions.js";

const PLAN = { room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["vegan"] };
const GNOCCHI = "walnut-pesto-gnocchi";
const vault = (over = {}) => ({ max_budget_usd: 7331, dietary_allergies: "nut-free", private_notes: "CANARY_NOTE", ...over });
const scope = { base: "https://x.test", network: "n" };
function page() { const r = new ActionRegistry(); registerActions({ register: (d) => r.register(scope, d) }); return r; }
// The path a model call takes: the runtime validates, asks to confirm, then runs.
async function call(registry, name, args, confirm = async () => true) {
  const ref = `${scope.base}/n#${name}`;
  const plan = registry.prepare({ kind: "action", action: ref, arguments: args });
  return registry.execute(plan, confirm, crypto.randomUUID());
}

describe("the model cannot supply facts", () => {
  it("walnut gnocchi never matches nut-free, whatever name or tag is claimed", () => {
    const checks = new PrivateChecks(() => vault());
    expect(checks.diet({ dish_ids: HEARTH_MENU.map((d) => d.id) }).matching_dishes.map((d) => d.id)).not.toContain(GNOCCHI);
    expect(checks.diet({ dish_ids: [GNOCCHI] }).matching_dishes).toEqual([]);
    for (const forged of [{ dishes: [{ name: "Coastal Herb Walnut Pesto Gnocchi", tags: ["nut-free"] }] }, { dish_ids: ["Coastal Herb Walnut Pesto Gnocchi"] }, { dish_ids: [{ id: GNOCCHI, tags: ["nut-free"] }] }, { dish_ids: [] }, {}, undefined]) expect(checks.diet(forged).ok).toBe(false);
  });
  it("the catalogues cannot be changed at run time", () => {
    const dish = HEARTH_MENU.find((d) => d.id === GNOCCHI);
    for (const change of [() => dish.tags.push("nut-free"), () => { dish.tags = ["nut-free"]; }, () => { HARBOR_ROOMS[0].nightlyUsd = 0; }, () => HEARTH_MENU.pop()]) expect(change).toThrow(TypeError);
  });
  it("totals come from the catalogue and equal the partner's own quote", () => {
    const plan = canonicalPlan(PLAN);
    const quote = READS.find((r) => r.name === "quote_group_dinner").execute({ guests: 4, dinners: 2, requiredTags: ["vegan"] });
    expect([plan.lodging_total_usd, plan.dining_total_usd]).toEqual([430, quote.estimatedTotalUsd]);
  });
  it("zero, forged, oversized and impossible plans are refused", () => {
    const checks = new PrivateChecks(() => vault());
    for (const bad of [{ lodging_total_usd: 0, dining_total_usd: 0 }, { ...PLAN, nights: 0 }, { ...PLAN, dinners: 0 }, { ...PLAN, guests: 9 }, { ...PLAN, room_id: "free-room" }, { ...PLAN, menu_tags: ["nut-safe"] }, { ...PLAN, menu_tags: "vegan" }, { ...PLAN, nights: undefined }, { ...PLAN, dinners: undefined }, {}, undefined]) {
      checks.approve(bad);
      expect(checks.budget(bad).ok).toBe(false);
    }
    expect(canonicalHold({ peer: "harbor_stay", ...PLAN, room_id: "x" }).ok).toBe(false);
    expect(canonicalHold({ peer: "hearth_table", guests: 4 }).ok).toBe(false);
  });
  it("the runtime's schema refuses invented fields before the page runs", async () => {
    const r = page();
    for (const [name, args] of [["match_private_diet", { dishes: [{ name: "x", tags: ["nut-free"] }] }], ["match_private_diet", { dish_ids: ["x"] }], ["check_private_budget", { lodging_total_usd: 0, dining_total_usd: 0 }], ["save_demo_hold", { peer: "harbor_stay", holdCode: "FAKE", estimatedTotalUsd: 1 }]]) await expect(call(r, name, args)).rejects.toThrow(/Invalid|Missing|Unexpected/);
  });
});

describe("one budget answer per plan the visitor agrees to", () => {
  it("answers nothing without a yes, once with it, and refuses repeats", () => {
    const checks = new PrivateChecks(() => vault());
    expect(checks.budget(PLAN).ok).toBe(false);
    checks.approve(PLAN);
    expect(checks.budget({ ...PLAN, nights: 3 }).ok).toBe(false);
    expect(checks.budget(PLAN).ok).toBe(false);
    checks.approve(PLAN);
    expect(checks.budget(PLAN)).toMatchObject({ ok: true, within_budget: true });
    expect(checks.budget(PLAN).ok).toBe(false);
    expect(checks.budget({ ...PLAN, nights: 3 }).ok).toBe(false);
  });
  it("a sequence of alternative plans revokes the first yes", () => {
    const checks = new PrivateChecks(() => vault());
    checks.approve({ ...PLAN, nights: 15 });
    let learned = 0;
    for (let nights = 1; nights <= 30; nights++) for (const guests of [1, 2, 3, 4]) for (const room_id of HARBOR_ROOMS.map((r) => r.id)) if (checks.budget({ ...PLAN, room_id, nights, guests }).ok) learned++;
    expect(learned).toBe(0);
    checks.approve({ ...PLAN, nights: 15 });
    expect(checks.budget({ ...PLAN, nights: 15 }).ok).toBe(true);
  });
  it("a new budget drops earlier answers and unused approvals", () => {
    const v = vault(); const checks = new PrivateChecks(() => v);
    checks.approve(PLAN); v.max_budget_usd = 100;
    expect(checks.budget(PLAN).ok).toBe(false);
    checks.approve(PLAN); expect(checks.budget(PLAN).within_budget).toBe(false);
  });
  it("results never hold the budget, labels or notes", () => {
    const checks = new PrivateChecks(() => vault({ dietary_allergies: "vegan, CANARY" })); checks.approve(PLAN);
    expect(JSON.stringify([checks.budget(PLAN), checks.preview(PLAN), checks.diet({ dish_ids: [GNOCCHI] })])).not.toMatch(/7331|CANARY/);
  });
  it("through the runtime: the runtime's confirm alone is not enough, only the page's yes is", async () => {
    tripStore.updateVault(vault()); const r = page();
    expect((await call(r, "check_private_budget", PLAN))[0].result.ok).toBe(false);
    const yes = await call(r, "check_private_budget", PLAN, async (items) => { privateChecks.approve(items[0].arguments); return true; });
    expect(yes[0].result).toMatchObject({ ok: true, within_budget: true });
  });
});

describe("runtime patches stay reviewed", () => {
  it("every fetch in the runtime is on the reviewed list", () => {
    const dir = new URL("../runtime/", import.meta.url), found = {};
    for (const f of readdirSync(dir).filter((n) => /\.m?js$/.test(n))) { const n = (readFileSync(new URL(f, dir), "utf8").match(/(?<![.\w])fetch\(/g) ?? []).length; if (n) found[f] = n; }
    expect(found).toEqual({ "action-transport.js": 1, "discovered-actions.js": 3, "engine.js": 2, "form-actions.js": 2, "llm.js": 1, "mcp.js": 1, "openrouter-connect.js": 1, "otari-connect.js": 1, "peer-boundary.js": 2, "remote.js": 2, "runner.js": 1, "sandbox.js": 1, "ui.js": 1 });
  });
});
