import "./components/agentic-consent-inspector.js";
import { AgenticWebRuntime, validateManifest, validateNetwork } from "./runtime/agentic-runtime.js?v=2";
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

const state = {
  itinerary: [],
  holds: [],
  vault: {
    max_budget_usd: 950,
    dietary_allergies: "nut-free, gluten-free",
    private_notes: "Prefer ground-floor quiet room; birthday surprise for Sam."
  },
  byok: {
    router: sessionStorage.getItem("tripmesh_router") || "demo",
    model: sessionStorage.getItem("tripmesh_model") || "gemini-3-flash-preview",
    apiKey: sessionStorage.getItem("tripmesh_api_key") || ""
  }
};

const stateStore = {
  getPublicState() {
    return { itinerary: state.itinerary, holds: state.holds };
  },
  addItineraryItem(entry) {
    state.itinerary.push(entry);
    renderBoards();
  },
  addHold(hold) {
    state.holds.push(hold);
    renderBoards();
  },
  updateVault(patch) {
    Object.assign(state.vault, patch);
  }
};

const actionHandlers = createSiteActionHandlers(stateStore);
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
    return inspector.requestConsent(detail);
  },
  async requestWriteConfirmation(detail) {
    return window.confirm(
      `Confirm local site action '${detail.actionName}'?\n\n${detail.purpose}\n\nArgs: ${JSON.stringify(detail.args, null, 2)}`
    );
  }
});

function readVaultFromDom() {
  state.vault.max_budget_usd = Number(document.getElementById("vault-budget").value) || 0;
  state.vault.dietary_allergies = document.getElementById("vault-allergies").value.trim();
  state.vault.private_notes = document.getElementById("vault-notes").value.trim();
  return { ...state.vault, apiKey: state.byok.apiKey };
}

function updateModeBadge() {
  const badge = document.getElementById("mode-badge");
  if (state.byok.router !== "demo" && (state.byok.apiKey || state.byok.router === "ollama")) {
    badge.textContent = `Live BYOK · ${state.byok.router}`;
    badge.classList.add("live");
  } else {
    badge.textContent = "Keyless Demo Mode";
    badge.classList.remove("live");
  }
}

function renderBoards() {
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

function parseTripParams(prompt) {
  const guestMatch = /(\d+)\s*(?:people|guests|persons)/i.exec(prompt);
  const nightMatch = /(\d+)\s*(?:night|nights)/i.exec(prompt);
  const requireStepFree = /step-free|wheelchair|ground-floor|accessible/i.test(prompt);
  const tags = [];
  for (const tag of ["nut-free", "gluten-free", "vegan", "dairy-free"]) {
    if (prompt.toLowerCase().includes(tag)) {
      tags.push(tag);
    }
  }
  return {
    guests: guestMatch ? Number(guestMatch[1]) : 4,
    nights: nightMatch ? Number(nightMatch[1]) : 2,
    requireStepFree,
    dietaryTags: tags.length > 0 ? tags : ["nut-free"]
  };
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
      const mRes = await fetch(target.manifest);
      const manifest = await mRes.json();
      const mc = validateManifest(manifest);
      const entry = manifest.networks[0];
      const netUrl = new URL(entry.hocon, new URL(target.manifest, window.location.href)).toString();
      const nRes = await fetch(netUrl);
      const network = await nRes.json();
      const nc = validateNetwork(network, entry.front_man);
      const ok = mc.ok && nc.ok;
      lines.push(
        `<div class="${ok ? "check-ok" : "check-bad"}">${ok ? "✓" : "✕"} ${escapeHtml(target.label)} · ${ok ? "MVP 0.3 Conformant" : "Check failed"}</div>`
      );
    } catch (err) {
      lines.push(`<div class="check-bad">✕ ${escapeHtml(target.label)} · ${escapeHtml(err.message)}</div>`);
    }
  }
  selfCheckEl.innerHTML = lines.join("");
}

