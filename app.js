import "./components/agentic-consent-inspector.js";
import { parseTripParams } from "./runtime/trip-params.js";
import { canonicalHold } from "./private-checks.js";
import { AgenticWebRuntime, validateManifest, validateNetwork } from "./runtime/agentic-runtime.js";
import { tripStore } from "./trip-store.js";
import { SITE_ACTIONS, createSiteActionHandlers } from "./site-actions.js";
import { check_availability, create_room_hold } from "./peers/harbor-stay/site-actions.js";
import { filter_allergen_safe, quote_group_dinner } from "./peers/hearth-table/site-actions.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Keys saved by the earlier version of this page are no longer used.
for (const name of ["tripmesh_router", "tripmesh_model", "tripmesh_api_key"]) sessionStorage.removeItem(name);

const actionHandlers = createSiteActionHandlers(tripStore);
const inspector = document.getElementById("inspector");
const chatLog = document.getElementById("chat-log");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const peerUrlInput = document.getElementById("peer-url-input");
const peerStatus = document.getElementById("peer-status");
const selfCheckEl = document.getElementById("self-check");

const runtime = new AgenticWebRuntime({
  maxSteps: 10,
  maxPeerCalls: 6,
  onTrace(event) {
    inspector.addEvent(event);
    inspector.setBudget(runtime.stepCount, runtime.maxSteps);
  },
  onBudget(used, max) {
    inspector.setBudget(used, max);
  },
  requestConsent(detail) {
    const answer = inspector.requestConsent(detail);
    inspector.scrollIntoView({ block: "center" });
    return answer;
  },
  async requestWriteConfirmation(detail) {
    const localSection =
      detail.localDetails && typeof detail.localDetails === "object"
        ? "\n\nLocal confirmation details (not stored in public state or export):\n" +
          Object.entries(detail.localDetails)
            .map(([k, v]) => `- ${k}: ${String(v ?? "")}`)
            .join("\n")
        : "";
    return window.confirm(
      `Confirm local site action '${detail.actionName}'?\n\n${detail.purpose}${localSection}\n\nArgs: ${JSON.stringify(detail.args, null, 2)}`
    );
  }
});

let activePlanEpoch = 0;
let activePeerInspectEpoch = 0;
const activeCardLockers = new Set();

function lockActiveCards(msg) {
  for (const lock of [...activeCardLockers]) {
    lock(msg);
  }
  activeCardLockers.clear();
}

function invalidateActiveWalkthrough(msg) {
  activePlanEpoch += 1;
  invalidateConfirmedDietSession();
  lockActiveCards(msg);
}

inspector.addEventListener("revoke-reads", () => {
  activePeerInspectEpoch += 1;
  invalidateActiveWalkthrough("Permissions were revoked. Start a new request to continue.");
  runtime.revokeReadGrants();
});

function readVaultFromDom() {
  tripStore.updateVault({
    max_budget_usd: Number(document.getElementById("vault-budget").value) || 0,
    dietary_allergies: document.getElementById("vault-allergies").value.trim(),
    private_notes: document.getElementById("vault-notes").value.trim()
  });
  return tripStore.readVaultLocally();
}

// Shows a refused or over-budget step in the walkthrough instead of failing silently.
async function runVisibly(step) {
  try {
    await step();
  } catch (err) {
    appendAgentMessage("TripMesh walkthrough", `<p>Stopped: ${escapeHtml(err.message)} Run the walkthrough again to start over.</p>`);
  }
}

function renderBoards() {
  const state = tripStore.getPublicState();
  const holdsEl = document.getElementById("holds-list");
  holdsEl.innerHTML =
    state.holds.length === 0
      ? `<div class="empty-msg">No demo holds saved yet. Run a retreat scenario to generate verified options.</div>`
      : state.holds
          .map(
            (h) => `<div class="mini-item">
              <strong>${escapeHtml(h.holdCode)}</strong> · ${escapeHtml(h.peer)}<br/>
              ${escapeHtml(h.item)} — $${escapeHtml(h.estimatedTotalUsd)} <em>(demo)</em>
            </div>`
          )
          .join("");

  const itEl = document.getElementById("itinerary-list");
  itEl.innerHTML =
    state.itinerary.length === 0
      ? `<div class="empty-msg">Empty itinerary.</div>`
      : state.itinerary
          .map(
            (item) => `<div class="mini-item">
              <strong>${escapeHtml(item.day)} · ${escapeHtml(item.time)}</strong><br/>
              ${escapeHtml(item.title)}
            </div>`
          )
          .join("");
}

