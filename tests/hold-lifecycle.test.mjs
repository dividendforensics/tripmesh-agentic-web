import { describe, it, expect } from "vitest";
import { createTripStore } from "../trip-store.js";
import { createSiteActionHandlers } from "../site-actions.js";
import { canonicalHold } from "../private-checks.js";

function dinner(menu_tags, guests = 2) {
  const result = canonicalHold({
    peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests, dinners: 2, menu_tags
  });
  expect(result.ok).toBe(true);
  return result.hold;
}

describe("Private meal selection and hold lifecycle", () => {
  it("projects only public hold fields on insertion and restore", () => {
    const input = { ...dinner(["nut-free"]), private_notes: "SYNTHETIC_PRIVATE" };
    const store = createTripStore();
    expect(store.addHold(input, input.menuTags)).toBe(true);
    const other = createTripStore({ holds: [input] });
    input.item = "CHANGED";
    for (const item of [store, other]) {
      expect(item.getPublicState().holds).toHaveLength(1);
      expect(JSON.stringify(item.getPublicState())).not.toMatch(/CHANGED|menuTags|nut-free|private_notes|SYNTHETIC_PRIVATE/);
    }
  });
  for (const tags of [[], ["nut-free"], ["dairy-free"]]) {
    it("checks the public snapshot without exporting private data " + tags.join(), () => {
      const source = createTripStore();
      const meal = dinner(tags);
      expect(createSiteActionHandlers(source).save_demo_hold(meal).ok).toBe(true);
      const doc = source.getPublicState();
      expect(JSON.stringify(doc)).not.toMatch(/menuTags|nut-free|dairy-free|holdKeys|vault/i);
      const restored = createTripStore(JSON.parse(JSON.stringify(doc)));
      expect(restored.beginPendingHold(meal, tags).ok).toBe(false);
      const actions = createSiteActionHandlers(restored);
      expect(actions.save_demo_hold(meal)).toMatchObject({ok:false,duplicate:true});
      expect(restored.getPublicState().holds).toHaveLength(1);
      expect(actions.save_demo_hold(dinner(tags, 4)).ok).toBe(true);
    });
  }
  it("retains a new lock if a previous cancelled operation cleans up twice", () => {
    const store = createTripStore();
    const meal = dinner(["nut-free"]);
    const begin = () => store.beginPendingHold(meal, meal.menuTags);
    const first = begin();
    expect(first.ok).toBe(true);
    expect(JSON.stringify(first)).not.toContain("nut-free");
    first.release();
    const next = begin();
    expect(next.ok).toBe(true);
    first.release();
    expect(begin()).toMatchObject({ok:false, inFlight:true});
    next.release();
    expect(store.isHoldPending(meal, meal.menuTags)).toBe(false);
  });
  it("preserves live distinctions and defers ambiguity after export", () => {
    const a = dinner(["nut-free"]), b = dinner(["dairy-free"]);
    const store = createTripStore();
    const actions = createSiteActionHandlers(store);
    expect(actions.save_demo_hold(a).ok).toBe(true);
    const copy = createTripStore(store.getPublicState());
    expect(actions.save_demo_hold(b).ok).toBe(true);
    expect(createSiteActionHandlers(copy).save_demo_hold(b).ok).toBe(false);
  });
});
