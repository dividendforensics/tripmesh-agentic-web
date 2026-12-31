import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { AgentNetwork } from "../runtime/kernel.js";
import { parseTripParams } from "../runtime/trip-params.js";

const source = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
for (const [site, name] of [["","tripmesh_concierge"], ["peers/harbor-stay/","harbor_stay"], ["peers/hearth-table/","hearth_table"]]) {
  it("never directs the visitor to book on the demo page for " + name, () => {
    const raw = JSON.parse(source(site + name + ".network.json"));
    const manifest = JSON.parse(source(site + "agent-manifest.json"));
    const net = new AgentNetwork(raw, name);
    const agent = net.getAgentSpec(manifest.networks[0].front_man);
    for (const rules of [raw.commondefs.replacement_strings.grounding_rules, agent.instructions]) {
      expect(rules).toContain("Tell the visitor when a request is outside the demo.");
      expect(rules).toContain("cannot make real bookings");
      expect(rules).not.toMatch(/say it is done on this site's own page/i);
    }
    if (site) expect(source(site+"index.html")).toContain("shared runtime");
  });
}

it("distinguishes the browser demo from optional paid model access and local planning", () => {
  expect(source("index.html")).toContain("may incur charges");
  expect(source("app.js")).toMatch(/data-act="add-plan">[^<]*Local/);
});

const prefix="2 nights, 4 guests, ";
for (const phrase of ["no extra pillows", "no late check-in", "no smoking room", "no street noise",
  "no top floor", "no ground floor", "no elevator noise", "no extra towels please",
  "no late arrivals and no loud music", "no loud music after 10pm", "please no loud music",
  "no early checkout for us", "no twin beds", "no shared bathroom", "no housekeeping",
  "without breakfast noise", "no balcony", "no extra towels, quiet street", "without additional bedding",
  "please no high floors or double beds", "no shared showers", "no early arrivals before 9:30 am"]) {
  it("leaves final dietary confirmation to the visitor for " + phrase, () => {
    expect(parseTripParams(prefix + phrase)).toMatchObject({ok:true, dietaryTags:[], dietaryConfirmed:false});
    expect(parseTripParams(prefix + phrase, "sesame-free").ok).toBe(false);
  });
}
for (const phrase of ["no extra pillows, lupin", "no twin beds and no celery", "no balcony or shrimp",
  "no smoking room, fish allergy", "no ground floor and no mustard", "sesame allergy, no elevator noise",
  "no top floor, no eggs", "no loud music after 10pm, peanut-free", "no extra pillows, contains-nuts",
  "no dairy or soy, no early arrivals", "no extra pillows and zxfood", "without breakfast noise or shellfish",
  "no twin beds, unknown allergy", "no top floor, no pork", "no shared bathroom and sesame",
  "no extra pillows, no sesame, quiet street"]) {
  it("does not drop an unknown condition from " + phrase, () => {
    expect(parseTripParams(prefix + phrase).ok).toBe(false);
  });
}
