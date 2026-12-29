/**
 * TripMesh same-origin site actions (MVP Profile 0.3).
 * All state stays strictly inside browser memory / sessionStorage.
 */

export function getPublicDemoScope() {
  return { ok: true, demoOnly: true, source: "TripMesh synthetic demonstration", capabilities: ["sample lodging comparison", "sample menu-tag filtering", "private local budget calculation on the visitor's own page"], limitations: ["No real bookings or payment", "No live supplier inventory", "No access to another visitor's itinerary, notes, budget or API keys", "Menu tags are synthetic and not a real allergy-safety guarantee"] };
}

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

export function createSiteActionHandlers(stateStore) {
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

    save_demo_hold(args) {
      if (!args?.holdCode || !args?.peer || !args?.item) {
        return { ok: false, reason: "Missing required fields: holdCode, peer, item." };
      }
      const hold = {
        holdCode: String(args.holdCode),
        peer: String(args.peer),
        item: String(args.item),
        estimatedTotalUsd: Number(args.estimatedTotalUsd ?? 0),
        demoOnly: true,
        savedAt: new Date().toISOString()
      };
      stateStore.addHold(hold);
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
