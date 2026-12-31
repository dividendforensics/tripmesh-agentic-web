import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { parseTripParams } from "../runtime/trip-params.js";
import { READS as rooms } from "../peers/harbor-stay/site-actions.js";
import { READS as dishes } from "../peers/hearth-table/site-actions.js";
import { registerActions as stay } from "../peers/harbor-stay/bridge/bridge-actions.js";
import { registerActions as meal } from "../peers/hearth-table/bridge/bridge-actions.js";

const prefix = "2 nights, 4 guests, ";
for (const clause of ["no connecting doors", "no carpets, quiet street", "no bunk beds or cribs",
  "no valet", "without a pool", "no shuttle and no gym", "no extra towels", "no early checkout",
  "no late arrivals", "no loud music", "without wifi is fine", "no corner room"]) {
  it("leaves the meal unconfirmed for a lodging-only request " + clause, () => {
    expect(parseTripParams(prefix + clause)).toMatchObject({
      ok: true, dietaryTags: [], dietaryConfirmed: false, guests: 4, nights: 2
    });
  });
}
for (const clause of ["no extra towels, sesame", "no extra towels, lychee", "sesame allergy, no extra towels",
  "unknown allergy, no corner room", "no extra towels and fish", "no loud music, contains-nuts",
  "no early checkout, sesame-free", "no late arrivals, not vegan", "no extra towels, peanut-free",
  "no corner room, no shellfish", "no extra towels, fish allergy", "no loud music, fish and eggs"]) {
  it("refuses unverified food conditions alongside travel preferences " + clause, () => {
    expect(parseTripParams(prefix + clause).ok).toBe(false);
  });
}
it("preserves dietary tags and holds unsupported vault data during a lodging request", () => {
  expect(parseTripParams(prefix + "No Extra Towels.", "nut-free")).toMatchObject({
    ok: true, dietaryConfirmed: false, dietaryTags: ["nut-free"]
  });
  expect(parseTripParams(prefix + "no loud music", "sesame-free").ok).toBe(false);
  expect(parseTripParams(prefix + "no late arrivals, nut allergy").dietaryTags).toContain("nut-free");
});
for (const [register, source, names] of [
  [stay, rooms, ["list_rooms", "check_availability", "create_room_hold"]],
  [meal, dishes, ["list_menu", "filter_allergen_safe", "quote_group_dinner"]]
]) {
  it("mirrors only the public read schemas and handlers for " + names[0], () => {
    const actions = [];
    register({register: d => actions.push(d)});
    expect(actions.map(d => d.name)).toEqual(names);
    for (const d of actions) {
      const page = source.find(v => v.name === d.name);
      expect(d).toMatchObject({effect:"read", callerOrigins:["*"], availability:"bridge"});
      expect(d.slyData).toBeUndefined();
      expect(d.execute).toBe(page.execute);
      expect(d.inputSchema).toBe(page.inputSchema);
    }
  });
  it("refuses the whole set before sharing a partial or altered list for " + names[0], () => {
    const backup = source[2];
    try {
      for (const override of [{effect:"write"}, {slyData:["notes"]}, {name:source[0].name},
          {name:"new_action"}, {execute:null}, {inputSchema:{additionalProperties:true}}]) {
        source[2] = {...backup, ...override};
        const actions = [];
        expect(() => register({register: d => actions.push(d)})).toThrow();
        expect(actions).toEqual([]);
      }
    } finally { source[2] = backup; }
  });
}
it("states demo limits on the landing page and near the start of the README", () => {
  for (const path of ["index.html", "README.md"]) {
    const intro = readFileSync(new URL("../" + path, import.meta.url), "utf8").split(/<main|## Architecture/)[0];
    expect(intro).toContain("Synthetic demo only");
    expect(intro).toMatch(/no real bookings or payments|cannot reserve inventory or charge/i);
    expect(intro).toMatch(/allergen safety/i);
  }
});
