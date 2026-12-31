import { afterEach, describe, expect, it } from "vitest";
import { ActionRegistry } from "../runtime/actions.js";
import { parseTripParams } from "../runtime/trip-params.js";
import { tripStore } from "../trip-store.js";
import { registerActions } from "../site-actions.js";
import { review } from "../site.js";

const ORIGIN = "https://tripmesh.local.test";
const UNIFORM_REFUSAL = "This request cannot be confirmed. Ask the visitor to review it on this page.";
const SIGNAL_222_CASES = [
  {
    "group": "lodging",
    "phrase": "no kitchenette",
    "expectedOk": true,
    "expectedMealsHeld": false,
    "expectedHasDietarySignal": null
  },
  {
    "group": "lodging",
    "phrase": "no resort fees",
    "expectedOk": true,
    "expectedMealsHeld": false,
    "expectedHasDietarySignal": null
  },
  {
    "group": "lodging",
    "phrase": "no maid service",
    "expectedOk": true,
    "expectedMealsHeld": false,
    "expectedHasDietarySignal": null
  },
  {
    "group": "lodging",
    "phrase": "no feather pillows",
    "expectedOk": true,
    "expectedMealsHeld": false,
    "expectedHasDietarySignal": null
  },
  {
    "group": "lodging",
    "phrase": "no air conditioning",
    "expectedOk": true,
    "expectedMealsHeld": false,
    "expectedHasDietarySignal": null
  },
  {
    "group": "unknown lodging",
    "phrase": "no floral wallpaper",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": false
  },
  {
    "group": "unknown lodging",
    "phrase": "no skylight",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": false
  },
  {
    "group": "dietary",
    "phrase": "not vegan",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no kitchenette, not vegan",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no resort fees, not vegetarian",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "not vegetarian",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no resort fees and shellfish",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no soy",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no air conditioning, no garlic",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no peanuts",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "sesame allergy",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "no feather pillows, fish allergy",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  },
  {
    "group": "dietary",
    "phrase": "nut allergy, quiet room",
    "expectedOk": false,
    "expectedMealsHeld": true,
    "expectedHasDietarySignal": true
  }
];

function makeSaveAction() {
  const reg = new ActionRegistry();
  const scope = { base: ORIGIN, network: "tripmesh_concierge" };
  registerActions({ register: (d) => reg.register(scope, d) });
  return [...reg.entries.values()].find((e) => e.name === "save_demo_hold");
}

async function probeReview(args, decision) {
  let dialogCalls = 0;
  let lastDialog = null;
  globalThis.location = { origin: ORIGIN };
  const yes = await review(
    [{ origin: ORIGIN, action: "save_demo_hold", arguments: args }],
    async () => { throw new Error("unexpected runtimeReview"); },
    async (opts) => {
      dialogCalls++;
      lastDialog = opts;
      return typeof decision === "function" ? decision(opts) : decision;
    }
  );
  return { dialogCalls, lastDialog, yes };
}

