/**
 * TripMesh same-origin site actions (MVP Profile 0.3).
 * All state stays strictly inside browser memory / sessionStorage.
 */
import { getPublicDemoScope } from "./demo-scope.js";
import { tripStore, normalizeHoldKey } from "./trip-store.js";
import { canonicalHold, PrivateChecks, MENU_TAGS } from "./private-checks.js";
import { HARBOR_ROOMS } from "./peers/harbor-stay/site-actions.js";
import { HEARTH_MENU } from "./peers/hearth-table/site-actions.js";

// This page's one set of private answers. site.js approves them; the actions below read them.
export const privateChecks = new PrivateChecks(() => tripStore.readVaultLocally());


export { getPublicDemoScope } from "./demo-scope.js";

export const SITE_ACTIONS = [
  { name: "get_public_demo_scope", purpose: "Read public synthetic demonstration capabilities and limitations; no visitor state.", effect: "read", inputSchema: {type:"object", properties:{}, additionalProperties:false} },
  {
    name: "get_trip_state",
    purpose: "Read the visitor's current itinerary items and confirmed demo holds (private vault fields masked).",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {}
    }
  },
  {
    name: "add_itinerary_item",
    purpose: "Append a day-by-day activity or stop to the visitor's local TripMesh board.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        day: { type: "string" },
        time: { type: "string" },
        title: { type: "string" },
        source: { type: "string" }
      },
      required: ["day", "title"]
    }
  },
  {
    name: "update_private_vault",
    purpose: "Update browser-local private sly_data fields (never sent to external peer networks).",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        max_budget_usd: { type: "number" },
        dietary_allergies: { type: "string" },
        private_notes: { type: "string" }
      }
    }
  },
  {
    name: "save_demo_hold",
    purpose: "Record a simulated lodging or dining demo hold on the local TripMesh board (no payment charged).",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        holdCode: { type: "string" },
        peer: { type: "string" },
        item: { type: "string" },
        estimatedTotalUsd: { type: "number" }
      },
      required: ["holdCode", "peer", "item"]
    }
  },
  {
    name: "export_trip_plan",
    purpose: "Build a shareable JSON snapshot of the itinerary with all sly_data fields stripped.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {}
    }
  }
];

const text = (maxLength, description) => ({ type: "string", minLength: 1, maxLength, description });
const object = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const count = (maximum, description) => ({ type: "integer", minimum: 1, maximum, description });
const dishId = { type: "string", enum: HEARTH_MENU.map((d) => d.id) };
const planFields = {
  room_id: { type: "string", enum: HARBOR_ROOMS.map((r) => r.id), description: "Room id from Harbor Stay." },
  nights: count(30, "Nights."), guests: count(20, "Guests."), dinners: count(30, "Group dinners."),
  menu_tags: { type: "array", maxItems: MENU_TAGS.length, items: { type: "string", enum: MENU_TAGS }, description: "Tags the visitor asked for in the chat, or an empty list." }
};

/** Registers this page's operations with the official browser runtime. */
export function registerActions(actions) {
  const handlers = createSiteActionHandlers(tripStore);
  // Only the board in the visitor's browser needs diet-derived prices and dish choices.
  const publicBoard = state => ({
    ...state,
    itinerary: state.itinerary.map(row => row.source === "hearth_table" ? {...row, title: "Dinner (Hearth Table)"} : row),
    holds: state.holds.map(publicHold)
  });
  function publicHold(hold) {
    if (hold.peer !== "hearth_table") return hold;
    const {estimatedTotalUsd, menuTags, ...summary} = hold;
    return summary;
  }
  actions.register({ name: "get_trip_state", effect: "read", inputSchema: object(), execute: () => publicBoard(handlers.get_trip_state()),
    description: "Read this page's itinerary items and saved demo holds. Never includes the private budget, dietary labels or notes." });
  actions.register({ name: "get_public_demo_scope", effect: "read", inputSchema: object(), execute: () => getPublicDemoScope(),
    description: "Read what this synthetic demo can and cannot do. Call it for questions about the site's limits." });
  // Telling the assistant whether a plan fits cannot be undone, so the visitor agrees to each answer.
  actions.register({ name: "check_private_budget", effect: "irreversible",
    inputSchema: object(planFields, ["room_id", "nights", "guests", "dinners", "menu_tags"]),
    execute: (args) => privateChecks.budget(args),
    description: "Ask the visitor to let you know whether one exact plan fits their private budget. The page works out the totals from the partners' catalogues and returns them with yes or no, never the budget. Ask once, for the plan the visitor wants. Every further plan asks the visitor again." });
  actions.register({ name: "match_private_diet", effect: "read",
    inputSchema: object({ dish_ids: { type: "array", minItems: 1, maxItems: HEARTH_MENU.length, items: dishId, description: "Dish ids from Hearth Table. Give all of them." } }, ["dish_ids"]),
    execute: (args) => privateChecks.diet(args),
    description: "Compare catalogue dishes with the visitor's private dietary labels, on this page. The page reads each dish's tags from the catalogue. Returns the dishes that match every label, never the labels." });
  // Both change the board, which has no undo, so the visitor confirms each one.
  actions.register({ name: "add_itinerary_item", effect: "irreversible",
    inputSchema: object({ day: text(20, "Such as Day 1."), time: text(20, "Such as 15:00."), title: text(160, "What happens.") }, ["day", "title"]),
    execute: (args) => handlers.add_itinerary_item(args),
    description: "Add one stop to the visitor's itinerary on this page. Call it only when the visitor asks. The browser asks them to confirm." });
  const PRIVATE_HOLD_REFUSAL = "This request cannot be confirmed. Ask the visitor to review it on this page.";
  actions.register({ name: "save_demo_hold", effect: "irreversible",
    inputSchema: object({ peer: { type: "string", enum: ["harbor_stay", "hearth_table"], description: "Which partner's sample to hold." }, ...planFields }, ["peer", "room_id", "nights", "guests", "dinners", "menu_tags"]),
    execute: (args) => {
      const pub = canonicalHold(args, null);
      if (!pub.ok) return pub;
      if (pub.hold.peer === "hearth_table") {
        const hold = canonicalHold(args, tripStore.readVaultLocally());
        if (!hold.ok) return { ok: false, reason: PRIVATE_HOLD_REFUSAL };
        const receipt = handlers.save_demo_hold(hold.hold, { menuTags: hold.hold.menuTags ?? null });
        return receipt.ok ? { ok: true, hold: publicHold(receipt.hold) } : { ok: false, reason: PRIVATE_HOLD_REFUSAL };
      }
      const receipt = handlers.save_demo_hold(pub.hold, { menuTags: null });
      return receipt.ok ? { ok: true, hold: publicHold(receipt.hold) } : receipt;
    },
    description: "Save one simulated hold on this page's board. Give the visitor's whole plan and which partner's part to hold. The page works out the code and total. It books and charges nothing. Call it only when the visitor asks. The browser asks them to confirm." });
  actions.register({ name: "export_trip_plan", effect: "read", inputSchema: object(), execute: () => publicBoard(handlers.export_trip_plan()),
    description: "Read a shareable snapshot of the itinerary and holds, without private fields." });
}

