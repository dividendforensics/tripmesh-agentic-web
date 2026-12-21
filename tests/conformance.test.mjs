import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateManifest, validateNetwork } from "../runtime/agentic-runtime.js";

function readJson(relPath) {
  return JSON.parse(readFileSync(resolve(relPath), "utf8"));
}

describe("Open Agentic Web MVP Profile 0.3 conformance", () => {
  const sites = [
    { label: "TripMesh root", dir: ".", expectedNetwork: "tripmesh_concierge" },
    { label: "Peer: Harbor Stay", dir: "peers/harbor-stay", expectedNetwork: "harbor_stay" },
    { label: "Peer: Hearth Table", dir: "peers/hearth-table", expectedNetwork: "hearth_table" }
  ];

  for (const site of sites) {
    it(`${site.label} publishes a valid agent-manifest.json, resolved network JSON, and links.json`, () => {
      const manifestPath = resolve(site.dir, "agent-manifest.json");
      const linksPath = resolve(site.dir, "links.json");
      expect(existsSync(manifestPath)).toBe(true);
      expect(existsSync(linksPath)).toBe(true);

      const manifest = readJson(manifestPath);
      const manifestCheck = validateManifest(manifest);
      expect(manifestCheck.errors).toEqual([]);
      expect(manifestCheck.ok).toBe(true);

      const entry = manifest.networks.find((n) => n.name === site.expectedNetwork);
      expect(entry).toBeTruthy();

      const networkPath = resolve(site.dir, entry.hocon);
      expect(existsSync(networkPath)).toBe(true);

      const network = readJson(networkPath);
      const netCheck = validateNetwork(network, entry.front_man);
      expect(netCheck.errors).toEqual([]);
      expect(netCheck.ok).toBe(true);

      const links = readJson(linksPath);
      expect(links.version).toBe(1);
      expect(links.networks[site.expectedNetwork]).toBeDefined();
    });
  }

  it("publishes a valid A2A discovery agent card", () => {
    const card = readJson(".well-known/agent-card.json");
    expect(card.name).toBe("TripMesh Concierge");
    expect(Array.isArray(card.skills)).toBe(true);
    expect(card.skills.length).toBeGreaterThanOrEqual(2);
  });
});