function appendUserMessage(text) {
  const div = document.createElement("div");
  div.className = "msg user";
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function appendAgentMessage(sender, htmlBody) {
  const div = document.createElement("div");
  div.className = "msg agent";
  div.innerHTML = `<div class="msg-meta">${escapeHtml(sender)}</div>${htmlBody}`;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
  if (chatLog.childElementCount > 1) chatLog.closest(".chat-card").scrollIntoView({ block: "nearest" });
  return div;
}

function renderCruseTable(title, columns, rows) {
  const head = columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="cruse-card">
    <div class="cruse-title">${escapeHtml(title)}</div>
    <table class="cruse-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  </div>`;
}

async function runSelfConformanceCheck() {
  const checks = [
    { label: "Root TripMesh", manifest: "./agent-manifest.json" },
    { label: "Peer: Harbor Stay", manifest: "./peers/harbor-stay/agent-manifest.json" },
    { label: "Peer: Hearth Table", manifest: "./peers/hearth-table/agent-manifest.json" }
  ];
  const lines = [];
  for (const target of checks) {
    try {
      const mRes = await fetch(target.manifest, { redirect: "error" });
      const manifest = await mRes.json();
      const mc = validateManifest(manifest);
      const entry = manifest.networks[0];
      const netUrl = new URL(entry.hocon, new URL(target.manifest, window.location.href)).toString();
      // This runs on page load, before any question, so it reads this site's own files only.
      if (new URL(netUrl).origin !== location.origin) throw new Error("the network file is on another site, so it was not read");
      const nRes = await fetch(netUrl, { redirect: "error" });
      const network = await nRes.json();
      const nc = validateNetwork(network, entry.front_man);
      const ok = mc.ok && nc.ok;
      lines.push(
        `<div class="${ok ? "check-ok" : "check-bad"}">${ok ? "✓" : "✕"} ${escapeHtml(target.label)} · ${ok ? "definition checks passed" : "Check failed"}</div>`
      );
    } catch (err) {
      lines.push(`<div class="check-bad">✕ ${escapeHtml(target.label)} · ${escapeHtml(err.message)}</div>`);
    }
  }
  selfCheckEl.innerHTML = lines.join("");
}

async function inspectExternalPeer(peerUrl) {
  const inspectId = ++activePeerInspectEpoch;
  const grantAtStart = runtime.grantVersion;
  const isStaleInspect = () => inspectId !== activePeerInspectEpoch || grantAtStart !== runtime.grantVersion;
  runtime.resetBudgets();
  peerStatus.textContent = "Requesting consent & checking MVP Profile 0.3 conformance...";
  const slyData = readVaultFromDom();
  try {
    const result = await runtime.inspectPeer(peerUrl, {
      slyData,
      allowedSlyFields: [],
      purpose: "Inspect peer manifest, verify MVP Profile 0.3 conformance, and read front agent metadata."
    });
    if (isStaleInspect() || result.revoked) {
      if (result.revoked && grantAtStart !== runtime.grantVersion && inspectId === activePeerInspectEpoch - 1) {
        peerStatus.innerHTML = `<span class="bad">Permission revoked. Delayed response discarded.</span>`;
      }
      return;
    }
    if (result.declined) {
      peerStatus.innerHTML = `<span class="bad">Permission declined or revoked. No further requests will be sent.</span>`;
      appendAgentMessage("TripMesh Concierge", `<p>I stopped the check for <code>${escapeHtml(result.ref.origin)}</code>.</p>`);
      return;
    }
    if (!result.ok) {
      peerStatus.innerHTML = `<span class="bad">✕ ${escapeHtml(result.reason)}</span>`;
      return;
    }
    peerStatus.innerHTML = `<span class="ok">✓ Connected ${escapeHtml(result.ref.networkName)}</span> (${result.latencyMs}ms · Conformant: ${result.conformanceOk ? "YES" : "NO"})`;
    const allChecks = [...result.manifestCheck.checks, ...result.networkCheck.checks];
    const rows = allChecks.map((c) => [c.ok ? "✓ PASS" : "✕ FAIL", c.label, c.detail]);
    const tableHtml = renderCruseTable(
      `Peer Conformance · ${result.ref.networkName}`,
      ["Status", "Rule", "Detail"],
      rows
    );
    appendAgentMessage(
      `${result.entry.front_man} (${result.ref.origin})`,
      `<p>Loaded declarative peer network <code>${escapeHtml(result.ref.networkName)}</code> in <strong>${result.latencyMs}ms</strong>. Your private fields (<code>${escapeHtml(result.redactedKeys.join(", "))}</code>) were blocked before dispatch.</p>${tableHtml}`
    );
  } catch (err) {
    if (isStaleInspect()) return;
    peerStatus.innerHTML = `<span class="bad">✕ ${escapeHtml(err.message)}</span>`;
  }
}

const SAMPLE_DIET_TAGS = ["vegan", "vegetarian", "gluten-free", "nut-free", "dairy-free"];
let confirmedDietEpoch = 0;
let confirmedDietarySession = null;

function invalidateConfirmedDietSession() {
  confirmedDietEpoch += 1;
  confirmedDietarySession = null;
}

function renderDietaryConfirmCard(params, reasonText, opts = {}) {
  const cardEpoch = activePlanEpoch;
  const allowUnrestricted = Boolean(opts.allowUnrestricted);
  const promptKey = String(opts.promptKey || "");
  const supported = Array.isArray(params.supportedTags)
    ? params.supportedTags
    : (Array.isArray(params.interpretedTags) ? params.interpretedTags : []);
  const unsupported = Array.isArray(params.unsupportedConditions) ? params.unsupportedConditions : [];
  const mealsHeld = Boolean(opts.mealsHeld || params.mealsHeld || unsupported.length > 0);
  const summary = supported.length
    ? supported.join(", ")
    : (allowUnrestricted ? "none (select tags or confirm no dietary restrictions)" : "none");
  const unsupportedHtml = mealsHeld
    ? `<p class="helper" style="color:#c2492a;"><strong>Unsupported / unconfirmed conditions (dining held):</strong> ${escapeHtml(unsupported.length ? unsupported.join(", ") : "unverified dietary wording in request")}. Hearth Table menu, dinner quote, and dinner hold are blocked so no condition is dropped.</p>`
    : "";
  const boxes = SAMPLE_DIET_TAGS.map((tag) =>
    `<label style="display:inline-flex;align-items:center;gap:4px;margin-right:10px;font-size:12px;">` +
      `<input type="checkbox" data-diet-tag="${escapeHtml(tag)}"${supported.includes(tag) ? " checked" : ""}${mealsHeld ? " disabled" : ""} /> ${escapeHtml(tag)}` +
    `</label>`
  ).join("");
  const initVault = opts.slyData || readVaultFromDom();
  const initVaultRaw = initVault.dietary_allergies
    ? initVault.dietary_allergies.split(/[,;\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
    : [];
  const vaultHasUnsupported = initVaultRaw.some((t) => t.startsWith("contains-") || !SAMPLE_DIET_TAGS.includes(t));
  const originalPrompt = String(opts.originalPrompt || "").trim();
  const requestHtml = originalPrompt
    ? `<p class="helper"><strong>Your exact request:</strong> ${escapeHtml(originalPrompt)}</p>`
    : "";
  const canMarkNonDietary = Boolean(mealsHeld && !params.hazard && !params.hasDietarySignal && params.allClausesAccountedFor === true && unsupported.length > 0 && !vaultHasUnsupported);
  const nonDietaryBtnHtml = canMarkNonDietary
    ? `<button type="button" class="choice-btn" data-act="confirm-non-dietary">Not a dietary request (${escapeHtml(unsupported.join(", "))}) — check menus (${supported.length ? escapeHtml(supported.join(", ")) : "current vault tags"})</button>`
    : "";
  const continueBtnHtml = mealsHeld
    ? ""
    : `<button type="button" class="choice-btn" data-act="confirm-diet-continue">Confirm: no dietary restrictions &amp; continue</button>`;
  const el = appendAgentMessage(
    "TripMesh Concierge · Confirmation required",
    `<p>${escapeHtml(reasonText)}</p>` +
    requestHtml +
    `<p class="helper"><strong>Reflected sample dietary tags (local only):</strong> ${escapeHtml(summary)}</p>` +
    unsupportedHtml +
    `<div style="margin:8px 0;">${boxes}</div>` +
    `<div class="choice-row">` +
      continueBtnHtml +
      nonDietaryBtnHtml +
      `<button type="button" class="choice-btn" data-act="confirm-lodging-only">Check lodging only (skip menu)</button>` +
      `<button type="button" class="choice-btn" data-act="confirm-diet-cancel">Keep held (cancel)</button>` +
    `</div>`
  );
  const confirmBtn = el.querySelector('[data-act="confirm-diet-continue"]');
  const nonDietaryBtn = el.querySelector('[data-act="confirm-non-dietary"]');
  const lodgingOnlyBtn = el.querySelector('[data-act="confirm-lodging-only"]');
  const cancelBtn = el.querySelector('[data-act="confirm-diet-cancel"]');
  const tagInputs = [...el.querySelectorAll("input[data-diet-tag]")];
  let warningNote = null;
  const showWarning = (msg) => {
    if (!warningNote) {
      warningNote = document.createElement("p");
      warningNote.className = "helper";
      warningNote.style.color = "#c2492a";
      el.appendChild(warningNote);
    }
    warningNote.textContent = msg;
  };
  const updateConfirmLabel = () => {
    if (!confirmBtn) return;
    const selected = tagInputs.filter((i) => i.checked).map((i) => i.getAttribute("data-diet-tag"));
    const latestVault = readVaultFromDom();
    const vaultRaw = latestVault.dietary_allergies
      ? latestVault.dietary_allergies.split(/[,;\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
      : [];
    const active = [...new Set([...vaultRaw.filter((t) => SAMPLE_DIET_TAGS.includes(t)), ...selected])];
    confirmBtn.textContent = active.length
      ? `Confirm sample tags (${active.join(", ")}) & continue`
      : (allowUnrestricted ? "Confirm: no dietary restrictions & continue" : "Select positive sample tags to continue");
  };
  for (const input of tagInputs) input.addEventListener("change", updateConfirmLabel);
  updateConfirmLabel();
  let locked = false;
  const lockCard = (msg) => {
    if (locked) return;
    locked = true;
    activeCardLockers.delete(lockCard);
    for (const input of el.querySelectorAll("input, button")) input.disabled = true;
    const note = document.createElement("p");
    note.className = "helper";
    note.textContent = msg;
    el.appendChild(note);
  };
  activeCardLockers.add(lockCard);
  cancelBtn.addEventListener("click", () => {
    invalidateConfirmedDietSession();
    lockCard("Held: no menu, quote, or demo hold was created.");
  });
  lodgingOnlyBtn.addEventListener("click", () => runVisibly(async () => {
    if (locked || cardEpoch !== activePlanEpoch) return;
    const latestVault = readVaultFromDom();
    invalidateConfirmedDietSession();
    lockCard("Confirmed locally: checking lodging only (no menu, dinner quote, or dinner hold).");
    await runConfirmedTripParams({
      ok: true,
      guests: params.guests,
      nights: params.nights,
      requireStepFree: Boolean(params.requireStepFree),
      mealsHeld: true,
      unsupportedConditions: unsupported,
      dietaryTags: []
    }, latestVault, { lodgingOnly: true, planEpoch: cardEpoch });
  }));
  if (nonDietaryBtn) {
    nonDietaryBtn.addEventListener("click", () => runVisibly(async () => {
      if (locked || cardEpoch !== activePlanEpoch) return;
      const latestVault = readVaultFromDom();
      const vaultRaw = latestVault.dietary_allergies
        ? latestVault.dietary_allergies.split(/[,;\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
        : [];
      if (vaultRaw.some((t) => t.startsWith("contains-"))) {
        invalidateConfirmedDietSession();
        lockCard("Held: hazard label in private vault cannot be used as a safe-menu filter.");
        return;
      }
      if (vaultRaw.some((t) => !SAMPLE_DIET_TAGS.includes(t))) {
        invalidateConfirmedDietSession();
        lockCard("Held: unsupported label in private vault. Update private vault to positive sample tags first.");
        return;
      }
      const mergedTags = [...new Set([...vaultRaw, ...supported])];
      invalidateConfirmedDietSession();
      lockCard(`Confirmed locally: visitor marked unrecognised wording as non-dietary (${mergedTags.length ? mergedTags.join(", ") : "no sample tags"}). Checking sample catalogues.`);
      await runConfirmedTripParams({
        ok: true,
        guests: params.guests,
        nights: params.nights,
        requireStepFree: Boolean(params.requireStepFree),
        mealsHeld: false,
        unsupportedConditions: [],
        dietaryTags: mergedTags
      }, latestVault, { lodgingOnly: false, planEpoch: cardEpoch });
    }));
  }
  if (confirmBtn) {
    confirmBtn.addEventListener("click", () => runVisibly(async () => {
      if (locked || cardEpoch !== activePlanEpoch) return;
      const selected = tagInputs.filter((i) => i.checked).map((i) => i.getAttribute("data-diet-tag"));
      const latestVault = readVaultFromDom();
      const vaultRaw = latestVault.dietary_allergies
        ? latestVault.dietary_allergies.split(/[,;\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
        : [];
      if (vaultRaw.some((t) => t.startsWith("contains-"))) {
        invalidateConfirmedDietSession();
        lockCard("Held: hazard label in private vault cannot be used as a safe-menu filter.");
        return;
      }
      if (vaultRaw.some((t) => !SAMPLE_DIET_TAGS.includes(t))) {
        invalidateConfirmedDietSession();
        lockCard("Held: unsupported label in private vault. Update private vault to positive sample tags first.");
        return;
      }
      const missingRequired = supported.filter((t) => !selected.includes(t));
      if (missingRequired.length > 0) {
        showWarning(`Held: requested condition(s) (${missingRequired.join(", ")}) were unchecked. Re-check all requested tags, or use 'Check lodging only (skip menu)'.`);
        return;
      }
      const mergedTags = [...new Set([...vaultRaw, ...selected])];
      if (!allowUnrestricted && mergedTags.length === 0) {
        showWarning("Held: unsupported or conflicting dietary request cannot be overwritten as 'no restrictions'. Select applicable positive sample tags, or use 'Check lodging only (skip menu)'.");
        return;
      }
      confirmedDietarySession = {
        epoch: confirmedDietEpoch,
        promptKey,
        guests: params.guests,
        nights: params.nights,
        requireStepFree: Boolean(params.requireStepFree),
        vaultDiet: latestVault.dietary_allergies,
        budgetUsd: latestVault.max_budget_usd,
        tags: mergedTags
      };
      lockCard(`Confirmed locally (${mergedTags.length ? mergedTags.join(", ") : "no sample tags selected"}). Checking sample catalogues.`);
      await runConfirmedTripParams({
        ok: true,
        guests: params.guests,
        nights: params.nights,
        requireStepFree: Boolean(params.requireStepFree),
        mealsHeld: false,
        unsupportedConditions: [],
        dietaryTags: mergedTags
      }, latestVault, { lodgingOnly: false, planEpoch: cardEpoch });
    }));
  }
}

async function handleTripPrompt(prompt) {
  activePlanEpoch += 1;
  lockActiveCards("Superseded by a newer trip plan.");
  const promptEpoch = activePlanEpoch;
  appendUserMessage(prompt);
  runtime.resetBudgets();
  runtime.consumeStep("plan:parse_request");
  const slyData = readVaultFromDom();
  const promptKey = String(prompt || "").trim().toLowerCase().replace(/\s+/g, " ");
  const params = parseTripParams(prompt, slyData.dietary_allergies);
  if (!params.ok) {
    invalidateConfirmedDietSession();
    if (params.needsConfirmation) {
      renderDietaryConfirmCard(params, params.reason, { allowUnrestricted: false, mealsHeld: true, promptKey, originalPrompt: prompt, slyData });
      return;
    }
    appendAgentMessage("TripMesh Concierge", `<p>${escapeHtml(params.reason)}</p>`);
    return;
  }
  const sameConfirmed = confirmedDietarySession
    && confirmedDietarySession.epoch === confirmedDietEpoch
    && confirmedDietarySession.promptKey === promptKey
    && confirmedDietarySession.guests === params.guests
    && confirmedDietarySession.nights === params.nights
    && confirmedDietarySession.requireStepFree === Boolean(params.requireStepFree)
    && confirmedDietarySession.vaultDiet === slyData.dietary_allergies
    && confirmedDietarySession.budgetUsd === slyData.max_budget_usd;
  if (sameConfirmed) {
    await runConfirmedTripParams({ ...params, dietaryTags: confirmedDietarySession.tags }, slyData, { lodgingOnly: false, planEpoch: promptEpoch });
    return;
  }
  invalidateConfirmedDietSession();
  renderDietaryConfirmCard(
    { ...params, interpretedTags: params.dietaryTags },
    "Before showing menus, dinner quotes, or holds, explicitly confirm the sample dietary labels to apply (or choose lodging only).",
    { allowUnrestricted: true, mealsHeld: false, promptKey, originalPrompt: prompt, slyData }
  );
}

async function runConfirmedTripParams(params, slyData, { lodgingOnly = false, planEpoch = activePlanEpoch } = {}) {
  const grantAtStart = runtime.grantVersion;
  const isStale = () => planEpoch !== activePlanEpoch || grantAtStart !== runtime.grantVersion;
  if (isStale()) return;

  const heldUnsup = Array.isArray(params.unsupportedConditions) ? params.unsupportedConditions : [];
  if (params.mealsHeld || heldUnsup.length > 0) lodgingOnly = true;

  // 1. Contact Harbor Stay peer (Consent Card + sly_data redaction)
  const stayPeer = await runtime.inspectPeer("./peers/harbor-stay/harbor_stay", {
    slyData,
    allowedSlyFields: [],
    purpose: `Check room availability for ${params.guests} guests, ${params.nights} nights (no budget or notes sent).`
  });
  if (isStale() || stayPeer.revoked) return;

  // 2. Contact Hearth Table peer unless visitor explicitly chose lodging only
  const dinePeer = lodgingOnly
    ? { ok: false, declined: false, reason: heldUnsup.length ? `Dining held: unsupported/unconfirmed condition(s) (${heldUnsup.join(", ")}) — lodging only.` : "Skipped by visitor (lodging only)." }
    : await runtime.inspectPeer("./peers/hearth-table/hearth_table", {
        slyData,
        allowedSlyFields: [],
        purpose: "Load sample public menu. Private dietary labels are evaluated locally, not sent to the peer."
      });
  if (isStale() || dinePeer.revoked) return;

  if (stayPeer.declined && dinePeer.declined) {
    appendAgentMessage("TripMesh Concierge", `<p>Both peer contacts were declined. No external requests were sent, and your private <code>sly_data</code> vault stayed untouched.</p>`);
    return;
  }

  let stayData = null;
  let dineData = null;
  const parts = [];

  if (stayPeer.ok) {
    runtime.consumeStep("peer:harbor_stay:check_availability");
    stayData = check_availability({
      guests: params.guests,
      nights: params.nights,
      requireStepFree: params.requireStepFree
    });
    const rows = stayData.matches.map((r) => [
      r.name,
      `$${r.nightlyUsd}/night`,
      `$${r.totalUsd}`,
      r.stepFree ? "Yes (step-free)" : "Stairs"
    ]);
    parts.push(
      renderCruseTable(
        `Harbor Stay · ${params.nights} night(s), ${params.guests} guest(s)`,
        ["Room", "Rate", "Total", "Accessible"],
        rows
      )
    );
  } else {
    parts.push(`<p class="helper">Harbor Stay skipped: ${escapeHtml(stayPeer.reason)}</p>`);
  }

  if (dinePeer.ok) {
    runtime.consumeStep("peer:hearth_table:filter_and_quote");
    const safeMenu = filter_allergen_safe({ requiredTags: params.dietaryTags });
    dineData = safeMenu.ok
      ? quote_group_dinner({ guests: params.guests, dinners: params.nights, requiredTags: params.dietaryTags })
      : { ok: false, reason: safeMenu.reason, safeDishes: [] };
    if (!dineData.ok) { parts.push(`<p class="helper">${escapeHtml(dineData.reason)}</p>`); dineData = null; }
    const rows = safeMenu.ok ? safeMenu.safeDishes.map((d) => [d.name, `$${d.priceUsd}`, d.tags.join(", ")]) : [];
    if (dineData) parts.push(
      renderCruseTable(
        "Hearth Table · Sample menu-label matches (not medical safety assurance)",
        ["Dish", "Price", "Sample Tags"],
        rows
      )
    );
  } else {
    parts.push(`<p class="helper">Hearth Table skipped: ${escapeHtml(dinePeer.reason)}</p>`);
  }

  // Local-only budget check (NEVER sent to peers!)
  const bestRoom = stayData?.matches?.[0] ?? null;
  const estLodging = bestRoom ? bestRoom.totalUsd : 0;
  const estDining = dineData?.ok ? dineData.estimatedTotalUsd : 0;
  const combined = estLodging + estDining;
  const budgetCap = slyData.max_budget_usd || 0;
  const pct = budgetCap > 0 ? Math.min(100, Math.round((combined / budgetCap) * 100)) : 0;
  const budgetComplete = Boolean(bestRoom && dineData?.ok && budgetCap > 0);
  const over = budgetComplete && combined > budgetCap;

  const budgetHtml = `<div class="cruse-card">
    <div class="cruse-title">Local budget_guardian Check (Private · Never Shared)</div>
    <div>Estimated total: <strong>$${combined}</strong> (Lodging $${estLodging} + Dining $${estDining}) vs private cap <strong>$${budgetCap}</strong> — <strong style="color:${over ? "#c2492a" : "#155e4d"};">${!budgetComplete ? "INCOMPLETE ESTIMATE — NOT ASSESSED" : over ? "OVER BUDGET" : "WITHIN BUDGET"}</strong></div>
    <div class="budget-meter"><div class="budget-fill ${over ? "over" : ""}" style="width:${pct}%;"></div></div>
  </div>`;

  const narrative = `<p>Checked public metadata for <strong>${stayPeer.ok ? "Harbor Stay" : "0 lodging peers"}</strong> and <strong>${dinePeer.ok ? "Hearth Table" : "0 dining peers"}</strong> in your browser. Your private budget (<code>$${budgetCap}</code>), full allergy profile, and notes stayed locked inside local <code>sly_data</code>.</p>`;

  const actionsHtml =
    bestRoom && dineData
      ? `<div class="choice-row">
          <button type="button" class="choice-btn" data-act="hold-stay">Save Demo Hold: ${escapeHtml(bestRoom.name)}</button>
          <button type="button" class="choice-btn" data-act="hold-dine">Save Demo Dinner Hold (${escapeHtml(dineData.holdCode)})</button>
          <button type="button" class="choice-btn" data-act="add-plan">Add Day 1 to Local Demo Itinerary</button>
        </div>`
      : lodgingOnly && bestRoom
        ? `<div class="choice-row">
            <button type="button" class="choice-btn" data-act="hold-stay">Save Demo Hold: ${escapeHtml(bestRoom.name)}</button>
          </div>`
        : "";

  if (isStale()) return;
  const msgEl = appendAgentMessage(
    "TripMesh walkthrough",
    `${narrative}${parts.join("")}${budgetHtml}${actionsHtml}`
  );
  let cardLocked = false;
  const lockSummaryCard = (msg) => {
    if (cardLocked) return;
    cardLocked = true;
    activeCardLockers.delete(lockSummaryCard);
    for (const btn of msgEl.querySelectorAll('[data-act="hold-stay"], [data-act="hold-dine"], [data-act="add-plan"]')) {
      btn.disabled = true;
    }
    if (msg) {
      const note = document.createElement("p");
      note.className = "helper";
      note.textContent = msg;
      msgEl.appendChild(note);
    }
  };
  if (msgEl.querySelector('[data-act="hold-stay"], [data-act="hold-dine"], [data-act="add-plan"]')) {
    activeCardLockers.add(lockSummaryCard);
  }

  const stayBtn = msgEl.querySelector('[data-act="hold-stay"]');
  if (stayBtn && bestRoom) {
    stayBtn.addEventListener("click", () => runVisibly(async () => {
      if (cardLocked || isStale()) return;
      const vault = readVaultFromDom();
      const checked = canonicalHold({
        peer: "harbor_stay",
        room_id: bestRoom.id,
        nights: params.nights,
        guests: params.guests,
        dinners: params.nights,
        menu_tags: params.dietaryTags
      }, vault);
      if (!checked.ok) throw new Error(checked.reason);
      const holdLock = tripStore.beginPendingHold(checked.hold, null);
      if (!holdLock.ok) {
        appendAgentMessage("TripMesh walkthrough", `<p>${escapeHtml(holdLock.reason)}</p>`);
        return;
      }
      const def = SITE_ACTIONS.find((a) => a.name === "save_demo_hold");
      try {
        const res = await runtime.executeLocalAction(def, actionHandlers.save_demo_hold, {
          holdCode: checked.hold.holdCode,
          peer: checked.hold.peer,
          item: checked.hold.item,
          estimatedTotalUsd: checked.hold.estimatedTotalUsd
        });
        if (res && !res.ok && res.duplicate) {
          appendAgentMessage("TripMesh walkthrough", `<p>${escapeHtml(res.reason)}</p>`);
        }
      } finally {
        holdLock.release();
      }
    }));
  }

  const dineBtn = msgEl.querySelector('[data-act="hold-dine"]');
  if (dineBtn && dineData) {
    dineBtn.addEventListener("click", () => runVisibly(async () => {
      if (cardLocked || isStale()) return;
      const vault = readVaultFromDom();
      const checked = canonicalHold({
        peer: "hearth_table",
        room_id: bestRoom.id,
        nights: params.nights,
        guests: params.guests,
        dinners: params.nights,
        menu_tags: params.dietaryTags
      }, vault);
      if (!checked.ok) throw new Error(checked.reason);
      const localDetails = {
        "Dietary tags (local only)": checked.hold.menuTags?.length ? checked.hold.menuTags.join(", ") : "none (unfiltered)",
        Note: "Menu tags are synthetic labels only, not medical safety assurance."
      };
      const holdTags = checked.hold.menuTags ?? null;
      const holdLock = tripStore.beginPendingHold(checked.hold, holdTags);
      if (!holdLock.ok) {
        appendAgentMessage("TripMesh walkthrough", `<p>${escapeHtml(holdLock.reason)}</p>`);
        return;
      }
      const def = SITE_ACTIONS.find((a) => a.name === "save_demo_hold");
      try {
        const res = await runtime.executeLocalAction(
          def,
          (a) => actionHandlers.save_demo_hold(a, { menuTags: holdTags }),
          {
            holdCode: checked.hold.holdCode,
            peer: checked.hold.peer,
            item: checked.hold.item,
            estimatedTotalUsd: checked.hold.estimatedTotalUsd
          },
          { localDetails }
        );
        if (res && !res.ok && res.duplicate) {
          appendAgentMessage("TripMesh walkthrough", `<p>${escapeHtml(res.reason)}</p>`);
        }
      } finally {
        holdLock.release();
      }
    }));
  }

  const planBtn = msgEl.querySelector('[data-act="add-plan"]');
  if (planBtn && bestRoom && dineData) {
    planBtn.addEventListener("click", () => runVisibly(async () => {
      if (cardLocked || isStale()) return;
      const vault = readVaultFromDom();
      const checked = canonicalHold({
        peer: "hearth_table",
        room_id: bestRoom.id,
        nights: params.nights,
        guests: params.guests,
        dinners: params.nights,
        menu_tags: params.dietaryTags
      }, vault);
      if (!checked.ok) throw new Error(checked.reason);
      const def = SITE_ACTIONS.find((a) => a.name === "add_itinerary_item");
      await runtime.executeLocalAction(def, actionHandlers.add_itinerary_item, {
        day: "Day 1",
        time: "15:00",
        title: `Check in: ${bestRoom.name} (Harbor Stay)`,
        source: "harbor_stay"
      });
      await runtime.executeLocalAction(def, actionHandlers.add_itinerary_item, {
        day: "Day 1",
        time: "18:30",
        title: `Sample menu-label match: ${dineData.safeDishes[0] || "Chef selection"} (Hearth Table)`,
        source: "hearth_table"
      });
    }));
  }
}

// Event bindings
chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = "";
  await runVisibly(() => handleTripPrompt(text));
});

document.getElementById("inspect-peer-btn").addEventListener("click", async () => {
  const url = peerUrlInput.value.trim();
  if (url) await inspectExternalPeer(url);
});

for (const btn of document.querySelectorAll(".scenario-btn")) {
  btn.addEventListener("click", async () => {
    const peerUrl = btn.getAttribute("data-peer-url");
    if (peerUrl) {
      peerUrlInput.value = peerUrl;
      await inspectExternalPeer(peerUrl);
      return;
    }
    const prompt = btn.getAttribute("data-prompt");
    if (prompt) await runVisibly(() => handleTripPrompt(prompt));
  });
}

document.getElementById("export-plan").addEventListener("click", () => runVisibly(async () => {
  const def = SITE_ACTIONS.find((a) => a.name === "export_trip_plan");
  const exported = await runtime.executeLocalAction(def, actionHandlers.export_trip_plan, {});
  appendAgentMessage(
    "TripMesh Privacy Export",
    `<p>Generated shareable itinerary JSON with all private <code>sly_data</code> fields stripped:</p><pre style="font-size:11px;overflow:auto;background:#fff;padding:8px;border:1px solid #d9d3c7;border-radius:8px;">${escapeHtml(JSON.stringify(exported, null, 2))}</pre>`
  );
}));

// Boot welcome
for (const id of ["vault-budget", "vault-allergies", "vault-notes"]) document.getElementById(id).addEventListener("input", readVaultFromDom);
for (const id of ["vault-budget", "vault-allergies"]) {
  const onVaultChange = () => invalidateActiveWalkthrough("Private vault changed. Re-run to review updated options.");
  document.getElementById(id).addEventListener("input", onVaultChange);
  document.getElementById(id).addEventListener("change", onVaultChange);
}
readVaultFromDom();
tripStore.onChange(renderBoards);
renderBoards();
runSelfConformanceCheck();
appendAgentMessage(
  "TripMesh Concierge",
  `<p>This walkthrough loads peer metadata after permission. Prices and menu matches use local samples, without a model or remote booking. Pick a scenario to see the consent card, which private fields are blocked, and a local budget check.</p>`
);