export function createSiteActionHandlers(stateStore) {
  const savedHoldKeys = new Set();
  return {
    get_public_demo_scope() { return getPublicDemoScope(); },
    get_trip_state() {
      const state = stateStore.getPublicState();
      return {
        ok: true,
        itineraryCount: state.itinerary.length,
        holdsCount: state.holds.length,
        itinerary: state.itinerary,
        holds: state.holds
      };
    },

    add_itinerary_item(args) {
      if (!args?.day || !args?.title) {
        return { ok: false, reason: "Missing required fields: day and title." };
      }
      const entry = {
        id: `it-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        day: String(args.day),
        time: args.time ? String(args.time) : "Flexible",
        title: String(args.title),
        source: args.source ? String(args.source) : "tripmesh_concierge"
      };
      stateStore.addItineraryItem(entry);
      return { ok: true, added: entry };
    },

    update_private_vault(args) {
      const patch = {};
      if (typeof args?.max_budget_usd === "number" && Number.isFinite(args.max_budget_usd)) {
        patch.max_budget_usd = args.max_budget_usd;
      }
      if (typeof args?.dietary_allergies === "string") {
        patch.dietary_allergies = args.dietary_allergies;
      }
      if (typeof args?.private_notes === "string") {
        patch.private_notes = args.private_notes;
      }
      stateStore.updateVault(patch);
      return { ok: true, updatedFields: Object.keys(patch) };
    },

    save_demo_hold(args, options = null) {
      if (!args?.holdCode || !args?.peer || !args?.item) {
        return { ok: false, reason: "Missing required fields: holdCode, peer, item." };
      }
      const menuTags = Array.isArray(options?.menuTags)
        ? options.menuTags
        : (Array.isArray(args?.menuTags) ? args.menuTags : null);
      const hold = {
        holdCode: String(args.holdCode),
        peer: String(args.peer),
        item: String(args.item),
        estimatedTotalUsd: Number(args.estimatedTotalUsd ?? 0),
        demoOnly: true,
        savedAt: new Date().toISOString()
      };
      const key = normalizeHoldKey(hold, menuTags);
      const dupReason = "This identical demo hold is already saved on your board.";
      if (typeof stateStore.hasHold === "function") {
        if (stateStore.hasHold(hold, menuTags)) return { ok: false, duplicate: true, reason: dupReason };
      } else if (
        savedHoldKeys.has(key) ||
        (menuTags === null && (stateStore.getPublicState?.().holds || []).some((h) => normalizeHoldKey(h, null) === key))
      ) {
        return { ok: false, duplicate: true, reason: dupReason };
      }
      const added = stateStore.addHold(hold, menuTags);
      if (added === false) return { ok: false, duplicate: true, reason: dupReason };
      savedHoldKeys.add(key);
      return { ok: true, hold };
    },

    export_trip_plan() {
      const state = stateStore.getPublicState();
      return {
        ok: true,
        exportedAt: new Date().toISOString(),
        privacyNote: "All private sly_data fields (budget cap, personal notes, API keys) were excluded.",
        itinerary: state.itinerary,
        holds: state.holds
      };
    }
  };
}
