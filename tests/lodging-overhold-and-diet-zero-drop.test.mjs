import { describe, expect, it } from "vitest";
import { parseTripParams } from "../runtime/trip-params.js";

describe("G17 R5r9 lodging over-hold reduction & zero dietary drops (#219)", () => {
  it("allows 20 unambiguous non-food lodging phrases without false holds", () => {
    const cases = [
      ["2 nights for 2 guests, no kitchenette", []],
      ["2 nights for 2 guests, no air conditioning", []],
      ["2 nights for 2 guests, no feather pillows", []],
      ["2 nights for 2 guests, no maid service", []],
      ["2 nights for 2 guests, no resort fees", []],
      ["2 nights for 2 guests, no sofa bed", []],
      ["2 nights for 2 guests, no wake-up call", []],
      ["2 nights for 2 guests, no cancellation fee", []],
      ["2 nights for 2 guests, no basement room", []],
      ["2 nights for 2 guests, no laundry service", []],
      ["2 nights for 2 guests, without cleaning fees", []],
      ["2 nights for 2 guests, no hidden fees and no parking fees", []],
      ["2 nights for 2 guests, no turndown service", []],
      ["2 nights for 2 guests, no down duvet", []],
      ["2 nights for 2 guests, no street-facing room", []],
      ["2 nights for 2 guests, no hair dryer", []],
      ["2 nights for 2 guests, no ironing board", []],
      ["2 nights for 2 guests, no carpeted floors", []],
      ["2 nights for 2 guests, no kitchenette, nut-free", ["nut-free"]],
      ["2 nights for 2 guests, no resort fees, no feather pillows, vegan", ["vegan"]],
    ];
    for (const [prompt, expectTags] of cases) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(true);
      expect(r.mealsHeld, prompt).toBe(false);
      expect(r.dietaryTags, prompt).toEqual(expectTags);
    }
  });

  it("holds novel non-wordlist non-food phrases automatically with hasDietarySignal=false for one-time manual confirmation", () => {
    for (const prompt of [
      "2 nights for 2 guests, no floral wallpaper",
      "2 nights for 2 guests, no harsh lighting",
      "2 nights for 2 guests, no skylight",
      "2 nights for 2 guests, without marble floors",
      "2 nights for 2 guests, no neon sign",
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.needsConfirmation, prompt).toBe(true);
      expect(r.mealsHeld, prompt).toBe(true);
      expect(r.hasDietarySignal, prompt).toBe(false);
    }
  });

  it("never drops any food, allergy, mixed, non-ASCII, or unknown-food restriction (0% drop)", () => {
    const mustHoldWithDietSignal = [
      "2 nights for 2 guests, no kitchenette, sesame",
      "2 nights for 2 guests, no resort fees and shellfish",
      "2 nights for 2 guests, no kitchen",
      "2 nights for 2 guests, no breakfast",
      "2 nights for 2 guests, no room service",
      "2 nights for 2 guests, no minibar",
      "2 nights for 2 guests, no microwave",
      "2 nights for 2 guests, no feather pillows, no peanuts",
      "2 nights for 2 guests, no maid service, peanut-free",
      "2 nights for 2 guests, no air conditioning, no garlic",
      "2 nights for 2 guests, 견과류 알레르기",
      "2 nights for 2 guests, not vegan",
      "2 nights for 2 guests, not vegetarian",
      "2 nights for 2 guests, non-vegan",
      "2 nights for 2 guests, not nut-free",
      "2 nights for 2 guests, not gluten-free",
      "2 nights for 2 guests, not dairy-free",
      "2 nights for 2 guests, keto",
      "2 nights for 2 guests, no shellfish",
      "2 nights for 2 guests, no parking, no truffles",
      "2 nights for 2 guests, no cots or fish",
      "2 nights for 2 guests, no kitchenette, sesame, nut-free",
      "2 nights for 2 guests, nut allergy, quiet room",
      "2 nights for 2 guests, halal",
      "2 nights for 2 guests, kosher",
      "2 nights for 2 guests, no soy",
      "2 nights for 2 guests, eggless",
      "2 nights for 2 guests, no milk",
      "2 nights for 2 guests, no wheat",
    ];
    for (const prompt of mustHoldWithDietSignal) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.mealsHeld, prompt).toBe(true);
      expect(r.hasDietarySignal, prompt).toBe(true);
    }
    for (const prompt of [
      "2 nights for 2 guests, no extra towels, mysteryfood",
      "2 nights for 2 guests, no kitchenette, mysteryfood",
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.mealsHeld, prompt).toBe(true);
    }
  });

  it("blocks unsupported or hazard vault tags even on benign lodging phrases", () => {
    const uns = parseTripParams("2 nights for 2 guests, no kitchenette", "sesame-free");
    expect(uns.ok).toBe(false);
    expect(uns.mealsHeld).toBe(true);
    expect(uns.hasDietarySignal).toBe(true);

    const haz = parseTripParams("2 nights for 2 guests, no kitchenette", "contains-nuts");
    expect(haz.ok).toBe(false);
    expect(haz.hazard).toBe(true);
  });
});