async function inspectExternalPeer(peerUrl) {
  peerStatus.textContent = "Requesting consent & checking MVP Profile 0.3 conformance...";
  const slyData = readVaultFromDom();
  try {
    const result = await runtime.inspectPeer(peerUrl, {
      slyData,
      allowedSlyFields: [],
      purpose: "Inspect peer manifest, verify MVP Profile 0.3 conformance, and read front agent metadata."
    });
    if (result.declined) {
      peerStatus.innerHTML = `<span class="bad">Declined by visitor — zero bytes fetched from peer.</span>`;
      appendAgentMessage("TripMesh Concierge", `<p>Understood — I did <strong>not</strong> contact <code>${escapeHtml(result.ref.origin)}</code>.</p>`);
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
    peerStatus.innerHTML = `<span class="bad">✕ ${escapeHtml(err.message)}</span>`;
  }
}

async function handleTripPrompt(prompt) {
  appendUserMessage(prompt);
  runtime.resetBudgets();
  runtime.consumeStep("plan:parse_request");
  const slyData = readVaultFromDom();
  const params = parseTripParams(prompt);

  // 1. Contact Harbor Stay peer (Consent Card + sly_data redaction)
  const stayPeer = await runtime.inspectPeer("./peers/harbor-stay/harbor_stay", {
    slyData,
    allowedSlyFields: [],
    purpose: `Check room availability for ${params.guests} guests, ${params.nights} nights (no budget or notes sent).`
  });

  // 2. Contact Hearth Table peer (Consent Card + sly_data redaction)
  const dinePeer = await runtime.inspectPeer("./peers/hearth-table/hearth_table", {
    slyData,
    allowedSlyFields: [],
    purpose: `Filter menu for tags [${params.dietaryTags.join(", ")}] and quote group dinners (no personal names or notes sent).`
  });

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
    dineData = quote_group_dinner({
      guests: params.guests,
      dinners: params.nights,
      requiredTags: params.dietaryTags
    });
    const rows = safeMenu.safeDishes.map((d) => [d.name, `$${d.priceUsd}`, d.tags.join(", ")]);
    parts.push(
      renderCruseTable(
        `Hearth Table · Safe Dishes (${params.dietaryTags.join(", ")})`,
        ["Dish", "Price", "Verified Tags"],
        rows
      )
    );
  } else {
    parts.push(`<p class="helper">Hearth Table skipped: ${escapeHtml(dinePeer.reason)}</p>`);
  }

  // Local-only budget check (NEVER sent to peers!)
  const bestRoom = stayData?.matches?.[0] ?? null;
  const estLodging = bestRoom ? bestRoom.totalUsd : 0;
  const estDining = dineData ? dineData.estimatedTotalUsd : 0;
  const combined = estLodging + estDining;
  const budgetCap = slyData.max_budget_usd || 0;
  const pct = budgetCap > 0 ? Math.min(100, Math.round((combined / budgetCap) * 100)) : 0;
  const over = budgetCap > 0 && combined > budgetCap;

  const budgetHtml = `<div class="cruse-card">
    <div class="cruse-title">Local budget_guardian Check (Private · Never Shared)</div>
    <div>Estimated total: <strong>$${combined}</strong> (Lodging $${estLodging} + Dining $${estDining}) vs private cap <strong>$${budgetCap}</strong> — <strong style="color:${over ? "#c2492a" : "#155e4d"};">${over ? "OVER BUDGET" : "WITHIN BUDGET"}</strong></div>
    <div class="budget-meter"><div class="budget-fill ${over ? "over" : ""}" style="width:${pct}%;"></div></div>
  </div>`;

  // Optional Live BYOK synthesis
  let narrative = "";
  if (state.byok.router !== "demo" && (state.byok.apiKey || state.byok.router === "ollama")) {
    try {
      const llmText = await runtime.callByokLlm({
        router: state.byok.router,
        apiKey: state.byok.apiKey,
        model: state.byok.model,
        systemPrompt:
          "You are TripMesh Concierge. Write a crisp 2-3 sentence coastal retreat recommendation strictly from the verified peer facts provided. Never invent prices or mention API keys.",
        userPrompt: JSON.stringify({
          prompt,
          room: bestRoom,
          dining: dineData,
          combinedUsd: combined,
          withinPrivateBudget: !over
        })
      });
      if (llmText) {
        narrative = `<p>${escapeHtml(llmText)}</p>`;
      }
    } catch (err) {
      narrative = `<p class="helper">BYOK LLM call note: ${escapeHtml(err.message)} — showing verified peer data directly.</p>`;
    }
  }
  if (!narrative) {
    narrative = `<p>Coordinated <strong>${stayPeer.ok ? "Harbor Stay" : "0 lodging peers"}</strong> and <strong>${dinePeer.ok ? "Hearth Table" : "0 dining peers"}</strong> in your browser. Your private budget (<code>$${budgetCap}</code>), full allergy profile, and notes stayed locked inside local <code>sly_data</code>.</p>`;
  }

  const actionsHtml =
    bestRoom && dineData
      ? `<div class="choice-row">
          <button type="button" class="choice-btn" data-act="hold-stay">Save Demo Hold: ${escapeHtml(bestRoom.name)}</button>
          <button type="button" class="choice-btn" data-act="hold-dine">Save Demo Dinner Hold (${escapeHtml(dineData.holdCode)})</button>
          <button type="button" class="choice-btn" data-act="add-plan">Add Day 1 Plan to Itinerary</button>
        </div>`
      : "";

  const msgEl = appendAgentMessage(
    `TripMesh Concierge (${state.byok.router === "demo" ? "Keyless Demo" : `Live ${state.byok.router}`})`,
    `${narrative}${parts.join("")}${budgetHtml}${actionsHtml}`
  );

  const stayBtn = msgEl.querySelector('[data-act="hold-stay"]');
  if (stayBtn && bestRoom) {
    stayBtn.addEventListener("click", async () => {
      const hold = create_room_hold({ roomId: bestRoom.id, nights: params.nights });
      const def = SITE_ACTIONS.find((a) => a.name === "save_demo_hold");
      await runtime.executeLocalAction(def, actionHandlers.save_demo_hold, {
        holdCode: hold.holdCode,
        peer: "harbor_stay",
        item: hold.roomName,
        estimatedTotalUsd: hold.estimatedTotalUsd
      });
    });
  }

  const dineBtn = msgEl.querySelector('[data-act="hold-dine"]');
  if (dineBtn && dineData) {
    dineBtn.addEventListener("click", async () => {
      const def = SITE_ACTIONS.find((a) => a.name === "save_demo_hold");
      await runtime.executeLocalAction(def, actionHandlers.save_demo_hold, {
        holdCode: dineData.holdCode,
        peer: "hearth_table",
        item: `${dineData.guests} guests × ${dineData.dinners} dinners`,
        estimatedTotalUsd: dineData.estimatedTotalUsd
      });
    });
  }

  const planBtn = msgEl.querySelector('[data-act="add-plan"]');
  if (planBtn && bestRoom && dineData) {
    planBtn.addEventListener("click", async () => {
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
        title: `Allergen-safe dinner: ${dineData.safeDishes[0] || "Chef selection"} (Hearth Table)`,
        source: "hearth_table"
      });
    });
  }
}

