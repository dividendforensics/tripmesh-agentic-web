# TripMesh upstream attribution and changes

The browser runtime and bridge components derive from [Cognizant AI Labs Agentic Web](https://github.com/cognizant-ai-labs/agentic-web). They retain their Apache-2.0 notices and [licence](runtime/LICENSE.txt). Keep the [upstream runtime notes](runtime/UPSTREAM-README.md) with this distribution. The existing MIT licence covers the original TripMesh work. Rooms, meals and transactions are simulated.

The original project credited upstream revision `c108374` for the imported runtime, the peer bridge modules, the bridge HTML and assistant.css. That historical source has not been reverified here. The reproducible comparison below uses the locally pinned [reference snapshot](https://github.com/cognizant-ai-labs/agentic-web/tree/9211d76cf2d532b027127bc1aca3ef78b112964b/skills/agentify-website/runtime). Its commit is `9211d76cf2d532b027127bc1aca3ef78b112964b`.

## Changes recorded on 2026-12-31

The [comparison patch](runtime/TRIPMESH-PATCHES.diff) covers the 38 matching paths under runtime/ and the seven matching JavaScript modules in each peer's runtime/ directory. For each peer, the reference files are copies of the corresponding modules from the same upstream runtime. Ten files differ. Each carries a modification notice.

- `runtime/actions.js` requires explicit confirmation and copies action arguments before confirmation.
- `runtime/action-transport.js` and its two peer copies bound the set of request IDs and reject repeated or empty IDs.
- `runtime/engine.js` asks for a new decision on each outbound assistant request. It does not retain standing approvals. It also applies origin and private-header restrictions.
- `runtime/remote.js` and `runtime/sandbox.js` limit file and tool bundle retrieval and reject redirects.
- `runtime/runner.js` limits partner REST operations and checks MCP tools against a restricted input schema before use. Unsupported constraints exclude a tool.
- `runtime/ui.js` presents one-time approval or refusal. For messages longer than 140 characters, expand Show full request to see all text.
- `runtime/llm.js` limits output to 1,024 tokens by default. The default call cap is 12, concurrency is 4 and the timeout is 30 seconds. A failed request pauses further calls until reset. These controls do not guarantee a monetary spending limit.

For a file comparison, start with the reference paths described above and run `git apply --check runtime/TRIPMESH-PATCHES.diff` followed by `git apply runtime/TRIPMESH-PATCHES.diff` in a separate copy. The patch does not install the application. It excludes TripMesh-specific modules such as agentic-runtime.js, trip-params.js, peer-boundary.js, site actions, bridge registration and the rest of the site.
