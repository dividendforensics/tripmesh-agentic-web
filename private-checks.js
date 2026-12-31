// Compares plans with the visitor's private values, on this page.
//
// The model chooses only which catalogue records to look up. Names, tags, prices and totals
// always come from the frozen catalogues, so an invented tag or total changes nothing.
import { HARBOR_ROOMS, check_availability, create_room_hold } from "./peers/harbor-stay/site-actions.js";
import { HEARTH_MENU, CATALOG_VERSION, SAFE_DIETARY_TAGS, validateDietaryTags, quote_group_dinner } from "./peers/hearth-table/site-actions.js";
import { splitVaultDietaryLabels } from "./runtime/trip-params.js";

export const MENU_TAGS = [...SAFE_DIETARY_TAGS];
export { CATALOG_VERSION };

const MAX_GUESTS = 20;
const MAX_NIGHTS = 30;
const MAX_DINNERS = 30;

const refuse = (reason) => ({ ok: false, reason });
// Keep all vault-dependent refusals indistinguishable in model-visible receipts.
function refusePrivate() {
  if (typeof document !== "undefined" && typeof CustomEvent === "function") {
    document.dispatchEvent(new CustomEvent("tripmesh-private-check"));
  }
  return refuse("This request cannot be confirmed. Ask the visitor to review it on this page.");
}
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// Every number must be given. The catalogue functions have defaults that would fill a gap silently.
const countIn = (n, max) => Number.isInteger(n) && n > 0 && n <= max;
const tagsOk = (tags) => Array.isArray(tags) && tags.every((t) => typeof t === "string" && MENU_TAGS.includes(t));

export function planKey(plan) {
  return JSON.stringify([
    CATALOG_VERSION,
    plan.room_id,
    plan.nights,
    plan.guests,
    plan.dinners,
    [...new Set(plan.tags)].sort()
  ]);
}

function lodging({ room_id, nights, guests }) {
  const room = HARBOR_ROOMS.find((r) => r.id === room_id);
  if (!room) return refuse("That room is not in the Harbor Stay catalogue.");
  if (!countIn(nights, MAX_NIGHTS) || !countIn(guests, MAX_GUESTS)) {
    return refuse(`Give nights as 1–${MAX_NIGHTS} and guests as 1–${MAX_GUESTS} whole numbers.`);
  }
  const found = check_availability({ guests, nights });
  if (!found.ok) return refuse(found.reason);
  const match = found.matches.find((r) => r.id === room_id);
  return match ? { ok: true, name: room.name, total: match.totalUsd } : refuse(`${room.name} sleeps at most ${room.maxGuests}.`);
}

function dining({ guests, dinners, menu_tags }) {
  if (!Array.isArray(menu_tags)) return refuse("Give menu_tags as an array of positive safe menu tags.");
  const checked = validateDietaryTags(menu_tags);
  if (!checked.ok) return refuse(checked.reason);
  if (!tagsOk(checked.normalized)) return refuse("Those are not tags on the Hearth Table menu.");
  if (!countIn(guests, MAX_GUESTS) || !countIn(dinners, MAX_DINNERS)) {
    return refuse(`Give guests as 1–${MAX_GUESTS} and dinners as 1–${MAX_DINNERS} whole numbers.`);
  }
  const quote = quote_group_dinner({ guests, dinners, requiredTags: checked.normalized });
  return quote.ok ? { ok: true, code: quote.holdCode, total: quote.estimatedTotalUsd, tags: checked.normalized } : refuse(quote.reason);
}

/** Works out one plan from the catalogues, or says why it is not a real plan. */
export function canonicalPlan(args) {
  if (!isObj(args)) return refuse("Plan arguments must be an object.");
  if (Object.keys(args).some(k => !["room_id","nights","guests","dinners","menu_tags"].includes(k))) {
    return refuse("Unrecognized field. This catalogue supports undated sample plans only.");
  }
  const room = lodging(args);
  if (!room.ok) return room;
  const meals = dining(args);
  if (!meals.ok) return meals;
  const { room_id, nights, guests, dinners } = args;
  const base = {
    ok: true,
    catalog_version: CATALOG_VERSION,
    room_id,
    room: room.name,
    nights,
    guests,
    dinners,
    tags: [...new Set(meals.tags)],
    lodging_total_usd: room.total,
    dining_total_usd: meals.total,
    total_usd: room.total + meals.total
  };
  return { ...base, plan_key: planKey(base) };
}

