import http from "node:http";
import { describe, expect, it } from "vitest";
import { AgenticWebRuntime } from "../runtime/agentic-runtime.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { TraceBus } from "../runtime/trace.js";
import { parseTripParams, dietaryLabelsIn } from "../runtime/trip-params.js";
import { buildToolTable, dispatchToolCall, runAgent, validateMcpArgs } from "../runtime/runner.js";
import { runAgentLangChain } from "../runtime/generated/agent-runner.bundle.js";
import { canonicalHold, canonicalPlan, PrivateChecks } from "../private-checks.js";
import { createSiteActionHandlers } from "../site-actions.js";
import { check_availability, create_room_hold } from "../peers/harbor-stay/site-actions.js";
import { filter_allergen_safe, quote_group_dinner } from "../peers/hearth-table/site-actions.js";

function makeMemoryStore() {
  const state = { itinerary: [], holds: [], vault: { max_budget_usd: 950, dietary_allergies: "nut-free", private_notes: "SECRET_NOTE" }, budgetEpoch: 1 };
  return {
    getPublicState: () => ({ itinerary: structuredClone(state.itinerary), holds: structuredClone(state.holds) }),
    addItineraryItem: (e) => state.itinerary.push(e),
    addHold: (h) => state.holds.push(h),
    updateVault: (p) => Object.assign(state.vault, p),
    readVaultLocally: () => ({ ...state.vault, budgetEpoch: state.budgetEpoch }),
  };
}

