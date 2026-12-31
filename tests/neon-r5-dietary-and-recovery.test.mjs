import http from "node:http";
import { describe, expect, it } from "vitest";
import { parseTripParams } from "../runtime/trip-params.js";
import { DEFAULT_MAX_CALLS, LlmClient } from "../runtime/llm.js";
import { Engine } from "../runtime/engine.js";

function mockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => handler(req, res, body));
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

describe("NEON G17 R5: Claude #136 dietary precision & 503 recovery", () => {
  it("keeps mixed unsupported dietary conditions held and reports ALL supported + unsupported tags", () => {
    for (const [prompt, sup, uns] of [
      ["2 nights for 2 guests, no fish, no nuts", ["nut-free"], ["fish"]],
      ["2 nights for 2 guests, neither nuts nor fish", ["nut-free"], ["fish"]],
      ["2 nights for 2 guests, allergic to nuts, dairy and fish", ["nut-free", "dairy-free"], ["fish"]],
      ["2 nights for 2 guests, no cots or fish", [], ["fish"]],
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.mealsHeld, prompt).toBe(true);
      for (const t of sup) {
        expect(r.supportedTags, `${prompt} missing supported ${t}`).toContain(t);
        expect(r.reason, `${prompt} reason missing ${t}`).toContain(t);
      }
      for (const u of uns) {
        expect(r.unsupportedConditions.some((x) => x.includes(u)), `${prompt} missing unsupported ${u}`).toBe(true);
        expect(r.reason, `${prompt} reason missing ${u}`).toContain(u);
      }
    }
  });

  it("allows supported-only compound lists and non-food lodging exclusions without false holds", () => {
    for (const [prompt, expectTags] of [
      ["2 nights for 2 guests, allergic to nuts and dairy", ["nut-free", "dairy-free"]],
      ["2 nights for 2 guests, no nuts, no gluten", ["nut-free", "gluten-free"]],
      ["2 nights for 2 guests, quiet room without connecting door", []],
      ["2 nights for 2 guests, no cots or cribs", []],
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(true);
      expect(r.mealsHeld, prompt).toBe(false);
      for (const t of expectTags) expect(r.dietaryTags, prompt).toContain(t);
    }
  });

  it("still holds unsupported combos beside supported tags (peanuts, unknown words, or-clauses)", () => {
    for (const prompt of [
      "2 nights for 2 guests, allergic to nuts and peanuts",
      "2 nights for 2 guests, no nuts, mysteryword",
      "2 nights for 2 guests, no nuts or dairy",
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.mealsHeld, prompt).toBe(true);
    }
  });

  it("tightens DEFAULT_MAX_CALLS to 12 and resets 503 stoppedOnError on a new turn", async () => {
    expect(DEFAULT_MAX_CALLS).toBe(12);
    let mode = "503";
    let hits = 0;
    const srv = await mockServer((_req, res) => {
      hits += 1;
      if (mode === "503") {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("temporary overload");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end('data: {"model":"m","choices":[{"index":0,"delta":{"content":"recovered"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
    try {
      const llm = new LlmClient({ baseUrl: srv.url, apiKey: "local-mock", mock: false });
      const eng = new Engine({ originUrl: "https://home.test/root" });
      eng.top = {
        base: "https://home.test/root",
        bundleUrl: "",
        integrity: null,
        manifest: { allowed_peers: [], peer_policy: { mode: "closed" } },
        llm,
        network: {
          name: "top",
          config: { llm_config: { model_name: "m" } },
          linkLabels: {},
          findFrontMan: () => "front",
          getAgentSpec: () => ({ name: "front", instructions: "Reply concisely.", tools: [] }),
        },
      };
      await expect(eng.runTurn("first turn")).rejects.toThrow();
      expect(hits).toBe(1);
      // Same client stays paused until next user turn (or explicit resetGuard)
      await expect(llm.chat({ model: "m", messages: [{ role: "user", content: "dup" }] })).rejects.toThrow(/paused after previous error/i);
      expect(hits).toBe(1);
      // New user turn clears the previous turn's transient error pause and succeeds
      mode = "ok";
      const res = await eng.runTurn("second turn");
      expect(res.text).toContain("recovered");
      expect(hits).toBe(2);
    } finally {
      await srv.close();
    }
  });
});