// Event bindings
chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = "";
  await handleTripPrompt(text);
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
    if (prompt) await handleTripPrompt(prompt);
  });
}

document.getElementById("export-plan").addEventListener("click", async () => {
  const def = SITE_ACTIONS.find((a) => a.name === "export_trip_plan");
  const exported = await runtime.executeLocalAction(def, actionHandlers.export_trip_plan, {});
  appendAgentMessage(
    "TripMesh Privacy Export",
    `<p>Generated shareable itinerary JSON with all private <code>sly_data</code> fields stripped:</p><pre style="font-size:11px;overflow:auto;background:#fff;padding:8px;border:1px solid #d9d3c7;border-radius:8px;">${escapeHtml(JSON.stringify(exported, null, 2))}</pre>`
  );
});

// BYOK Modal
const byokDialog = document.getElementById("byok-dialog");
document.getElementById("open-byok").addEventListener("click", () => {
  document.getElementById("byok-router").value = state.byok.router;
  document.getElementById("byok-model").value = state.byok.model;
  document.getElementById("byok-key").value = state.byok.apiKey;
  byokDialog.showModal();
});
document.getElementById("byok-cancel").addEventListener("click", () => byokDialog.close());
document.getElementById("byok-form").addEventListener("submit", (e) => {
  e.preventDefault();
  state.byok.router = document.getElementById("byok-router").value;
  state.byok.model = document.getElementById("byok-model").value.trim();
  state.byok.apiKey = document.getElementById("byok-key").value.trim();
  sessionStorage.setItem("tripmesh_router", state.byok.router);
  sessionStorage.setItem("tripmesh_model", state.byok.model);
  sessionStorage.setItem("tripmesh_api_key", state.byok.apiKey);
  updateModeBadge();
  byokDialog.close();
});

// Boot welcome
updateModeBadge();
renderBoards();
runSelfConformanceCheck();
appendAgentMessage(
  "TripMesh Concierge",
  `<p>Welcome! Your <strong>private budget, allergies, and notes</strong> stay locked in browser-only <code>sly_data</code>. Click any scenario on the left to watch me request permission via a <strong>Consent Card</strong>, redact private fields, query <strong>Harbor Stay</strong> &amp; <strong>Hearth Table</strong> peer networks, and render verified CRUSE cards.</p>`
);
