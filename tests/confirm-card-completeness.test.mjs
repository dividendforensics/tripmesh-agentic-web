import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseTripParams } from "../runtime/trip-params.js";

const CLAUDE_248_CASES = [
  ["no candles, no cinnamon", "cinnamon"],
  ["no hot tub, no liver", "liver"],
  ["no roommates and no lychee", "lychee"],
  ["no hairdryer, jackfruit makes me ill", "jackfruit"],
  ["no crowds, no gelatine", "gelatine"],
  ["no neighbours, no rhubarb", "rhubarb"],
  ["no roommates, no offal", "offal"],
  ["no key cards, no wasabi", "wasabi"],
  ["no hairdryer, papaya makes me ill", "papaya"],
  ["no taxi pickup, lentils upset my stomach", "lentils"],
  ["no hot tub, we keep Lent on Fridays", "lent"],
  ["no key cards, my son swells up from mango", "mango"],
  ["no roommates, onions give me cramps", "onions"],
  ["no candles, I break out from pineapple", "pineapple"],
  ["no crowds, coriander gives me a rash", "coriander"],
  ["no motorway views, my mum is on a renal plan", "renal"],
  ["no front desk calls, tomatoes are trouble for me", "tomatoes"],
  ["no hairdryer, I pass out from quinoa", "quinoa"],
  ["no taxi pickup, bananas make my throat itch", "bananas"],
  ["no windowless rooms, grandma only has soft purees", "purees"],
];

describe("G17 confirmation card completeness (Claude #248 P1)", () => {
  it("never offers the non-dietary button while omitting any food part across all 20 #248 cases", () => {
    let hidden = 0;
    for (const [tail, foodWord] of CLAUDE_248_CASES) {
      const r = parseTripParams(`2 nights, 4 guests, ${tail}`, "");
      expect(r.ok, tail).toBe(false);
      expect(r.mealsHeld, tail).toBe(true);
      const offered = Boolean(r.mealsHeld && !r.hazard && !r.hasDietarySignal && r.allClausesAccountedFor === true && (r.unsupportedConditions?.length ?? 0) > 0);
      const shown = JSON.stringify(r.unsupportedConditions ?? []).toLowerCase().includes(foodWord);
      if (offered && !shown) hidden++;
    }
    expect(hidden).toBe(0);
  });

  it("holds jackfruit makes me ill (mixed and standalone) with allClausesAccountedFor=false and button disabled", () => {
    for (const p of [
      "2 nights, 4 guests, no hairdryer, jackfruit makes me ill",
      "2 nights, 4 guests, jackfruit makes me ill",
    ]) {
      const r = parseTripParams(p, "");
      expect(r.ok, p).toBe(false);
      expect(r.mealsHeld, p).toBe(true);
      expect(r.allClausesAccountedFor, p).toBe(false);
      expect(r.canMarkNonDietary, p).toBe(false);
      expect(r.unsupportedConditions.join(" ").toLowerCase(), p).toContain("jackfruit makes me ill");
      expect(r.reason.toLowerCase(), p).toContain("jackfruit makes me ill");
    }
  });

  it("holds completely unseen non-wordlist unparsed clauses without offering the non-dietary button", () => {
    for (const [p, clause] of [
      ["2 nights, 4 guests, no hairdryer, zorblax bothers grandma", "zorblax bothers grandma"],
      ["2 nights, 4 guests, no floral wallpaper, blargle is off limits", "blargle is off limits"],
    ]) {
      const r = parseTripParams(p, "");
      expect(r.ok, p).toBe(false);
      expect(r.mealsHeld, p).toBe(true);
      expect(r.allClausesAccountedFor, p).toBe(false);
      expect(r.canMarkNonDietary, p).toBe(false);
      expect(r.unsupportedConditions.join(" ").toLowerCase(), p).toContain(clause);
    }
  });

  it("keeps legitimate unknown lodging phrases recoverable when every clause is accounted for", () => {
    for (const p of [
      "2 nights, 4 guests, no taxi pickup",
      "2 nights for 2 guests, no floral wallpaper",
      "2 nights, 4 guests, no skylight",
    ]) {
      const r = parseTripParams(p, "");
      expect(r.ok, p).toBe(false);
      expect(r.mealsHeld, p).toBe(true);
      expect(r.hasDietarySignal, p).toBe(false);
      expect(r.allClausesAccountedFor, p).toBe(true);
      expect(r.canMarkNonDietary, p).toBe(true);
    }
  });

  it("app.js displays exact request verbatim and gates confirm-non-dietary on allClausesAccountedFor === true", () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), "app.js"), "utf8");
    expect(src).toContain("Your exact request:");
    expect(src).toContain("params.allClausesAccountedFor === true");
    expect(src).toContain("originalPrompt: prompt");
  });
});
