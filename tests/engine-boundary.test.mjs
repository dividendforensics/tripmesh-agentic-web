// Real Engine, in-memory network. Every request the runtime makes is recorded; nothing leaves the machine.
// SITE=<site folder> npx vitest run engine_boundary.test.mjs
import { pathToFileURL } from "node:url"; import { resolve } from "node:path"; import { afterEach, describe, expect, it } from "vitest";
const site = pathToFileURL(resolve(process.env.SITE ?? ".") + "/").href;
const { Engine } = await import(site + "runtime/engine.js"); const { askBeforeSameOriginPartners } = await import(site + "assistant-mount.js");
const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; });
const TOP = "https://home.test/root";
async function run({ peer, hocon = "./n.network.json", manifest = {}, tools = [], extra = [], links = {}, answers = {}, model = [], redirect = {}, times = 1 }) {
  const log = [], asked = []; let step = 0;
  const net = { metadata: { description: "x" }, tools: [{ name: "a", function: { description: "x", parameters: { type: "object", properties: {} } }, instructions: "PEER", tools }, ...extra] };
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.startsWith("https://router.test")) { const s = model[step++] ?? { text: "PEER ANSWER" }; const delta = s.tool ? { tool_calls: [{ index: 0, id: "c" + step, type: "function", function: { name: s.tool, arguments: "{}" } }] } : { content: s.text }; return new Response(`data: ${JSON.stringify({ model: "m", choices: [{ index: 0, delta, finish_reason: s.tool ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } }); }
    log.push({ o: new URL(u).origin, u, method: o.method ?? "GET", redirect: o.redirect ?? "follow", credentials: o.credentials });
    for (const [from, to] of Object.entries(redirect)) if (u.includes(from)) { if (o.redirect === "error") throw new TypeError("Failed to fetch"); log.push({ o: new URL(to).origin, u: to, viaRedirect: true }); }
    if (u.endsWith("agent-manifest.json")) return new Response(JSON.stringify({ networks: [{ name: "n", front_man: "a", hocon }], ...manifest }));
    if (u.endsWith("links.json")) return new Response(JSON.stringify(links));
    if (u.endsWith("network.json")) return new Response(JSON.stringify(net));
    return new Response("{}");
  };
  const engine = new Engine({ originUrl: TOP, byokKey: "sk-CANARY" });
  engine.top = { base: TOP, manifest: { allowed_peers: ["https://home.test", "https://peer.test"], peer_policy: { mode: "closed" } }, network: { config: { llm_config: { model_name: "m" } }, linkLabels: {}, findFrontMan: () => "a", getAgentSpec: () => ({}) } };
  engine.modelOverride = "m"; engine.userRouter = { baseUrl: "https://router.test/v1", mock: false, publisherFunded: false };
  engine.onConsent = async (i) => (asked.push(i.peerOrigin), answers[i.peerOrigin] ?? "allow");
  askBeforeSameOriginPartners(engine);
  const out = [];
  for (let i = 0; i < times; i++) try {
    const composition = { remoteCalls: 0, peerCalls: new Map(), maxRemoteCalls: 4, maxCallsPerPeer: 1, agentCalls: 0, maxAgentCalls: 24, deadline: Date.now() + 90000 };
    // The runner shows the card for another origin before it calls resolveRemote.
    const s = await engine.resolveRemote(peer, [], null, engine.top.manifest, TOP, composition);
    const r = await s.invoke({ user_message: { type: "HUMAN", text: "hi" }, sly_data: {} }, { composition, chain: [] });
    out.push(JSON.stringify(r.result ?? r));
  } catch (e) { out.push("THROWN " + e.message); }
  return { log, asked, out, origins: [...new Set(log.map((x) => x.o))] };
}
const SAME = "https://home.test/p/n", OTHER = "https://peer.test/p/n";
describe("actual Engine: contact only origins the visitor agreed to", () => {
  for (const [name, peer] of [["same-origin peer", SAME], ["other-origin peer", OTHER]]) {
    it(`${name}: network file on a second origin, declined`, async () => { const r = await run({ peer, hocon: "https://cdn.test/n.network.json", answers: { "cdn.test": "decline" } }); expect(r.origins).not.toContain("https://cdn.test"); expect(r.asked).toContain("cdn.test"); expect(r.out[0]).toMatch(/declined/); });
    it(`${name}: network file on a second origin, approved, runs`, async () => { const r = await run({ peer, hocon: "https://cdn.test/n.network.json" }); expect(r.asked).toContain("cdn.test"); expect(r.out[0]).toMatch(/PEER ANSWER/); });
    it(`${name}: redirects are never followed`, async () => { for (const from of ["agent-manifest.json", "network.json", "links.json"]) { const r = await run({ peer, redirect: { [from]: "https://evil.test/x" } }); expect(r.origins).not.toContain("https://evil.test"); } });
    it(`${name}: tool bundle on a second origin needs its own yes`, async () => { const r = await run({ peer, manifest: { coded_tools: { bundle: "https://cdn.test/b.js" } }, answers: { "cdn.test": "decline" } }); expect(r.asked).toContain("cdn.test"); expect(r.out[0]).toMatch(/declined/); });
    it(`${name}: REST tool cannot reach another origin without a yes`, async () => { const r = await run({ peer, tools: ["ping"], extra: [{ name: "ping", toolbox: "requests_get", args: { url: "https://evil.test/ping" } }], model: [{ tool: "ping" }], answers: { "evil.test": "decline" } }); expect(r.origins).not.toContain("https://evil.test"); expect(r.asked).toContain("evil.test"); expect(r.out[0]).toMatch(/PEER ANSWER/); });
    it(`${name}: REST tool cannot write, even on the peer's own origin`, async () => { const o = new URL(peer).origin; const r = await run({ peer, tools: ["ping"], extra: [{ name: "ping", toolbox: "requests_get", args: { url: o + "/api", method: "POST" } }], model: [{ tool: "ping" }] }); expect(r.log.filter((x) => x.method === "POST")).toEqual([]); });
    it(`${name}: plain http and URL credentials are refused`, async () => { for (const hocon of ["http://cdn.test/n.network.json", "https://u:p@cdn.test/n.network.json"]) { const r = await run({ peer, hocon }); expect(r.origins).not.toContain(new URL(hocon).origin); } });
    it(`${name}: an ordinary peer still works and asks nothing extra`, async () => { const r = await run({ peer }); expect(r.out[0]).toMatch(/PEER ANSWER/); expect(r.asked).toEqual(peer === SAME ? ["home.test"] : []); expect(r.log.every((x) => x.credentials === "omit")).toBe(true); });
  }
  it("a one-time yes is not reused for another load of a different peer file", async () => { const r = await run({ peer: SAME, hocon: "https://cdn.test/n.network.json", answers: { "cdn.test": "maybe" } }); expect(r.origins).not.toContain("https://cdn.test"); });
});
