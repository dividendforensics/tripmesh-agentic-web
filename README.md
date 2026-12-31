# TripMesh — Privacy-First Federated Travel & Retreat Planner

Built for the **Open Agentic Web Challenge** (Cognizant AI Lab · MIT NANDA · Mozilla Otari), built to **Worldwide Agentic Web MVP Profile 0.3**.

**Live Site (GitHub Pages):** https://dividendforensics.github.io/tripmesh-agentic-web/  
**Root Manifest:** [`agent-manifest.json`](agent-manifest.json) · **Network Graph:** [`tripmesh_concierge.network.json`](tripmesh_concierge.network.json) · **Link Map:** [`links.json`](links.json) · **A2A Card:** [`.well-known/agent-card.json`](.well-known/agent-card.json)

**Synthetic demo only.** The rooms, menus and prices are samples. A demo hold saves a local example. It cannot reserve inventory or charge anyone. The demo does not check live availability or guarantee allergen safety.

## Architecture

```mermaid
flowchart LR
  User["Visitor Browser\n(your own AI key)"] --> Vault[("Private sly_data Vault\nmax_budget_usd, allergies, notes")]
  User --> Front["tripmesh_concierge\n(Front Agent)"]
  Front --> BG["budget_guardian\n(Local-only check)"]
  BG -. "deny-by-default" .-x Peer1
  Front -- "Consent Card\n(public query only)" --> Peer1["Harbor Stay Peer\n./peers/harbor-stay/harbor_stay"]
  Front -- "Consent Card\n(public query only)" --> Peer2["Hearth Table Peer\n./peers/hearth-table/hearth_table"]
  Front -- "Consent Card\n(optional external)" --> OAW["Open Agentic Web\nworldwideagenticweb.org"]
  Front --> Inspector["<agentic-consent-inspector>\n(Embeddable Web Component)"]
```

## Three interconnected demo networks

Serve the entire project from one site root. Each peer has its own manifest and network definition. Both pages load the shared assistant and styles from the project root. Serving only a peer folder as a separate site is unsupported.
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

## Interoperability & Community Feedback

In [Issue #1](https://github.com/dividendforensics/tripmesh-agentic-web/issues/1#issuecomment-8236380681), Akshit Gupta (akshit9162) reported running Rayo against a locally served copy of [the earlier fix branch at 79d4249](https://github.com/dividendforensics/tripmesh-agentic-web/commit/79d4249beba11f0f694f653624bb99359c00e572). Rayo found nine agents, a front agent and no undefined tool or partner references. The root bridge answered the runtime and exposed one read-only action to other sites, `get_public_demo_scope`.

The review also identified a false positive in Rayo. It had counted unrelated functions in an imported module as partner actions. [Rayo change 59a2ed6](https://github.com/akshit9162/rayo/commit/59a2ed627e61f8e43d5a4c34b6a2035488b87736) narrowed that analysis to the imported export and recognized the registration helper. The private vault update was never a shared bridge action in that review.

Following the suggestion in the thread, this candidate states its limits in the network's `commondefs` so readers can find them without calling the bridge.

- TripMesh cannot make real bookings or take payment.
- TripMesh does not verify real-time availability or guarantee allergen safety.

The feedback covers the earlier local build. It provides no certification, competition result or confirmation that the live site runs this candidate. A public crawl after deployment is still needed.

## Run Locally & Test
```bash
npm install
npm test        # Unit tests; run the official conformance check separately
npm run serve   # Opens static site on http://127.0.0.1:8090/
```

## How it runs
- **Ask TripMesh** runs the published network (`tripmesh_concierge.network.json`) with a modified copy of the Agentic Web runtime. See [upstream notices and changes](UPSTREAM-NOTICE.md). Any question goes to the front agent, which can call `itinerary_architect`, `budget_guardian`, Harbor Stay, Hearth Table and the World Wide Agentic Web guide. It needs your own AI provider key.
- **Scripted walkthrough** needs no key and no model. It follows fixed steps and is not the agent network.
- Harbor Stay and Hearth Table each run their own network on their own page.

## Privacy
- The budget, dietary labels and notes stay in page memory. The assistant names catalogue records only: the page takes every dish tag, price and total from its own frozen copy of the catalogues, so an invented tag or total changes nothing.
- You agree to each answer about your budget, after seeing the exact plan. One yes gives one yes-or-no answer. Answers to several plans still narrow the budget down, and the dialog says so.
- The assistant can learn which sample dishes match your dietary labels without a separate question. Anything you type in the chat goes to your AI provider.
- Each assistant request to a partner asks for a fresh decision, including partners on this same origin (`assistant-mount.js`). For requests longer than 140 characters, expand **Show full request** before deciding. Itinerary and hold changes ask first too.
- The assistant supports a limited subset of MCP input schemas. It skips tools with unsupported constraints such as unions, patterns and composition. A file-read approval never authorizes sending a request.
- Other sites can call only the bridge's reads: a demo scope, sample rooms and sample dishes.
- Your key is saved in this browser's localStorage and goes only to the router you choose. Delete it in AI model settings.

## Limits

Demo holds stay in page memory. Reloading the page starts a new session. The store can also be initialized from a public snapshot in tests. When a restored row matches a new hold, the store blocks a repeat because the snapshot leaves out private meal preferences. Review the existing row before planning another meal. Within a live session, different dietary selections remain distinct. A demo hold never books a room or a table.
- All rooms, dishes, prices and holds are synthetic. There is no booking, payment or live availability, and tags are not allergy advice.
- Partner files behind a redirect are refused, on every path, even a redirect within one site. A browser would contact the target before the page could ask. This is stricter than the specification, so such a partner must publish its direct address.
- Partner pages can be framed only from this site and worldwideagenticweb.org.

## Build
`*.hocon` files are the source. Rebuild with the official `skills/agentify-website/scripts/build_network.mjs`; do not edit `*.network.json` by hand.

## License
[MIT](LICENSE). Bundled upstream parts are Apache-2.0, see `UPSTREAM-NOTICE.md`.
