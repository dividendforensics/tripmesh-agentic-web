import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AgentNetwork, validateNetwork as officialValidate } from "../runtime/kernel.js";
import { ActionRegistry } from "../runtime/actions.js";
import { validateNetwork } from "../runtime/agentic-runtime.js";
import { askBeforeSameOriginPartners } from "../assistant-mount.js";
import { registerActions } from "../site-actions.js";
import { registerActions as harbor, check_availability, create_room_hold } from "../peers/harbor-stay/site-actions.js";
import { registerActions as hearth, quote_group_dinner } from "../peers/hearth-table/site-actions.js";

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const names = (register) => { const r = new ActionRegistry(); register({ register: (d) => r.register({ base: "https://x.test", network: "n" }, d) }); return [...r.entries.values()]; };

describe("official runtime integration", () => {
  for (const [dir, net, register] of [["", "tripmesh_concierge", registerActions], ["peers/harbor-stay/", "harbor_stay", harbor], ["peers/hearth-table/", "hearth_table", hearth]]) {
    it(`${net}: official kernel accepts it and the page registers every action it names`, () => {
      const network = json(`${dir}${net}.network.json`);
      expect(officialValidate(new AgentNetwork(network, net)).errors).toEqual([]);
      const registered = names(register).map((a) => a.name).sort();
      expect(json(`${dir}agent-manifest.json`).actions.agentTools.slice().sort()).toEqual(registered);
      expect(network.tools.filter((t) => t.toolbox).map((t) => t.toolbox.replace("website_", "")).sort()).toEqual(registered);
    });
  }
  it("budget answers and board changes ask first, and no agent can write the private vault", () => {
    const actions = names(registerActions);
    expect(actions.filter((a) => a.effect !== "read").map((a) => [a.name, a.effect])).toEqual([["check_private_budget", "irreversible"], ["add_itinerary_item", "irreversible"], ["save_demo_hold", "irreversible"]]);
    expect(JSON.stringify(json("tripmesh_concierge.network.json"))).not.toContain("update_private_vault");
  });
  it("same-origin partner: nothing loads on decline, unknown answer, and loads once on allow", async () => {
    for (const [answer, loads] of [["decline", 0], ["whatever", 0], ["allow", 1]]) {
      let n = 0; const asked = [];
      const engine = { top: null, requestConsent: async (i) => (asked.push(i), answer), resolveRemote: async () => (n++, { invoke: async () => ({ result: "ok", slyData: {} }) }) };
      askBeforeSameOriginPartners(engine);
      const session = await engine.resolveRemote("https://a.test/p/net", [], null, null, "https://a.test/site");
      const { result } = await session.invoke({ user_message: { text: "4 guests" } });
      expect([n, asked[0].requestText, result === "ok"]).toEqual([loads, "4 guests", loads === 1]);
    }
  });
  it("page validator reports an undefined tool", () => {
    expect(validateNetwork({ metadata: { description: "x" }, tools: [{ name: "a", tools: ["ghost"] }] }, "a").ok).toBe(false);
  });
  it("impossible counts are refused", () => {
    expect([check_availability({ nights: -3 }), create_room_hold({ nights: 0 }), quote_group_dinner({ dinners: -1 })].map((r) => r.ok)).toEqual([false, false, false]);
  });
});