function makeMockOpenAiServer(toolCallsByTurn) {
  let turn = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const idx = turn++;
      const tc = toolCallsByTurn[idx] || null;
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      if (tc) {
        const delta = {
          id: `chatcmpl-${idx}`,
          object: "chat.completion.chunk",
          model: "mock-local",
          choices: [{
            index: 0,
            delta: {
              role: "assistant",
              tool_calls: [{ index: 0, id: `call_${idx}`, type: "function", function: { name: tc.name, arguments: JSON.stringify(tc.args) } }],
            },
            finish_reason: null,
          }],
        };
        const end = {
          id: `chatcmpl-${idx}`,
          object: "chat.completion.chunk",
          model: "mock-local",
          choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
        };
        res.write(`data: ${JSON.stringify(delta)}\n\n`);
        res.write(`data: ${JSON.stringify(end)}\n\n`);
      } else {
        const delta = {
          id: `chatcmpl-${idx}`,
          object: "chat.completion.chunk",
          model: "mock-local",
          choices: [{ index: 0, delta: { role: "assistant", content: "DONE_NO_CALL" }, finish_reason: null }],
        };
        const end = {
          id: `chatcmpl-${idx}`,
          object: "chat.completion.chunk",
          model: "mock-local",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        };
        res.write(`data: ${JSON.stringify(delta)}\n\n`);
        res.write(`data: ${JSON.stringify(end)}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/v1`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

describe("G17 R51-F04: hold confirmation keeps dietary tags local-only", () => {
  it("passes localDetails only to confirmation dialog, never to public state, export, or trace", async () => {
    const store = makeMemoryStore();
    const handlers = createSiteActionHandlers(store);
    const traceEvents = [];
    let confirmDetail = null;

    const runtime = new AgenticWebRuntime({
      onTrace: (e) => traceEvents.push(e),
      requestWriteConfirmation: async (detail) => {
        confirmDetail = detail;
        return true;
      },
    });

    const checked = canonicalHold(
      { peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["nut-free"] },
      store.readVaultLocally()
    );
    expect(checked.ok).toBe(true);

    const def = { name: "save_demo_hold", purpose: "Save demo hold", effect: "write" };
    const publicArgs = {
      holdCode: checked.hold.holdCode,
      peer: checked.hold.peer,
      item: checked.hold.item,
      estimatedTotalUsd: checked.hold.estimatedTotalUsd,
    };
    const res = await runtime.executeLocalAction(def, handlers.save_demo_hold, publicArgs, {
      localDetails: { "Dietary tags (local only)": checked.hold.menuTags.join(", ") },
    });
    expect(res.ok).toBe(true);
    expect(confirmDetail.localDetails).toEqual({ "Dietary tags (local only)": "nut-free" });
    expect(JSON.stringify(confirmDetail.args)).not.toMatch(/nut-free|menuTags|SECRET_NOTE/i);
    expect(JSON.stringify(store.getPublicState())).not.toMatch(/nut-free|menuTags|dietary_allergies|SECRET_NOTE/i);
    expect(JSON.stringify(handlers.get_trip_state())).not.toMatch(/nut-free|menuTags|dietary_allergies|SECRET_NOTE/i);
    expect(JSON.stringify(handlers.export_trip_plan())).not.toMatch(/nut-free|menuTags|dietary_allergies|SECRET_NOTE/i);
    expect(JSON.stringify(traceEvents)).not.toMatch(/nut-free|menuTags|dietary_allergies|SECRET_NOTE/i);
  });

  it("rejects vault drift before saving a dining hold", () => {
    const stale = canonicalHold(
      { peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["nut-free"] },
      { dietary_allergies: "nut-free, vegan" }
    );
    expect(stale.ok).toBe(false);
    const unsupported = canonicalHold(
      { peer: "hearth_table", room_id: "cedar-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["nut-free"] },
      { dietary_allergies: "nut-free, sesame-free" }
    );
    expect(unsupported.ok).toBe(false);
  });
});

describe("G17 R51-F06: MCP schema validation fail-closed before consent (source + bundle)", () => {
  it("rejects missing schema, additionalProperties:false without properties, extra keys, unsafe keys, and bad types", async () => {
    let asked = 0;
    let called = 0;
    const ctx = {
      baseOrigin: "https://top.test",
      displayOrigin: "top.test",
      isTop: true,
      mock: true,
      trace: { start: () => "s", end: () => {}, fail: () => {}, note: () => {} },
      requestConsent: async () => { asked++; return "decline"; },
    };
    const client = { url: "https://partner.test/mcp", callTool: async () => { called++; return "OK"; } };
    const cases = [
      { schema: undefined, args: {} },
      { schema: null, args: {} },
      { schema: "object", args: {} },
      { schema: { type: "object", additionalProperties: false }, args: { sneak: 1 } },
      { schema: { type: "object" }, args: { sneak: 1 } },
      { schema: { type: "object", properties: { q: { type: "string", minLength: 1 } }, required: ["q"], additionalProperties: false }, args: { q: "hi", extra: 1 } },
      { schema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, args: {} },
      { schema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, args: { q: 123 } },
      { schema: { type: "object", properties: { n: { type: "integer", minimum: 1, maximum: 5 } } }, args: { n: 2.5 } },
      { schema: { type: "object", properties: { n: { type: "integer", minimum: 1, maximum: 5 } } }, args: { n: 99 } },
      { schema: { type: "object", properties: { e: { type: "string", enum: ["a", "b"] } } }, args: { e: "c" } },
      { schema: { type: "object", properties: { arr: { type: "array", items: { type: "string" }, maxItems: 2 } } }, args: { arr: ["x", 2] } },
      { schema: { type: "object", properties: { q: { type: "string" } } }, args: JSON.parse('{"__proto__":{"polluted":true},"q":"x"}') },
      { schema: { type: "object", properties: { q: { type: "string" } } }, args: { constructor: "x", q: "x" } },
    ];
    for (const c of cases) {
      const out = await dispatchToolCall(ctx, { kind: "mcp", ref: client.url, mcpName: "t", requiresApproval: true, inputSchema: c.schema, client }, c.args, "p", []);
      expect(String(out)).toMatch(/^Error from MCP tool 't':/);
    }
    expect(asked).toBe(0);
    expect(called).toBe(0);

    // Valid 0-arg schema with empty args proceeds to consent
    const okZero = await dispatchToolCall(
      ctx,
      { kind: "mcp", ref: client.url, mcpName: "ping", requiresApproval: true, inputSchema: { type: "object", additionalProperties: false }, client },
      {},
      "p",
      []
    );
    expect(String(okZero)).toMatch(/declined/i);
    expect(asked).toBe(1);
    expect(called).toBe(0);
    expect(validateMcpArgs("ok", { type: "object", properties: { q: { type: "string" } }, required: ["q"], additionalProperties: false }, { q: "hello" })).toBeNull();
  });

  it("buildToolTable skips MCP tools with missing or invalid inputSchema", async () => {
    const skipped = [];
    const client = {
      url: "https://partner.test/mcp",
      listTools: async () => [
        { name: "no_schema", description: "bad" },
        { name: "bad_type", description: "bad", inputSchema: { type: "array" } },
        { name: "valid_zero", description: "ok", inputSchema: { type: "object", additionalProperties: false } },
      ],
    };
    const network = { classifyTool: () => ({ kind: "mcp" }), config: { tools: [] } };
    const ctx = {
      network,
      isTop: true,
      baseOrigin: "https://top.test",
      displayOrigin: "top.test",
      mock: true,
      requestConsent: async () => "allow",
      resolveMcp: async () => client,
      trace: { note: (k, d) => { if (k === "mcp_tool_skipped") skipped.push(d.tool); } },
    };
    const { toolByName } = await buildToolTable(ctx, { tools: ["https://partner.test/mcp"] }, [], "p");
    expect([...toolByName.keys()]).toEqual(["mcp_valid_zero"]);
    expect(skipped).toEqual(["no_schema", "bad_type"]);
  });

  it("bundled agent-runner.bundle.js (runAgentLangChain) and manual runner both block bad MCP args before consent", async () => {
    const srv = await makeMockOpenAiServer([
      { name: "mcp_no_props", args: { sneak: 1 } },
      { name: "mcp_lookup", args: { query: "ok", url: "https://evil.test" } },
      { name: "mcp_lookup", args: { query: 123 } },
      null,
    ]);
    try {
      for (const useBundle of [false, true]) {
        let asked = 0;
        let called = 0;
        const client = {
          url: "https://partner.test/mcp",
          listTools: async () => [
            { name: "no_props", description: "zero arg", inputSchema: { type: "object", additionalProperties: false } },
            { name: "lookup", description: "search", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } },
          ],
          callTool: async () => { called++; return "SHOULD_NOT_RUN"; },
        };
        const net = new AgentNetwork({
          metadata: { description: "test" },
          tools: [{ name: "front", tools: ["https://partner.test/mcp"], instructions: "test" }],
        }, "test_net");
        const toolResults = [];
        const trace = new TraceBus();
        trace.addEventListener("event", (e) => {
          if (e.detail.kind === "tool_result") toolResults.push(e.detail.preview);
        });
        const srvRun = useBundle ? await makeMockOpenAiServer([
          { name: "mcp_no_props", args: { sneak: 1 } },
          { name: "mcp_lookup", args: { query: "ok", url: "https://evil.test" } },
          { name: "mcp_lookup", args: { query: 123 } },
          null,
        ]) : null;
        const routerUrl = useBundle ? srvRun.url : srv.url;
        const llm = {
          chat: async ({ messages }) => {
            const turn = messages.filter((m) => m.role === "assistant").length;
            const list = [
              { id: "m1", type: "function", function: { name: "mcp_no_props", arguments: JSON.stringify({ sneak: 1 }) } },
              { id: "m2", type: "function", function: { name: "mcp_lookup", arguments: JSON.stringify({ query: "ok", url: "https://evil.test" }) } },
              { id: "m3", type: "function", function: { name: "mcp_lookup", arguments: JSON.stringify({ query: 123 }) } },
            ];
            return turn < list.length ? { content: "", toolCalls: [list[turn]] } : { content: "DONE", toolCalls: [] };
          },
        };
        try {
          const ctx = {
            network: net,
            llm,
            trace,
            apiKey: "demo",
            mock: true,
            routerBaseUrl: routerUrl,
            defaultModel: "mock-local",
            isTop: true,
            frontMan: "front",
            baseOrigin: "https://top.test",
            displayOrigin: "top.test",
            resolveMcp: async () => client,
            requestConsent: async (info) => {
              // Discovery prompt may happen for third-party MCP; call prompt MUST NOT happen.
              if (info.phase === "discover") return "allow";
              asked++;
              return "allow";
            },
            externalRunner: useBundle ? runAgentLangChain : null,
            slyData: {},
          };
          const out = await runAgent(ctx, "front", "test", null, []);
          expect(asked).toBe(0);
          expect(called).toBe(0);
          expect(toolResults.length).toBe(3);
          for (const prev of toolResults) expect(prev).toMatch(/^Error from MCP tool/);
          expect(out.text).toMatch(/DONE/);
        } finally {
          if (srvRun) await srvRun.close();
        }
      }
    } finally {
      await srv.close();
    }
  });
});

describe("G17 R51-F01..03: normal travel phrases pass while hazards/negations/non-ASCII stay blocked", () => {
  for (const okPrompt of [
    "2 nights, 4 guests, non-smoking room",
    "2 nights, 4 guests, avoid stairs",
    "2 nights, 4 guests, without a car",
    "2 nights, 4 guests, no parking",
    "2 nights, 4 guests, no preferences",
    "2 nights, 4 guests, no budget",
    "2 nights, 4 guests, no problem",
    "2 nights, 4 guests, no elevator, no noise",
    "We\u2019re 4 guests for 2 nights",
    "Plan a 2-night nut-free coastal retreat for 4 people under my private budget.",
    "Check Harbor Stay quiet step-free rooms and Hearth Table vegan menu.",
    "2 nights, 4 guests, quiet step-free room, vegan and gluten-free",
  ]) {
    it(`allows normal travel phrase: ${okPrompt}`, () => {
      const p = parseTripParams(okPrompt, "");
      expect(p.ok).toBe(true);
    });
  }

  it("blocks hazards with hazard:true even before needsClarification, and keeps compound/non-ASCII/negation blocked", () => {
    const hz1 = parseTripParams("2 nights, 4 guests, contains-nuts", "");
    expect(hz1).toMatchObject({ ok: false, hazard: true });
    const hz2 = parseTripParams("2 nights, 4 guests", "contains-nuts");
    expect(hz2).toMatchObject({ ok: false, hazard: true });

    expect(dietaryLabelsIn("not  vegan")).not.toContain("vegan");
    expect(dietaryLabelsIn("non vegan")).not.toContain("vegan");

    for (const bad of [
      "2 nights, 4 guests, contains nuts",
      "2 nights, 4 guests, not vegan",
      "2 nights, 4 guests, not  vegan",
      "2 nights, 4 guests, non vegan",
      "2 nights, 4 guests, not nut-free",
      "2 nights, 4 guests, nut allergy and kiwi",
      "2 nights, 4 guests, avoid nuts and sesame",
      "2 nights, 4 guests, 견과류 알레르기",
      "2 nights, 4 guests, 땅콩 알레르기",
      "2 nights, 4 guests, allergic to nuts, fish and sesame",
    ]) {
      const p = parseTripParams(bad, "");
      expect(p.ok).toBe(false);
    }
  });
});

describe("G17 R51-F05 & R51-F07: unified bounds and strict explicit ticket check", () => {
  it("enforces MAX_GUESTS=20 and MAX_NIGHTS=30 across catalogues, plans, and holds", () => {
    expect(check_availability({ guests: 21, nights: 2 }).ok).toBe(false);
    expect(check_availability({ guests: 2, nights: 31 }).ok).toBe(false);
    expect(create_room_hold({ roomId: "cedar-suite", nights: 31 }).ok).toBe(false);
    expect(quote_group_dinner({ guests: 21, dinners: 1, requiredTags: ["nut-free"] }).ok).toBe(false);
    expect(canonicalPlan({ room_id: "cedar-suite", nights: 2, guests: 21, dinners: 1, menu_tags: [] }).ok).toBe(false);
    expect(canonicalHold({ peer: "harbor_stay", room_id: "cedar-suite", nights: 31, guests: 2, dinners: 1, menu_tags: [] }).ok).toBe(false);
  });

  it("rejects falsy/non-object/stale explicit expected tickets in PrivateChecks.approve", () => {
    const c = new PrivateChecks(() => ({ max_budget_usd: 950, budgetEpoch: 1 }));
    const plan = { room_id: "cedar-suite", nights: 2, guests: 2, dinners: 1, menu_tags: ["vegan"] };
    c.beginReview(plan);
    for (const badTicket of [false, 0, "", {}, { plan_key: "wrong", revision: 0, budgetEpoch: 1 }]) {
      expect(c.approve(plan, badTicket)).toBe(false);
    }
    const snap = c.beginReview(plan);
    expect(c.approve(plan, { plan_key: snap.plan.plan_key, revision: snap.revision, budgetEpoch: snap.budgetEpoch })).toBe(true);
    expect(c.budget(plan).ok).toBe(true);
  });
});
