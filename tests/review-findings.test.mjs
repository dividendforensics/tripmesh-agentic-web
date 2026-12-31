import { describe, it, expect } from "vitest";
import { parseTripParams } from "../runtime/trip-params.js";
import { Engine } from "../runtime/engine.js";
import { filter_allergen_safe } from "../peers/hearth-table/site-actions.js";
const dishes = (p, v = "") => filter_allergen_safe({ requiredTags: parseTripParams(p, v).dietaryTags }).safeDishes.map((d) => d.name).join("|");
describe("walkthrough never drops a named allergy or diet", () => {
  for (const p of ["nut allergy", "allergic to nuts", "nut free", "no nuts", "walnut allergy"]) it(p, () => expect(dishes(`2 nights, 4 guests, ${p}`)).not.toMatch(/Walnut/));
  for (const p of ["fish allergy", "allergic to fish", "egg allergy", "halal", "no shellfish"]) it(`${p}: no menu tag, so no dish`, () => expect(dishes(`2 nights, 4 guests, ${p}`, "nut-free, gluten-free")).toBe(""));
  it("vegetarian: vegan dishes included, fish excluded", () => { const d = dishes("2 nights, 4 guests, vegetarian"); expect(d).toMatch(/Risotto/); expect(d).not.toMatch(/Halibut/); });
  it("no diet named: whole menu; no stairs is not a diet", () => { expect(parseTripParams("2 nights, 4 guests, no stairs").dietaryTags).toEqual([]); expect(parseTripParams("quiet step-free rooms").dietaryTags).toEqual([]); });
  it("counts are read whole or refused", () => { expect(parseTripParams("2.5 nights").ok).toBe(false); expect(parseTripParams("1,004 guests").ok).toBe(false); const w = parseTripParams("two nights for six people"); expect([w.nights, w.guests]).toEqual([2, 6]); });
});
describe("a yes to loading a file is not a yes to sending requests", () => {
  it("asks again before a request goes to that host, whatever button was pressed", async () => {
    const e = new Engine({ originUrl: "https://top.test" }); const asked = [];
    e.onConsent = async (info) => { asked.push(info.requestText); return asked.length === 1 ? "always" : "decline"; };
    expect(await e.askPeerOrigin("evil.test", "its network file")).toBe("allow");
    expect(await e.requestConsent({ kind: "mcp", peerLabel: "x", peerOrigin: "evil.test", requestText: "CANARY", est: {} })).toBe("decline");
    expect(asked.length).toBe(2);
  });
});