/** Works out one simulated hold from the catalogues. Optionally verifies against the local vault's dietary labels. */
export function canonicalHold(args, vault = null) {
  if (!isObj(args)) return refuse("Hold arguments must be an object.");
  if (Object.keys(args).some(k => !["peer","room_id","nights","guests","dinners","menu_tags"].includes(k))) {
    return refuse("Unknown hold field. No dated booking is supported.");
  }
  if (args.peer === "harbor_stay") {
    const room = lodging(args);
    if (!room.ok) return room;
    const hold = create_room_hold({ roomId: args.room_id, nights: args.nights });
    if (!hold.ok) return hold;
    return {
      ok: true,
      hold: {
        holdCode: hold.holdCode,
        peer: "harbor_stay",
        item: `${room.name}, ${args.nights} night(s), ${args.guests} guest(s)`,
        estimatedTotalUsd: room.total
      }
    };
  }
  if (args.peer === "hearth_table") {
    // Validate the full plan consistency including room_id/nights/guests when provided or required.
    const room = lodging(args);
    if (!room.ok) return room;
    if (!Array.isArray(args.menu_tags)) {
      return refuse("Give menu_tags explicitly (empty list if none) when saving a Hearth Table hold.");
    }
    const meals = dining(args);
    if (!meals.ok) return meals;
    // If local vault has dietary restrictions, refuse a dining hold that drops, misses, or conflicts with them.
    if (isObj(vault)) {
      const vaultLabels = splitVaultDietaryLabels(vault.dietary_allergies);
      if (vaultLabels.length > 0) {
        const checkedVault = validateDietaryTags(vaultLabels);
        if (!checkedVault.ok) return refusePrivate();
        const unsupported = checkedVault.normalized.filter((t) => !MENU_TAGS.includes(t));
        if (unsupported.length > 0) {
          return refusePrivate();
        }
        const missing = checkedVault.normalized.filter((t) => !meals.tags.includes(t));
        if (missing.length > 0) {
          return refusePrivate();
        }
      }
    }
    return {
      ok: true,
      hold: {
        holdCode: meals.code,
        peer: "hearth_table",
        item: `${args.guests} guest(s), ${args.dinners} dinner(s)`,
        menuTags: [...meals.tags],
        estimatedTotalUsd: meals.total
      }
    };
  }
  return refuse("Unknown partner.");
}

/** One approval permits one answer. Never cache a private verdict for another call. */
export class PrivateChecks {
  constructor(readVault) {
    this.readVault = readVault;
    this.revision = 0;
    this.reset(null, 0);
  }

  invalidate() {
    this.revision++;
    this.active = null;
    this.grant = null;
  }

  reset(cap, epoch = 0) {
    this.cap = cap;
    this.budgetEpoch = epoch;
    this.answersGiven = 0;
    this.invalidate();
  }

  currentCap() {
    const v = this.readVault() ?? {};
    const cap = v.max_budget_usd;
    const epoch = Number.isSafeInteger(v.budgetEpoch) ? v.budgetEpoch : 0;
    if (!Object.is(cap, this.cap) || epoch !== this.budgetEpoch) this.reset(cap, epoch);
    return Number.isFinite(cap) && cap > 0 ? cap : null;
  }

  preview(args) {
    const plan = canonicalPlan(args);
    const cap = this.currentCap();
    if (!plan.ok || !cap) {
      this.invalidate();
      return plan.ok ? refuse("No valid budget was set on this page.") : plan;
    }
    if (this.active !== plan.plan_key) {
      this.invalidate();
      this.active = plan.plan_key;
    }
    return { ok: true, plan, revision: this.revision, budgetEpoch: this.budgetEpoch,
      answersGiven: this.answersGiven };
  }

  beginReview(args) {
    // A new dialog supersedes any pending dialog, including the same tuple.
    this.invalidate();
    return this.preview(args);
  }

  approve(args, expected = null) {
    const seen = this.preview(args);
    if (!seen.ok) return false;
    if (expected !== null && expected !== undefined) {
      if (!isObj(expected) || expected.plan_key !== seen.plan.plan_key ||
          expected.budgetEpoch !== seen.budgetEpoch || expected.revision !== seen.revision) return false;
    }
    this.grant = seen.plan.plan_key;
    this.revision++; // dismiss any duplicate callback
    return true;
  }

  budget(args) {
    const seen = this.preview(args);
    if (!seen.ok) return seen;
    const yes = seen.plan.plan_key === this.grant;
    this.invalidate(); // synchronous before any result is returned
    if (!yes) return refuse("The visitor has not approved this request.");
    const { lodging_total_usd, dining_total_usd, total_usd } = seen.plan;
    this.answersGiven++;
    return { ok: true, lodging_total_usd, dining_total_usd, total_usd, within_budget: total_usd <= this.cap };
  }

  diet(args) {
    if (!isObj(args) || !Array.isArray(args.dish_ids) || !args.dish_ids.length) {
      return refuse("Give dish ids from the Hearth Table catalogue.");
    }
    const uniqueIds = [...new Set(args.dish_ids)];
    if (uniqueIds.length !== args.dish_ids.length) return refuse("Duplicate dish id.");
    const dishes = uniqueIds.map((id) => HEARTH_MENU.find((d) => d.id === id));
    if (dishes.includes(undefined)) return refuse("One of those dishes is not in the Hearth Table catalogue.");
    const vault = this.readVault() ?? {};
    const labels = splitVaultDietaryLabels(vault.dietary_allergies);
    if (!labels.length) return refusePrivate();
    const checked = validateDietaryTags(labels);
    if (!checked.ok) return refusePrivate();
    if (checked.normalized.some((t) => !MENU_TAGS.includes(t))) return refusePrivate();
    const matching = dishes.filter((d) => checked.normalized.every((l) => d.tags.includes(l)));
    return {
      ok: true,
      matching_dishes: matching.map(({ id, name }) => ({ id, name })),
      note: "Sample menu labels only, not an allergy safety guarantee."
    };
  }
}
