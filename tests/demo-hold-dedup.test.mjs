import { describe, expect, it, vi } from "vitest";
import { AgenticWebRuntime } from "../runtime/agentic-runtime.js";
import { ActionRegistry } from "../runtime/actions.js";
import { createTripStore, tripStore } from "../trip-store.js";
import { createSiteActionHandlers, registerActions } from "../site-actions.js";
import { canonicalHold } from "../private-checks.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeCustomMemoryStore(initialHolds = []) {
  const state = {
    itinerary: [],
    holds: structuredClone(initialHolds),
    vault: { max_budget_usd: 950, dietary_allergies: "nut-free", private_notes: "SECRET_NOTE" },
    budgetEpoch: 1,
  };
  return {
    getPublicState: () => ({ itinerary: structuredClone(state.itinerary), holds: structuredClone(state.holds) }),
    addItineraryItem: (e) => state.itinerary.push(e),
    addHold: (h) => state.holds.push(h),
    updateVault: (p) => Object.assign(state.vault, p),
    readVaultLocally: () => ({ ...state.vault, budgetEpoch: state.budgetEpoch }),
  };
}

describe("F01 identical demo hold deduplication (G17-R8-HOLD-01)", () => {
  it("blocks identical repeat holds for harbor_stay and hearth_table on createTripStore and custom stores", () => {
    const store = createTripStore();
    store.updateVault({ max_budget_usd: 950, dietary_allergies: "nut-free", private_notes: "SECRET_NOTE" });
    const handlers = createSiteActionHandlers(store);

    const stay = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: [] });
    expect(stay.ok).toBe(true);
    expect(handlers.save_demo_hold(stay.hold).ok).toBe(true);
    expect(handlers.save_demo_hold(stay.hold)).toMatchObject({ ok: false, duplicate: true });
    expect(store.addHold({ ...stay.hold, demoOnly: true })).toBe(false);
    expect(store.getPublicState().holds).toHaveLength(1);

    const dine = canonicalHold({ peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: ["nut-free"] }, store.readVaultLocally());
    expect(dine.ok).toBe(true);
    expect(handlers.save_demo_hold(dine.hold, { menuTags: dine.hold.menuTags }).ok).toBe(true);
    expect(handlers.save_demo_hold(dine.hold, { menuTags: ["NUT-FREE"] })).toMatchObject({ ok: false, duplicate: true });
    expect(store.getPublicState().holds).toHaveLength(2);

    // Custom memory store without hasHold/beginPendingHold also deduplicates
    const custom = makeCustomMemoryStore();
    const customHandlers = createSiteActionHandlers(custom);
    expect(customHandlers.save_demo_hold(stay.hold).ok).toBe(true);
    expect(customHandlers.save_demo_hold(stay.hold)).toMatchObject({ ok: false, duplicate: true });
    expect(custom.getPublicState().holds).toHaveLength(1);
  });

  it("blocks concurrent in-flight confirmations and saves only one hold", async () => {
    const store = createTripStore();
    const handlers = createSiteActionHandlers(store);
    const gate = deferred();
    const confirm = vi.fn(() => gate.promise);
    const runtime = new AgenticWebRuntime({ requestWriteConfirmation: confirm });
    const stay = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: [] });
    const def = { name: "save_demo_hold", purpose: "Save hold", effect: "write" };

    const attempt = async () => {
      const lock = store.beginPendingHold(stay.hold, null);
      if (!lock.ok) return lock;
      try {
        return await runtime.executeLocalAction(def, handlers.save_demo_hold, stay.hold);
      } finally {
        lock.release();
      }
    };

    const p1 = attempt();
    const p2 = attempt();
    expect(await p2).toMatchObject({ ok: false, duplicate: true, inFlight: true });
    expect(confirm).toHaveBeenCalledTimes(1);
    gate.resolve(true);
    expect((await p1).ok).toBe(true);
    expect(store.getPublicState().holds).toHaveLength(1);
  });

  it("releases lock on normal cancel and on revoke during pending confirm so re-approval succeeds", async () => {
    const store = createTripStore();
    const handlers = createSiteActionHandlers(store);
    const stay = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: [] });
    const def = { name: "save_demo_hold", purpose: "Save hold", effect: "write" };

    // 1) Normal cancel
    let approveNext = false;
    const rt = new AgenticWebRuntime({ requestWriteConfirmation: async () => approveNext });
    const runAttempt = async () => {
      const lock = store.beginPendingHold(stay.hold, null);
      if (!lock.ok) return lock;
      try { return await rt.executeLocalAction(def, handlers.save_demo_hold, stay.hold); }
      finally { lock.release(); }
    };
    expect((await runAttempt()).cancelled).toBe(true);
    expect(store.getPublicState().holds).toHaveLength(0);
    expect(store.isHoldPending(stay.hold, null)).toBe(false);

    // 2) Revoke while pending
    const gate = deferred();
    const rtRevoke = new AgenticWebRuntime({ requestWriteConfirmation: () => gate.promise });
    const lockRev = store.beginPendingHold(stay.hold, null);
    const pRev = (async () => {
      try { return await rtRevoke.executeLocalAction(def, handlers.save_demo_hold, stay.hold); }
      finally { lockRev.release(); }
    })();
    await Promise.resolve();
    rtRevoke.revokeReadGrants();
    gate.resolve(true);
    expect(await pRev).toMatchObject({ ok: false, cancelled: true, revoked: true });
    expect(store.getPublicState().holds).toHaveLength(0);
    expect(store.isHoldPending(stay.hold, null)).toBe(false);

    // 3) Re-approve succeeds
    approveNext = true;
    expect((await runAttempt()).ok).toBe(true);
    expect(store.getPublicState().holds).toHaveLength(1);
  });

  it("does not falsely block different guests, nights, or dining menuTags, and never leaks private fields", () => {
    const store = createTripStore();
    store.updateVault({ max_budget_usd: 950, dietary_allergies: "nut-free", private_notes: "SECRET_NOTE" });
    const handlers = createSiteActionHandlers(store);
    const traceEvents = [];
    const rt = new AgenticWebRuntime({ onTrace: (e) => traceEvents.push(e) });

    // Same holdCode (HS-CED-2N) with different guests (2 vs 4) + different nights (3)
    const s2g2n = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: [] });
    const s4g2n = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: [] });
    const s2g3n = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 3, guests: 2, dinners: 2, menu_tags: [] });
    expect(s2g2n.hold.holdCode).toBe(s4g2n.hold.holdCode);
    expect(handlers.save_demo_hold(s2g2n.hold).ok).toBe(true);
    expect(handlers.save_demo_hold(s4g2n.hold).ok).toBe(true);
    expect(handlers.save_demo_hold(s2g3n.hold).ok).toBe(true);

    // Same holdCode (HT-2G-2D, $112) with different menuTags (nut-free vs dairy-free)
    const dNut = canonicalHold({ peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: ["nut-free"] }, { dietary_allergies: "nut-free" });
    const dDairy = canonicalHold({ peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: ["dairy-free"] }, { dietary_allergies: "dairy-free" });
    expect(dNut.hold.holdCode).toBe(dDairy.hold.holdCode);
    expect(handlers.save_demo_hold(dNut.hold, { menuTags: dNut.hold.menuTags }).ok).toBe(true);
    expect(handlers.save_demo_hold(dDairy.hold, { menuTags: dDairy.hold.menuTags }).ok).toBe(true);
    expect(handlers.save_demo_hold(dNut.hold, { menuTags: ["nut-free"] })).toMatchObject({ ok: false, duplicate: true });
    expect(store.getPublicState().holds).toHaveLength(5);

    const leaked = JSON.stringify([store.getPublicState(), handlers.export_trip_plan(), rt.trace]);
    expect(leaked).not.toMatch(/nut-free|dairy-free|menuTags|holdKeys|pendingHoldKeys|SECRET_NOTE|budgetEpoch/i);
  });

  it("restores prior holds safely across createTripStore restart and pre-seeded custom store", () => {
    const first = createTripStore();
    const h1 = createSiteActionHandlers(first);
    const stay = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 2, dinners: 2, menu_tags: [] });
    const stayOther = canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: [] });
    expect(h1.save_demo_hold(stay.hold).ok).toBe(true);

    const restored = createTripStore(first.getPublicState());
    const h2 = createSiteActionHandlers(restored);
    expect(h2.save_demo_hold(stay.hold)).toMatchObject({ ok: false, duplicate: true });
    expect(h2.save_demo_hold(stayOther.hold).ok).toBe(true);
    expect(restored.getPublicState().holds).toHaveLength(2);

    const seededCustom = makeCustomMemoryStore(first.getPublicState().holds);
    const h3 = createSiteActionHandlers(seededCustom);
    expect(h3.save_demo_hold(stay.hold)).toMatchObject({ ok: false, duplicate: true });
    expect(h3.save_demo_hold(stayOther.hold).ok).toBe(true);
    expect(seededCustom.getPublicState().holds).toHaveLength(2);

    // Fresh store starts clean
    expect(createTripStore().getPublicState().holds).toHaveLength(0);
  });

  it("official assistant registerActions save_demo_hold rejects identical repeats without leaking private data", async () => {
    tripStore.updateVault({ max_budget_usd: 950, dietary_allergies: "nut-free", private_notes: "CANARY_PRIV" });
    const reg = new ActionRegistry();
    const scope = { base: "https://x.test", network: "tripmesh_concierge" };
    registerActions({ register: (d) => reg.register(scope, d) });
    const saveEntry = [...reg.entries.values()].find((e) => e.name === "save_demo_hold");
    const uniquePlan = { peer: "hearth_table", room_id: "lantern-loft", nights: 4, guests: 3, dinners: 4, menu_tags: ["nut-free"] };

    const r1 = await saveEntry.execute(uniquePlan);
    expect(r1.ok).toBe(true);
    expect(JSON.stringify(r1)).not.toMatch(/nut-free|menuTags|estimatedTotalUsd|CANARY_PRIV|holdKeys/i);

    const r2 = await saveEntry.execute(uniquePlan);
    expect(r2).toEqual({ ok: false, reason: "This request cannot be confirmed. Ask the visitor to review it on this page." });
    expect(Object.hasOwn(r2, "duplicate")).toBe(false);
    expect(JSON.stringify(r2)).not.toMatch(/nut-free|menuTags|estimatedTotalUsd|CANARY_PRIV|holdKeys|already saved/i);

    const stayPlan = { peer: "harbor_stay", room_id: "lantern-loft", nights: 4, guests: 3, dinners: 4, menu_tags: [] };
    const s1 = await saveEntry.execute(stayPlan);
    expect(s1.ok).toBe(true);
    const s2 = await saveEntry.execute(stayPlan);
    expect(s2).toMatchObject({ ok: false, duplicate: true });
  });
});
