# TripMesh — Privacy-First Federated Travel & Retreat Planner

Built for the **Open Agentic Web Challenge** (Cognizant AI Lab · MIT NANDA · Mozilla Otari), strictly conforming to **Worldwide Agentic Web MVP Profile 0.3**.

**Live Site (GitHub Pages):** https://dividendforensics.github.io/tripmesh-agentic-web/  
**Root Manifest:** [`agent-manifest.json`](agent-manifest.json) · **Network Graph:** [`tripmesh_concierge.network.json`](tripmesh_concierge.network.json) · **Link Map:** [`links.json`](links.json) · **A2A Card:** [`.well-known/agent-card.json`](.well-known/agent-card.json)

## Architecture

```mermaid
flowchart LR
  User["Visitor Browser\n(BYOK in sessionStorage)"] --> Vault[("Private sly_data Vault\nmax_budget_usd, allergies, notes")]
  User --> Front["tripmesh_concierge\n(Front Agent)"]
  Front --> BG["budget_guardian\n(Local-only check)"]
  BG -. "deny-by-default" .-x Peer1
  Front -- "Consent Card\n(public query only)" --> Peer1["Harbor Stay Peer\n./peers/harbor-stay/harbor_stay"]
  Front -- "Consent Card\n(public query only)" --> Peer2["Hearth Table Peer\n./peers/hearth-table/hearth_table"]
  Front -- "Consent Card\n(optional external)" --> OAW["Open Agentic Web\nworldwideagenticweb.org"]
  Front --> Inspector["<agentic-consent-inspector>\n(Embeddable Web Component)"]
```

## Published Agentic Sites (3 Interconnected Networks)
| Site | Manifest | Network Definition | Role |
| --- | --- | --- | --- |
| **TripMesh Concierge** (Root) | [`agent-manifest.json`](agent-manifest.json) | [`tripmesh_concierge.network.json`](tripmesh_concierge.network.json) | Caller orchestrator + local budget guardian + CRUSE UI |
| **Harbor Stay** (Peer #1) | [`peers/harbor-stay/agent-manifest.json`](peers/harbor-stay/agent-manifest.json) | [`peers/harbor-stay/harbor_stay.network.json`](peers/harbor-stay/harbor_stay.network.json) | Coastal lodging inventory, step-free rooms, demo holds |
| **Hearth Table** (Peer #2) | [`peers/hearth-table/agent-manifest.json`](peers/hearth-table/agent-manifest.json) | [`peers/hearth-table/hearth_table.network.json`](peers/hearth-table/hearth_table.network.json) | Allergen-tagged coastal menu & group dinner quotes |

## Community Tool: `<agentic-consent-inspector>` (2-Line Embed)
Any Open Agentic Web website can drop our zero-dependency Consent & `sly_data` Redaction Inspector onto its page:

```html
<script type="module" src="https://dividendforensics.github.io/tripmesh-agentic-web/components/agentic-consent-inspector.js"></script>
<agentic-consent-inspector id="inspector"></agentic-consent-inspector>
```

## Run Locally & Test
```bash
npm install
npm test        # Validates MVP Profile 0.3 conformance, sly_data redaction, consent denial, budgets
npm run serve   # Opens static site on http://127.0.0.1:8090/
```

## Provider Modes (BYOK & Privacy)
- **Keyless Demo Mode** works out of the box with zero API keys — still executing real manifest resolution, real Consent Cards, real `sly_data` redaction, and real CRUSE cards.
- **Live BYOK Mode** supports **Google Gemini**, **Mozilla Otari**, **OpenAI**, and **local Ollama**. Keys live strictly in browser `sessionStorage` and are sent **only** to the selected LLM router — never to peer sites.

## License
[MIT](LICENSE)

## Interoperability repair (live verification pending)
- Three networks resolve all references under the reference runtime validator as of upstream commit c1083748806d7c1d84fea06e85142630c39f73cb. Read-only public bridges expose only synthetic catalog facts and a demo scope. The root private state and writes are never shared.
- Invalid room IDs and unavailable menu-tag combinations fail closed. Dietary labels are applied locally. Missing peers do not produce a misleading within-budget result.
- This is still synthetic data, not a real travel supplier, reservation, or medical safety guarantee. The actual cross-origin browser handshake, official full judging run, and deployed verification are still pending; do not treat local validation as a live interoperability pass. Local Vitest suite: npm ci; npm test.