describe("G17 dining hold diet-tag oracle indistinguishability (Claude #225 P2-1)", () => {
  const origLocation = globalThis.location;
  afterEach(() => {
    globalThis.location = origLocation;
    tripStore.updateVault({ max_budget_usd: 0, dietary_allergies: "", private_notes: "" });
  });

  it("Vector (a): saved dining hold after vault clear opens dialog uniformly and hides duplicate flag", async () => {
    const save = makeSaveAction();
    tripStore.updateVault({ max_budget_usd: 1500, dietary_allergies: "nut-free", private_notes: "SECRET_ORACLE_A" });
    const base = { peer: "hearth_table", room_id: "cedar-suite", nights: 5, guests: 2, dinners: 5 };
    const saved = await save.execute({ ...base, menu_tags: ["nut-free"] });
    expect(saved.ok).toBe(true);
    expect(JSON.stringify(saved)).not.toMatch(/nut-free|menuTags|estimatedTotalUsd|SECRET_ORACLE_A/i);

    tripStore.updateVault({ dietary_allergies: "" });
    const probes = [["vegan"], ["dairy-free"], ["nut-free"], []];
    const declineResults = [];
    for (const tags of probes) {
      const r = await probeReview({ ...base, menu_tags: tags }, false);
      expect(r.dialogCalls).toBe(1);
      expect(r.yes).toBe(false);
      declineResults.push({ dialogCalls: r.dialogCalls, yes: r.yes });
      if (tags.length === 1 && tags[0] === "nut-free") {
        expect(r.lastDialog.details["Local notice"]).toMatch(/already saved/i);
      }
    }
    expect(declineResults.every((x) => x.dialogCalls === 1 && x.yes === false)).toBe(true);

    // Accepting the duplicate returns the uniform refusal without duplicate: true
    const dupAccept = await probeReview({ ...base, menu_tags: ["nut-free"] }, true);
    expect(dupAccept.dialogCalls).toBe(1);
    expect(dupAccept.yes).toBe(true);
    const dupExec = await save.execute({ ...base, menu_tags: ["nut-free"] });
    expect(dupExec).toEqual({ ok: false, reason: UNIFORM_REFUSAL });
    expect(Object.hasOwn(dupExec, "duplicate")).toBe(false);
  });

  it("Vector (b): active vault labels do not differentiate dialog opening or refusal payloads", async () => {
    const save = makeSaveAction();
    tripStore.updateVault({ max_budget_usd: 1500, dietary_allergies: "nut-free", private_notes: "SECRET_ORACLE_B" });
    const base = { peer: "hearth_table", room_id: "lantern-loft", nights: 6, guests: 2, dinners: 6 };

    // Wrong and matching tags all open the dialog identically when visitor declines
    for (const tags of [["vegan"], ["nut-free"], ["gluten-free"]]) {
      const r = await probeReview({ ...base, menu_tags: tags }, false);
      expect(r.dialogCalls).toBe(1);
      expect(r.yes).toBe(false);
      if (tags[0] !== "nut-free") {
        expect(r.lastDialog.details["Local notice"]).toMatch(/does not match your local dietary labels/i);
      } else {
        expect(r.lastDialog.details["Local notice"]).toBeUndefined();
      }
    }

    // Wrong tags return byte-identical refusal payloads
    const wrong1 = await save.execute({ ...base, menu_tags: ["vegan"] });
    const wrong2 = await save.execute({ ...base, menu_tags: ["gluten-free"] });
    expect(wrong1).toEqual({ ok: false, reason: UNIFORM_REFUSAL });
    expect(wrong2).toEqual(wrong1);

    // Matching tag succeeds and strips private fields
    const right = await save.execute({ ...base, menu_tags: ["nut-free"] });
    expect(right.ok).toBe(true);
    expect(JSON.stringify(right)).not.toMatch(/nut-free|menuTags|estimatedTotalUsd|SECRET_ORACLE_B/i);
    // Repeat of the newly saved matching tag yields the exact same uniform refusal
    const repeat = await save.execute({ ...base, menu_tags: ["nut-free"] });
    expect(repeat).toEqual(wrong1);
  });

  it("handles concurrent pending dining hold without pre-dialog oracle throw and releases lock on decline", async () => {
    const save = makeSaveAction();
    tripStore.updateVault({ max_budget_usd: 1500, dietary_allergies: "nut-free" });
    const plan = { peer: "hearth_table", room_id: "driftwood-studio", nights: 7, guests: 2, dinners: 7, menu_tags: ["nut-free"] };
    globalThis.location = { origin: ORIGIN };

    let releaseFirst;
    const firstGate = new Promise((res) => { releaseFirst = res; });
    let firstOpened;
    const openedPromise = new Promise((res) => { firstOpened = res; });

    const p1 = review(
      [{ origin: ORIGIN, action: "save_demo_hold", arguments: plan }],
      async () => { throw new Error("unexpected"); },
      async () => { firstOpened(); return firstGate; }
    );
    await openedPromise;

    // Concurrent second call still opens dialog (no pre-dialog throw!)
    const r2 = await probeReview(plan, false);
    expect(r2.dialogCalls).toBe(1);
    expect(r2.lastDialog.details["Local notice"]).toMatch(/awaiting confirmation/i);

    // Decline first -> lock released -> subsequent attempt opens cleanly without pending notice
    releaseFirst(false);
    expect(await p1).toBe(false);

    const r3 = await probeReview(plan, true);
    expect(r3.dialogCalls).toBe(1);
    expect(r3.lastDialog.details["Local notice"]).toBeUndefined();
    expect((await save.execute(plan)).ok).toBe(true);
  });

  it("public-invalid dining hold args still fail pre-dialog without consulting vault", async () => {
    tripStore.updateVault({ dietary_allergies: "nut-free" });
    await expect(
      probeReview({ peer: "hearth_table", room_id: "nonexistent-room", nights: 2, guests: 2, dinners: 2, menu_tags: ["nut-free"] }, false)
    ).rejects.toThrow(/Harbor Stay catalogue/i);
    await expect(
      probeReview({ peer: "hearth_table", room_id: "cedar-suite", nights: 1.5, guests: 2, dinners: 2, menu_tags: ["nut-free"] }, false)
    ).rejects.toThrow(/whole numbers/i);
  });

  it("re-verifies all 18 Astra #224 G17_SIGNAL_222.json cases including all 4 not-vegan/not-vegetarian phrases", () => {
    expect(SIGNAL_222_CASES).toHaveLength(18);
    for (const c of SIGNAL_222_CASES) {
      const res = parseTripParams(`2 guests 2 nights cedar-suite $1200, ${c.phrase}`, "");
      expect(res.ok, c.phrase).toBe(c.expectedOk);
      expect(Boolean(res.mealsHeld), c.phrase).toBe(c.expectedMealsHeld);
      if (c.expectedHasDietarySignal !== null) {
        expect(res.hasDietarySignal, c.phrase).toBe(c.expectedHasDietarySignal);
      }
    }
  });
});
