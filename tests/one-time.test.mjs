import { it, expect } from "vitest";
import { PrivateChecks } from "../private-checks.js";
import { filter_allergen_safe, quote_group_dinner } from "../peers/hearth-table/site-actions.js";

const a = {room_id:"cedar-suite", nights:2, guests:4, dinners:2, menu_tags:["vegan"]};
const b = {...a, guests:2, dinners:4};
const fresh = () => new PrivateChecks(() => ({max_budget_usd:950}));
const snapshot = seen => ({...seen, plan_key:seen.plan.plan_key});
it("invalidates a pending dialog across a reverted plan", () => {
  const c=fresh(), ticket=snapshot(c.beginReview(a));
  c.preview(b); c.preview(a);
  expect(c.approve(a,ticket)).toBe(false);
  expect(c.budget(a).ok).toBe(false);
});
it("invalidates stale copies of the same dialog", () => {
  const c=fresh(), first=snapshot(c.beginReview(a)), second=snapshot(c.beginReview(a));
  expect(c.approve(a,first)).toBe(false);
  expect(c.approve(a,second)).toBe(true);
  expect(c.budget(a).ok).toBe(true);
  expect(c.approve(a,second)).toBe(false);
  expect(c.budget(a).ok).toBe(false);
});
it.each([null, {}, {requiredTags:[null]}, {requiredTags:[""]}, {requiredTags:[["vegan"]]}])(
  "declines an ambiguous dietary input %#", value => {
    expect(filter_allergen_safe(value).ok).toBe(false);
    expect(quote_group_dinner(value)).toMatchObject({ok:false,safeDishes:[]});
  }
);
