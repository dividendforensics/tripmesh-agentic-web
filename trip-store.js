// The one copy of this page's state. The scripted demo, the site actions and the
// assistant mount all import it by this exact URL (no ?v= query).
export function normalizeHoldKey(hold, menuTags = null) {
  const tags = Array.isArray(menuTags)
    ? [...new Set(menuTags.map((t) => String(t ?? "").trim().toLowerCase()).filter(Boolean))].sort()
    : null;
  return JSON.stringify([
    String(hold?.peer ?? "").trim(),
    String(hold?.holdCode ?? "").trim(),
    String(hold?.item ?? "").trim(),
    Number(hold?.estimatedTotalUsd ?? 0),
    tags
  ]);
}

function publicHold(hold) {
  const row = {};
  for (const key of ["peer", "holdCode", "item", "estimatedTotalUsd", "demoOnly", "savedAt"]) {
    if (Object.hasOwn(hold, key) && ["string", "number", "boolean"].includes(typeof hold[key])) {
      row[key] = hold[key];
    }
  }
  return row;
}

export function createTripStore(initialPublicState = null) {
  const state = {
    itinerary: Array.isArray(initialPublicState?.itinerary) ? structuredClone(initialPublicState.itinerary) : [],
    holds: Array.isArray(initialPublicState?.holds) ? initialPublicState.holds.map(publicHold) : [],
    vault: { max_budget_usd: 0, dietary_allergies: "", private_notes: "" },
    budgetEpoch: 0
  };
  // Public snapshots intentionally omit private dining constraints. A match
  // with a restored row is ambiguous, so don't silently add a second hold.
  const restoredKeys = new Set(state.holds.map((h) => normalizeHoldKey(h, null)));
  const holdKeys = new Set();
  const pendingHoldKeys = new Set();
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };

  const hasSavedHold = (hold, menuTags = null) => {
    if (restoredKeys.has(normalizeHoldKey(hold, null))) return true;
    const key = normalizeHoldKey(hold, menuTags);
    if (holdKeys.has(key)) return true;
    return menuTags === null && state.holds.some((h) => normalizeHoldKey(h, null) === key);
  };

  return {
    onChange(fn) { listeners.add(fn); },
    // Never includes the vault, budgetEpoch, holdKeys, or pendingHoldKeys.
    getPublicState() { return { itinerary: structuredClone(state.itinerary), holds: structuredClone(state.holds) }; },
    addItineraryItem(entry) { state.itinerary.push(entry); changed(); },
    hasHold(hold, menuTags = null) { return hasSavedHold(hold, menuTags); },
    isHoldPending(hold, menuTags = null) { return pendingHoldKeys.has(normalizeHoldKey(hold, menuTags)); },
    beginPendingHold(hold, menuTags = null) {
      const key = normalizeHoldKey(hold, menuTags);
      if (hasSavedHold(hold, menuTags)) {
        return { ok: false, duplicate: true, reason: "This identical demo hold is already saved on your board." };
      }
      if (pendingHoldKeys.has(key)) {
        return { ok: false, duplicate: true, inFlight: true, reason: "This identical demo hold is already awaiting confirmation." };
      }
      pendingHoldKeys.add(key);
      let active = true;
      return { ok: true, release() {
        if (!active) return;
        active = false;
        pendingHoldKeys.delete(key);
      } };
    },
    addHold(hold, menuTags = null) {
      const key = normalizeHoldKey(hold, menuTags);
      if (hasSavedHold(hold, menuTags)) return false;
      holdKeys.add(key);
      state.holds.push(publicHold(hold));
      changed();
      return true;
    },
    updateVault(patch) {
      if (!patch || typeof patch !== "object") return;
      if (Object.hasOwn(patch, "max_budget_usd") && patch.max_budget_usd !== state.vault.max_budget_usd) {
        state.budgetEpoch += 1;
      }
      Object.assign(state.vault, patch);
    },
    // For local comparisons only. No action returns these values.
    readVaultLocally() { return { ...state.vault, budgetEpoch: state.budgetEpoch }; }
  };
}

export const tripStore = createTripStore();
