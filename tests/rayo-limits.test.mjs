import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { registerActions } from "../bridge/bridge-actions.js";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const load = path => JSON.parse(read(path));
const file = "tripmesh_concierge";
const raw = load(file + ".network.json");
const network = new AgentNetwork(raw, file);
const limits = [
  "TripMesh cannot make real bookings or take payment.",
  "TripMesh does not verify real-time availability or guarantee allergen safety."
];

for (const path of [file, "peers/harbor-stay/harbor_stay", "peers/hearth-table/hearth_table"]) {
  it("preserves the JSON-compatible source when rebuilding " + path, () => {
    expect(load(path + ".hocon")).toEqual(load(path + ".network.json"));
  });
}
for (const line of limits) {
  it("includes a complete sentence in both raw limits and expanded agent instructions: " + line, () => {
    const lines = raw.commondefs.replacement_strings.grounding_rules.split("\n");
    expect(lines.filter(v => v === line)).toHaveLength(1);
    for (const agent of [file, "budget_guardian", "itinerary_architect"]) {
      expect(network.getAgentSpec(agent).instructions.split("\n")).toContain(line);
    }
  });
}
it("keeps full-request consent and makes no claims of booking elsewhere", () => {
  const rules = network.getAgentSpec(file).instructions;
  expect(rules).toContain("shows your full request");
  expect(rules).not.toMatch(/first 140 characters|say it is done on this site's own page/);
  expect(validateNetwork(network).errors).toEqual([]);
});
it("exposes exactly one read on the root bridge, even after adding agent instructions", async () => {
  const actions = [];
  registerActions({ register: action => actions.push(action) });
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({
    name: "get_public_demo_scope", effect: "read", availability: "bridge",
    callerOrigins: ["*"], inputSchema: {additionalProperties: false, properties: {}}
  });
  const result = await actions[0].execute({});
  expect(result.demoOnly).toBe(true);
  expect(result.limitations.join(" ")).toMatch(/no real bookings or payment/i);
});
