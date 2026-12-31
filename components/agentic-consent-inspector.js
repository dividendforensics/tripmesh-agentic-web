/**
 * <agentic-consent-inspector>
 * Zero-dependency Open Agentic Web community component (MVP Profile 0.3).
 *
 * Embed on any static site in 2 lines:
 *   <script type="module" src="https://dividendforensics.github.io/tripmesh-agentic-web/components/agentic-consent-inspector.js"></script>
 *   <agentic-consent-inspector id="inspector"></agentic-consent-inspector>
 */

const EMBED_SNIPPET = `<script type="module" src="https://dividendforensics.github.io/tripmesh-agentic-web/components/agentic-consent-inspector.js"></script>
<agentic-consent-inspector id="inspector"></agentic-consent-inspector>`;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

class AgenticConsentInspector extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._events = [];
    this._pendingConsent = null;
    this._lastRedaction = { redactedKeys: [], sharedFields: [], origin: "" };
    this._stepUsed = 0;
    this._stepMax = 10;
    this._render();
  }

  setBudget(used, max) {
    this._stepUsed = used;
    this._stepMax = max;
    this._render();
  }

  addEvent(event) {
    this._events = [event, ...this._events].slice(0, 18);
    if (event.kind === "sly_data.redacted") {
      this._lastRedaction = {
        origin: event.origin || "",
        redactedKeys: event.redactedKeys || [],
        sharedFields: event.sharedFields || []
      };
    }
    this._render();
  }

  clearEvents() {
    this._events = [];
    this._lastRedaction = { redactedKeys: [], sharedFields: [], origin: "" };
    this._stepUsed = 0;
    this._render();
  }

  /**
   * Shows an interactive Consent Card and resolves with "approve-once" | "allow-origin" | "decline".
   */
  requestConsent(detail) {
    // One card at a time, so a new request never replaces the one being read.
    const turn = (this._consentTail ?? Promise.resolve()).then(() => new Promise((resolve) => {
      this._pendingConsent = { ...detail, resolve };
      this._render();
    }));
    this._consentTail = turn;
    return turn;
  }

  _resolveConsent(decision) {
    if (!this._pendingConsent) {
      return;
    }
    const { resolve } = this._pendingConsent;
    this._pendingConsent = null;
    this._render();
    resolve(decision);
  }

  _render() {
    const pct = Math.min(100, Math.round((this._stepUsed / Math.max(1, this._stepMax)) * 100));
    const consentHtml = this._pendingConsent
      ? `<div class="consent-card">
          <div class="consent-title">Permission Required · External Peer</div>
          <div class="consent-meta"><strong>Network:</strong> <code>${escapeHtml(this._pendingConsent.networkName)}</code></div>
          <div class="consent-meta"><strong>Origin:</strong> <code>${escapeHtml(this._pendingConsent.origin)}</code></div>
          <div class="consent-meta"><strong>GET:</strong> <code>${escapeHtml(this._pendingConsent.manifestUrl || this._pendingConsent.origin)}</code></div>
          <div class="consent-meta">Public metadata only. A manifest read includes its same-origin definition. No private values or credentials sent.</div>
          <div class="consent-meta"><strong>Field scope:</strong> ${escapeHtml((this._pendingConsent.scope || []).join(", ") || "none")}</div>
          <div class="consent-meta"><strong>Purpose:</strong> ${escapeHtml(this._pendingConsent.purpose)}</div>
          <div class="consent-meta"><strong>Blocked from peer:</strong> ${(this._pendingConsent.redactedKeys || []).map((k) => `<span class="tag red">${escapeHtml(k)}</span>`).join(" ") || `<span class="muted">none</span>`}</div>
          <div class="consent-actions">
            <button data-decision="approve-once" class="btn primary">Allow Once</button>
            <button data-decision="allow-origin" class="btn ghost">Allow this read for this tab</button>
            <button data-decision="decline" class="btn danger">Decline</button>
          </div>
        </div>`
      : "";

    const redactedHtml =
      this._lastRedaction.redactedKeys.length > 0 || this._lastRedaction.sharedFields.length > 0
        ? `<div class="shield-box">
            <div class="section-label">Last Boundary Crossing · <code>${escapeHtml(this._lastRedaction.origin)}</code></div>
            <div class="diff-row">
              <span class="diff-title">Kept Private (sly_data):</span>
              <div>${this._lastRedaction.redactedKeys.map((k) => `<span class="tag red">🔒 ${escapeHtml(k)}</span>`).join(" ") || `<span class="muted">none</span>`}</div>
            </div>
            <div class="diff-row">
              <span class="diff-title">Shared Safely:</span>
              <div>${this._lastRedaction.sharedFields.map((k) => `<span class="tag ok">✓ ${escapeHtml(k)}</span>`).join(" ") || `<span class="tag ok">minimal public query only</span>`}</div>
            </div>
          </div>`
        : `<div class="shield-box muted">Trigger a peer request to inspect live <code>sly_data</code> redaction diffs.</div>`;

    const traceHtml =
      this._events.length === 0
        ? `<div class="muted" style="font-size:12px;">No cross-site events yet.</div>`
        : this._events
            .map((ev) => {
              const cls =
                ev.kind.includes("denied") || ev.kind.includes("error")
                  ? "ev-bad"
                  : ev.kind.includes("redacted")
                    ? "ev-warn"
                    : "ev-ok";
              return `<div class="event ${cls}">
                <div class="ev-head"><span>${escapeHtml(ev.kind)}</span><span>${escapeHtml((ev.timestamp || "").slice(11, 19))}Z</span></div>
                <div class="ev-msg">${escapeHtml(ev.message)}</div>
              </div>`;
            })
            .join("");

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #132026; }
        .panel { background: #ffffff; border: 1px solid #d9d3c7; border-radius: 14px; padding: 14px; }
        .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }
        .title { font-size: 13px; font-weight: 700; letter-spacing: 0.02em; color: #155e4d; text-transform: uppercase; }
        .pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #e6f2ee; color: #155e4d; font-weight: 600; }
        .meter { height: 6px; background: #efeae0; border-radius: 999px; overflow: hidden; margin: 4px 0 10px; }
        .meter-fill { height: 100%; background: #155e4d; width: ${pct}%; transition: width 0.25s ease; }
        .section-label { font-size: 11px; font-weight: 700; color: #54646c; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6px; }
        .shield-box { background: #f7f4ee; border: 1px solid #e2dccf; border-radius: 10px; padding: 10px; margin-bottom: 12px; font-size: 12px; }
        .diff-row { margin-top: 6px; }
        .diff-title { display: block; font-size: 11px; color: #54646c; margin-bottom: 3px; }
        .tag { display: inline-block; padding: 2px 7px; border-radius: 6px; font-family: ui-monospace, Consolas, monospace; font-size: 11px; margin: 2px 3px 2px 0; }
        .tag.red { background: #fceae6; color: #a9361a; border: 1px solid #f2c4b8; }
        .tag.ok { background: #e6f2ee; color: #155e4d; border: 1px solid #b8dcd1; }
        .consent-card { background: #fff8f3; border: 2px solid #c2492a; border-radius: 12px; padding: 12px; margin-bottom: 12px; box-shadow: 0 6px 18px rgba(194,73,42,0.12); }
        .consent-title { font-weight: 800; font-size: 13px; color: #a9361a; margin-bottom: 6px; }
        .consent-meta { font-size: 12px; margin-bottom: 4px; word-break: break-word; }
        .consent-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
        .btn { border: 1px solid #d9d3c7; border-radius: 8px; padding: 6px 10px; font-size: 12px; font-weight: 600; cursor: pointer; background: #fff; color: #132026; }
        .btn.primary { background: #155e4d; border-color: #155e4d; color: #fff; }
        .btn.danger { background: #fff; border-color: #c2492a; color: #c2492a; }
        .btn.ghost { background: #f7f4ee; }
        .btn.embed { width: 100%; margin-top: 10px; font-size: 11px; }
        .trace { display: flex; flex-direction: column; gap: 6px; max-height: 290px; overflow-y: auto; }
        .event { border-left: 3px solid #155e4d; background: #f7f4ee; border-radius: 0 8px 8px 0; padding: 6px 8px; font-size: 11px; }
        .event.ev-warn { border-left-color: #c2820a; }
        .event.ev-bad { border-left-color: #c2492a; background: #fff5f2; }
        .ev-head { display: flex; justify-content: space-between; font-family: ui-monospace, Consolas, monospace; font-weight: 700; color: #1f333c; margin-bottom: 2px; }
        .ev-msg { color: #3d4f57; }
        .muted { color: #6c7a81; }
        code { font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
      </style>
      <div class="panel">
        <div class="head">
          <div class="title">Consent &amp; Privacy Inspector</div>
          <span class="pill">MVP 0.3</span>
        </div>
        <div class="section-label">Step Budget · ${this._stepUsed} / ${this._stepMax}</div>
        <div class="meter"><div class="meter-fill"></div></div>
        ${consentHtml}
        <button type="button" class="btn ghost" id="forget-reads">Revoke saved reads</button>
        ${redactedHtml}
        <div class="section-label">Cross-Origin Trace</div>
        <div class="trace">${traceHtml}</div>
        <button type="button" class="btn embed" id="copy-embed">Copy 2-Line Embed Snippet</button>
      </div>
    `;

    const pending = this._pendingConsent;
    for (const btn of this.shadowRoot.querySelectorAll("[data-decision]")) {
      btn.addEventListener("click", () => { if (pending === this._pendingConsent) this._resolveConsent(btn.getAttribute("data-decision")); });
    }
    this.shadowRoot.getElementById("forget-reads")?.addEventListener("click", () => {
      this.dispatchEvent(new CustomEvent("revoke-reads"));
      this._resolveConsent("decline");
    });
    const copyBtn = this.shadowRoot.getElementById("copy-embed");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(EMBED_SNIPPET);
          copyBtn.textContent = "Copied! Paste into any HTML page";
          setTimeout(() => { copyBtn.textContent = "Copy 2-Line Embed Snippet"; }, 1800);
        } catch {
          copyBtn.textContent = "Embed snippet ready in README";
        }
      });
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("agentic-consent-inspector")) {
  customElements.define("agentic-consent-inspector", AgenticConsentInspector);
}

export { AgenticConsentInspector, EMBED_SNIPPET };
