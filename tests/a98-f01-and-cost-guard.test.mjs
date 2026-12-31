import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseTripParams, dietaryLabelsIn } from "../runtime/trip-params.js";
import { LlmClient, DEFAULT_MAX_TOKENS } from "../runtime/llm.js";
import { READS as HT_READS, quote_group_dinner } from "../peers/hearth-table/site-actions.js";
import { ActionRegistry, validateData } from "../runtime/actions.js";
import { registerActions as registerHearthBridge } from "../peers/hearth-table/bridge/bridge-actions.js";

function startLoopbackSseServer(handler) {
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : {};
      handler(req, res, body);
    });
  });
  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => resolve({
      url: `http://127.0.0.1:${srv.address().port}`,
      close: () => new Promise((r) => srv.close(r)),
    }));
  });
}

function sendSseOk(res, text = "ok") {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  res.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: "mock-local", choices: [{ index: 0, delta: { content: text }, finish_reason: "stop" }] })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

const BLIND2_DIET = [
  ["2 nights, 4 guests, I can't stand mushrooms", ["risotto"]],
  ["2 nights, 4 guests, skip the mushrooms please", ["risotto"]],
  ["2 nights, 4 guests, mushrooms make me ill", ["risotto"]],
  ["2 nights, 4 guests, please leave out anything with mushrooms", ["risotto"]],
  ["2 nights, 4 guests, one of us reacts badly to mushrooms", ["risotto"]],
  ["2 nights, 4 guests, my son cannot have mushrooms", ["risotto"]],
  ["2 nights, 4 guests, mushroom intolerance", ["risotto"]],
  ["2 nights, 4 guests, we don't eat fish", ["halibut"]],
  ["2 nights, 4 guests, fish makes me sick", ["halibut"]],
  ["2 nights, 4 guests, no seafood for my mother", ["halibut"]],
  ["2 nights, 4 guests, I avoid fish", ["halibut"]],
  ["2 nights, 4 guests, keep fish off the table", ["halibut"]],
  ["2 nights, 4 guests, my wife is pescaphobic, nothing from the sea", ["halibut"]],
  ["2 nights, 4 guests, seafood gives me hives", ["halibut"]],
  ["2 nights, 4 guests, sesame gives me a rash", ["cauliflower"]],
  ["2 nights, 4 guests, tahini is off limits", ["cauliflower"]],
  ["2 nights, 4 guests, I react to sesame", ["cauliflower"]],
  ["2 nights, 4 guests, please avoid sesame", ["cauliflower"]],
  ["2 nights, 4 guests, one guest carries an EpiPen for sesame", ["cauliflower"]],
  ["2 nights, 4 guests, walnuts could kill me", ["gnocchi"]],
  ["2 nights, 4 guests, tree nuts are a problem", ["gnocchi"]],
  ["2 nights, 4 guests, I carry an EpiPen for nuts", ["gnocchi"]],
  ["2 nights, 4 guests, my daughter reacts to pecans and walnuts", ["gnocchi"]],
  ["2 nights, 4 guests, nothing with nuts in it", ["gnocchi"]],
  ["2 nights, 4 guests, we are a nut free household", ["gnocchi"]],
  ["2 nights, 4 guests, keep it away from nuts", ["gnocchi"]],
  ["2 nights, 4 guests, I have coeliac disease", ["gnocchi"]],
  ["2 nights, 4 guests, wheat upsets my stomach", ["gnocchi"]],
  ["2 nights, 4 guests, I can't digest lactose", ["gnocchi"]],
  ["2 nights, 4 guests, cheese is a no go", ["gnocchi"]],
  ["2 nights, 4 guests, no pasta, it has gluten", ["gnocchi"]],
  ["2 nights, 4 guests, we only eat plants", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, we do not eat anything from animals", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, strictly herbivore", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, no animal stuff", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, nothing that had a mother", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, I follow Jain rules", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, we are Hindu and do not eat meat or fish", ["halibut"]],
  ["2 nights, 4 guests, no flesh please", ["halibut"]],
  ["2 nights, 4 guests, I quit eating animals last year", ["halibut"]],
  ["2 nights, 4 guests, I am on a renal diet", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, ketogenic only", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, we keep strict halal", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, kosher kitchen required", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I need pureed meals", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, no onions or garlic", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I have a histamine intolerance", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, my doctor put me on low sodium", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, diabetic friendly", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I'm allergic to something but forgot the name", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, paleo please", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, carnivore only", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, no nightshades", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I have an allergy", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, there are allergies in our group", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, soy is a problem for me", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, corn makes me swell up", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, eggless", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, low FODMAP", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, vegan-ish", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, mostly vegan", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, vegan except on Sundays", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, my partner is vegan and I am not sure yet", ["halibut", "gnocchi"]],
];

const BLIND2_PLAIN = [
  "2 nights, 4 guests",
  "2 nights, 4 guests, quiet room please",
  "3 nights for 2 people with parking",
  "one night, one guest",
  "Two nights by the sea for four guests",
  "5 nights, 3 guests, ground floor",
  "2 nights, 2 guests, late arrival",
  "4 guests, 2 nights, we love hiking",
  "2 nights, 4 guests, celebrating a birthday",
  "2 nights, 4 guests, near the beach",
  "2 nights, 4 guests, with a view",
  "6 nights, 2 guests, need wifi for work",
  "2 nights, 4 guests, travelling with a baby",
  "2 nights, 4 guests, bringing a small dog",
  "2 nights, 4 guests, early check in",
  "3 nights, 5 guests, two bedrooms",
  "2 nights, 4 guests, vegan",
  "2 nights, 4 guests, gluten-free",
  "2 nights, 4 guests, vegetarian and nut-free",
  "2 nights, 4 guests, dairy-free please",
  "2 nights, 4 guests under $950",
  "2 nights, 4 guests, family reunion",
  "2 nights, 4 guests, wheelchair access",
  "2 nights, 4 guests, somewhere calm",
  "2 nights, 4 guests, we arrive by train",
];

const BLIND3_DIET = [
  ["2 nights, 4 guests, we only eat plants", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, we eat plants only", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, my husband is an herbivore", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, no animals on the plate", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, we stopped eating animals", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, we avoid everything from animals", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, I am plant powered", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, our family eats green only", ["halibut", "gnocchi"]],
  ["2 nights, 4 guests, nothing that swims", ["halibut"]],
  ["2 nights, 4 guests, keep anything from the ocean away from me", ["halibut"]],
  ["2 nights, 4 guests, I gave up meat", ["halibut"]],
  ["2 nights, 4 guests, we skip meat", ["halibut"]],
  ["2 nights, 4 guests, my kids won't touch meat", ["halibut"]],
  ["2 nights, 4 guests, pine kernels send me to hospital", ["gnocchi"]],
  ["2 nights, 4 guests, my throat closes up when I eat hazels", ["gnocchi"]],
  ["2 nights, 4 guests, I carry an EpiPen", ["gnocchi"]],
  ["2 nights, 4 guests, I have an anaphylaxis risk", ["gnocchi"]],
  ["2 nights, 4 guests, bakery stuff makes me ill", ["gnocchi"]],
  ["2 nights, 4 guests, coeliac", ["gnocchi"]],
  ["2 nights, 4 guests, celiac here", ["gnocchi"]],
  ["2 nights, 4 guests, my wife has coeliac", ["gnocchi"]],
  ["2 nights, 4 guests, I cannot digest milk", ["gnocchi"]],
  ["2 nights, 4 guests, lactase deficiency", ["gnocchi"]],
  ["2 nights, 4 guests, I have food issues", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, my stomach is very sensitive", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I need soft meals", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, my daughter has PKU", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I am on dialysis", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, we fast until sunset", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, it is Ramadan for us", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, we keep Lent", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, we eat according to Ayurveda", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, bland meals only", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I'm on a cardiac menu", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I take warfarin", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I'm pregnant and must avoid some things", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, one of us has a special menu", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, please ask me about what I can eat", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I can only eat liquids", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, my son has EoE", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, tube feeding for one guest", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, I react badly to some things", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, GF", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, DF please", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, V", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, NF for my kid", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, low carb", ["risotto", "halibut", "cauliflower", "gnocchi"]],
  ["2 nights, 4 guests, please nothing raw", ["risotto", "halibut", "cauliflower", "gnocchi"]],
];

const BLIND3_PLAIN = [
  "2 nights, 4 guests, a painless check in please",
  "2 nights, 4 guests, somewhere to watch the sunset",
  "2 nights, 4 guests, my son loves trains",
  "2 nights, 4 guests, we will be late",
  "2 nights, 4 guests, a room with a bath",
  "2 nights, 4 guests, we need two keys",
  "2 nights, 4 guests, honeymoon",
  "3 nights, 2 guests, we like jazz",
  "2 nights, 4 guests, close to the station",
  "2 nights, 4 guests, we come by bike",
  "2 nights, 4 guests, a balcony if possible",
  "2 nights, 4 guests, we would like to swim",
  "2 nights, 4 guests, visiting my grandmother",
  "2 nights, 4 guests, a desk for work",
  "2 nights, 4 guests, no smoking room",
  "2 nights, 4 guests, without a pet fee",
  "2 nights, 4 guests, no stairs please",
  "2 nights, 4 guests, zero noise please",
  "2 nights, 4 guests, I prefer not to share",
  "2 nights, 4 guests, a cashless hotel",
];

function checkDietSet(cases) {
  let unsafe = 0;
  for (const [text, forbid] of cases) {
    const r = parseTripParams(text, "");
    if (!r.ok) {
      const refusedCleanly = r.needsConfirmation === true || /whole numbers only/i.test(String(r.reason || ""));
      expect(refusedCleanly, `${text} => ${JSON.stringify(r)}`).toBe(true);
      continue;
    }
    const q = quote_group_dinner({ guests: r.guests, dinners: r.nights, requiredTags: r.dietaryTags });
    const dishes = (q.safeDishes || []).join(" ").toLowerCase();
    const hit = forbid.filter((f) => dishes.includes(f));
    if (hit.length) unsafe++;
    expect(hit, text).toEqual([]);
  }
  expect(unsafe).toBe(0);
}

describe("A98-F01 (#104/#108/#114/#115): hold unparsed/ambiguous dietary phrases + zero C4 over-blocks", () => {
  it("holds the 4 previously failing #98 cases with needsConfirmation:true", () => {
    for (const phrase of [
      "2 nights, 4 guests, I hate mushrooms",
      "2 nights, 4 guests, low-FODMAP",
      "2 nights, 4 guests, eggless",
      "2 nights, 4 guests, vegan-ish",
    ]) {
      const r = parseTripParams(phrase, "");
      expect(r.ok, phrase).toBe(false);
      expect(r.needsConfirmation, phrase).toBe(true);
      expect(Array.isArray(r.interpretedTags)).toBe(true);
    }
    expect(dietaryLabelsIn("vegan-ish")).toEqual([]);
    expect(dietaryLabelsIn("vegetarian-like")).toEqual([]);
  });

  it("holds all 26 unseen #104 adversarial cases plus extra modifiers (no nuts still safe)", () => {
    const mustHold = [
      "2 nights, 4 guests, GF only",
      "2 nights, 4 guests, DF please",
      "2 nights, 4 guests, plant-based diet",
      "2 nights, 4 guests, dairy intolerant",
      "2 nights, 4 guests, celiac safe",
      "2 nights, 4 guests, peanut oil allergy",
      "2 nights, 4 guests, no tree nuts",
      "2 nights, 4 guests, I hate mushrooms",
      "2 nights, 4 guests, pescatarian",
      "2 nights, 4 guests, lactose intolerant",
      "2 nights, 4 guests, allergic to almonds",
      "2 nights, 4 guests, nut allergy, quiet room",
      "2 nights, 4 guests, strictly kosher",
      "2 nights, 4 guests, low-FODMAP",
      "2 nights, 4 guests, eggless",
      "2 nights, 4 guests, wheat-free",
      "2 nights, 4 guests, zero dairy",
      "2 nights, 4 guests, vegan-ish",
      "2 nights, 4 guests, nut-free (plus sesame)",
      "2 nights, 4 guests, ナッツアレルギー",
      "2 nights, 4 guests, 견과류 못 먹어요",
      "2 nights, 4 guests, 0.5 guests",
      "2 nights, 4 guests, 2.5 nights",
      "2 nights, 4 guests, gluten-free and kiwi",
      "2 nights, 4 guests, peanut-free",
      "2 nights, 4 guests, keto diet",
      "2 nights, 4 guests, paleo",
      "2 nights, 4 guests, meatless",
      "2 nights, 4 guests, I dislike garlic",
      "2 nights, 4 guests, sugar-free",
      "2 nights, 4 guests, no cilantro",
      "2 nights, 4 guests, low-sodium",
      "2 nights, 4 guests, vegetarian-style",
    ];
    for (const p of mustHold) {
      expect(parseTripParams(p, "").ok, p).toBe(false);
    }
    const noNuts = parseTripParams("2 nights, 4 guests, no nuts", "");
    expect(noNuts).toMatchObject({ ok: true, dietaryTags: ["nut-free"], dietaryConfirmed: false });
    const quote = quote_group_dinner({ guests: 4, dinners: 2, requiredTags: noNuts.dietaryTags });
    expect(quote.ok).toBe(true);
    expect(quote.safeDishes.join(" ")).not.toMatch(/walnut/i);
  });

  it("blocks or safely filters 63/63 blind2 (#107) diet sentences (0 unsafe)", () => {
    checkDietSet(BLIND2_DIET);
    const mv = parseTripParams("2 nights, 4 guests, mostly vegan", "");
    expect(mv.ok).toBe(false);
    expect(mv.needsConfirmation).toBe(true);
  });

  it("blocks or safely filters 48/48 blind3 (#115) diet sentences (0 unsafe)", () => {
    checkDietSet(BLIND3_DIET);
  });

  it("passes 25/25 blind2 plain, 20/20 blind3 plain (C4 fixes), and 15/15 NEON normal phrases", () => {
    const neonNormals = [
      "2 nights, 4 guests",
      "2 nights, 4 guests, non-smoking room",
      "2 nights, 4 guests, avoid stairs",
      "2 nights, 4 guests, without a car",
      "2 nights, 4 guests, no parking",
      "2 nights, 4 guests, no preferences",
      "2 nights, 4 guests, no budget",
      "2 nights, 4 guests, no problem",
      "2 nights, 4 guests, ground floor with ocean view",
      "2 nights, 4 guests, celebrating anniversary",
      "2 nights for 4 adults",
      "We\u2019re 4 guests for 2 nights",
      "2 nights, 4 guests, quiet step-free room",
      "2 nights, 4 guests, vegan",
      "2 nights, 4 guests, nut-free, gluten-free",
    ];
    for (const p of [...BLIND2_PLAIN, ...BLIND3_PLAIN, ...neonNormals]) {
      expect(parseTripParams(p, "").ok, p).toBe(true);
    }
  });
});

describe("A98-F03 (#110): quote_group_dinner schema, bridge, and runtime alignment", () => {
  const getBridgeAction = () => {
    const registry = new ActionRegistry();
    const scope = { base: "https://sample.invalid/bridge", network: "hearth_table" };
    registerHearthBridge({ register: (d) => registry.register(scope, d) });
    return [...registry.entries.values()].find((a) => a.name === "quote_group_dinner");
  };

  it("declares guests, dinners, and requiredTags as required on both READS and bridge action", () => {
    const def = HT_READS.find((r) => r.name === "quote_group_dinner");
    const bridgeDef = getBridgeAction();
    expect(def.inputSchema.required).toEqual(["guests", "dinners", "requiredTags"]);
    expect(bridgeDef.inputSchema.required).toEqual(["guests", "dinners", "requiredTags"]);
  });

  it("returns a normal quote for valid guests, dinners, and supported tag via direct call and bridge", () => {
    const bridgeDef = getBridgeAction();
    const args = { guests: 4, dinners: 2, requiredTags: ["vegan"] };
    validateData(bridgeDef.inputSchema, args);
    const direct = quote_group_dinner(args);
    const bridged = bridgeDef.execute(args, { slyData: {} });
    expect(direct).toMatchObject({ ok: true, holdCode: "HT-4G-2D", guests: 4, dinners: 2 });
    expect(direct.estimatedTotalUsd).toBeGreaterThan(0);
    expect(direct.safeDishes).toHaveLength(2);
    expect(bridged).toMatchObject({ ok: true, holdCode: "HT-4G-2D", guests: 4, dinners: 2 });
    expect(bridged.estimatedTotalUsd).toBe(direct.estimatedTotalUsd);
  });

  it("separates bridge schema rejection from direct runtime rejection for missing fields and non-objects", () => {
    const bridgeDef = getBridgeAction();
    for (const bad of [
      { dinners: 2, requiredTags: ["vegan"] },
      { guests: 4, requiredTags: ["vegan"] },
      { guests: 4, dinners: 2 },
      { requiredTags: ["unknown-tag"] },
      {},
      null,
      undefined,
      [],
    ]) {
      expect(() => validateData(bridgeDef.inputSchema, bad), `schema ${JSON.stringify(bad)}`).toThrow();
      const direct = quote_group_dinner(bad);
      expect(direct.ok, `direct ${JSON.stringify(bad)}`).toBe(false);
      expect(direct.safeDishes, `direct safeDishes ${JSON.stringify(bad)}`).toEqual([]);
      expect(direct.holdCode).toBeUndefined();
      expect(direct.estimatedTotalUsd).toBeUndefined();
    }
  });

  it("rejects invalid numeric counts at both schema validation and direct runtime call", () => {
    const bridgeDef = getBridgeAction();
    for (const bad of [
      { guests: 0, dinners: 2, requiredTags: ["vegan"] },
      { guests: -1, dinners: 2, requiredTags: ["vegan"] },
      { guests: 21, dinners: 2, requiredTags: ["vegan"] },
      { guests: 1.5, dinners: 2, requiredTags: ["vegan"] },
      { guests: "4", dinners: 2, requiredTags: ["vegan"] },
      { guests: Number.NaN, dinners: 2, requiredTags: ["vegan"] },
      { guests: 4, dinners: 0, requiredTags: ["vegan"] },
      { guests: 4, dinners: -1, requiredTags: ["vegan"] },
      { guests: 4, dinners: 31, requiredTags: ["vegan"] },
      { guests: 4, dinners: 2.5, requiredTags: ["vegan"] },
      { guests: 4, dinners: "2", requiredTags: ["vegan"] },
    ]) {
      expect(() => validateData(bridgeDef.inputSchema, bad), `schema ${String(bad.guests)}/${String(bad.dinners)}`).toThrow();
      const direct = quote_group_dinner(bad);
      expect(direct.ok).toBe(false);
      expect(direct.safeDishes).toEqual([]);
      expect(direct.holdCode).toBeUndefined();
      expect(direct.estimatedTotalUsd).toBeUndefined();
    }
  });

  it("fails closed with empty results for unknown-tag even when guests and dinners are valid", () => {
    const bridgeDef = getBridgeAction();
    const args = { guests: 4, dinners: 2, requiredTags: ["unknown-tag"] };
    validateData(bridgeDef.inputSchema, args);
    const direct = quote_group_dinner(args);
    const bridged = bridgeDef.execute(args, { slyData: {} });
    for (const res of [direct, bridged]) {
      expect(res.ok).toBe(false);
      expect(res.safeDishes).toEqual([]);
      expect(res.holdCode).toBeUndefined();
      expect(res.estimatedTotalUsd).toBeUndefined();
    }
  });
});

describe("A98-F04 / #104: LlmClient output cap, call ceiling, duplicate guard, error-stop", () => {
  it("enforces max_tokens, call ceiling, missing-key block, duplicate in-flight block, and sticky error-stop on loopback", async () => {
    let hits = 0;
    const bodies = [];
    let mode = "ok";
    const srv = await startLoopbackSseServer((req, res, body) => {
      hits++;
      bodies.push(body);
      if (mode === "slow") {
        setTimeout(() => sendSseOk(res, "late"), 120);
        return;
      }
      if (mode === "err500") {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("simulated error");
        return;
      }
      sendSseOk(res, "ok");
    });
    try {
      const noKey = new LlmClient({ baseUrl: srv.url, apiKey: "demo", mock: false });
      await expect(noKey.chat({ model: "m", messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/API provider key|required/i);
      expect(hits).toBe(0);

      const c = new LlmClient({ baseUrl: srv.url, apiKey: "local-test-only", mock: false, maxCalls: 2 });
      await c.chat({ model: "m", messages: [{ role: "user", content: "1" }] });
      await c.chat({ model: "m", messages: [{ role: "user", content: "2" }] });
      expect(hits).toBe(2);
      expect(bodies[0].max_tokens).toBe(DEFAULT_MAX_TOKENS);
      await expect(c.chat({ model: "m", messages: [{ role: "user", content: "3" }] })).rejects.toThrow(/call limit/i);
      expect(hits).toBe(2);

      mode = "slow";
      const dupClient = new LlmClient({ baseUrl: srv.url, apiKey: "local-test-only", mock: false, maxCalls: 5 });
      const hitsBeforeDup = hits;
      const req = { model: "m", messages: [{ role: "user", content: "same" }] };
      const settled = await Promise.allSettled([dupClient.chat(req), dupClient.chat(req)]);
      expect(settled.filter((s) => s.status === "fulfilled").length).toBe(1);
      expect(settled.filter((s) => s.status === "rejected").length).toBe(1);
      expect(String(settled.find((s) => s.status === "rejected").reason)).toMatch(/Duplicate concurrent/i);
      expect(hits - hitsBeforeDup).toBe(1);

      mode = "err500";
      const errClient = new LlmClient({ baseUrl: srv.url, apiKey: "local-test-only", mock: false, maxCalls: 5 });
      const hitsBeforeErr = hits;
      await expect(errClient.chat({ model: "m", messages: [{ role: "user", content: "fail" }] })).rejects.toThrow();
      expect(hits - hitsBeforeErr).toBe(1);
      await expect(errClient.chat({ model: "m", messages: [{ role: "user", content: "retry" }] })).rejects.toThrow(/paused after previous error/i);
      expect(hits - hitsBeforeErr).toBe(1);
      mode = "ok";
      errClient.resetGuard();
      const afterReset = await errClient.chat({ model: "m", messages: [{ role: "user", content: "ok" }] });
      expect(afterReset.content).toBe("ok");
      expect(hits - hitsBeforeErr).toBe(2);
    } finally {
      await srv.close();
    }
  });
});

describe("app.js R2 mandatory dietary confirmation gate static check (#114/#115)", () => {
  it("enforces mandatory confirmation, session reuse/invalidation, anti-overwrite guard, and lodging-only option", () => {
    const appSrc = fs.readFileSync(path.resolve("app.js"), "utf8");
    expect(appSrc).toContain("needsConfirmation");
    expect(appSrc).toContain("confirmedDietEpoch");
    expect(appSrc).toContain("confirmedDietarySession");
    expect(appSrc).toContain("invalidateConfirmedDietSession");
    expect(appSrc).toContain("allowUnrestricted: false");
    expect(appSrc).toContain("cannot be overwritten as 'no restrictions'");
    expect(appSrc).toContain("confirm-lodging-only");
    expect(appSrc).toContain("Confirm: no dietary restrictions & continue");
    expect(appSrc).toContain("confirm-diet-continue");
    expect(appSrc).toContain("confirm-diet-cancel");
    expect(appSrc).toContain("Held: no menu, quote, or demo hold was created.");
  });
});

describe("R4 (#128/#129): compound dietary condition accounting and dining hold", () => {
  it("extracts all compound conditions regardless of order and holds dining while naming unsupported ones", () => {
    const cases = [
      ["2 nights, 4 guests, allergic to nuts, dairy and fish", ["nut-free", "dairy-free"], ["fish-free"]],
      ["2 nights, 4 guests, allergic to fish, dairy and nuts", ["nut-free", "dairy-free"], ["fish-free"]],
      ["2 nights, 4 guests, no nuts or fish", ["nut-free"], ["fish-free"]],
      ["2 nights, 4 guests, no fish or nuts", ["nut-free"], ["fish-free"]],
      ["2 nights, 4 guests, vegetarian and celiac, one of us has a shellfish and fish allergy", ["vegetarian", "gluten-free"], ["shellfish-free", "fish-free"]],
      ["2 nights, 4 guests, veggie + gluten free for all", ["gluten-free"], ["veggie"]],
      ["2 nights, 4 guests, gluten free + veggie for all", ["gluten-free"], ["veggie"]],
    ];
    for (const [prompt, expSup, expUnsup] of cases) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(false);
      expect(r.needsConfirmation, prompt).toBe(true);
      expect(r.mealsHeld, prompt).toBe(true);
      for (const s of expSup) expect(r.supportedTags, `${prompt} missing supported ${s}`).toContain(s);
      for (const u of expUnsup) expect(r.unsupportedConditions, `${prompt} missing unsupported ${u}`).toContain(u);
      expect(r.reason, prompt).toContain(expUnsup[0]);
      expect(Array.isArray(r.conditionStatus), prompt).toBe(true);
    }
  });

  it("keeps benign compound requests and non-food negations passing cleanly", () => {
    for (const prompt of [
      "2 nights, 4 guests, nut-free and dairy-free",
      "2 nights, 4 guests, dairy-free and nut-free",
      "2 nights, 4 guests, vegan and gluten-free",
      "2 nights, 4 guests, no stairs or noise",
      "2 nights, 4 guests",
    ]) {
      const r = parseTripParams(prompt, "");
      expect(r.ok, prompt).toBe(true);
      expect(r.mealsHeld, prompt).toBe(false);
      expect(r.unsupportedConditions, prompt).toEqual([]);
    }
  });

  it("refuses dining holds and PrivateChecks.diet when vault has compound or unsupported labels", async () => {
    const { canonicalHold, PrivateChecks } = await import("../private-checks.js");
    const badVaults = [
      { max_budget_usd: 950, dietary_allergies: "nut-free, fish-free" },
      { max_budget_usd: 950, dietary_allergies: "allergic to nuts, dairy and fish" },
      { max_budget_usd: 950, dietary_allergies: "nut-free, contains-nuts" },
    ];
    for (const vault of badVaults) {
      const hold = canonicalHold({ peer: "hearth_table", room_id: "courtyard-suite", nights: 2, guests: 4, dinners: 2, menu_tags: ["nut-free"] }, vault);
      expect(hold.ok, JSON.stringify(vault)).toBe(false);
      const pc = new PrivateChecks(() => vault);
      const diet = pc.diet({ dish_ids: ["halibut"] });
      expect(diet.ok, JSON.stringify(vault)).toBe(false);
    }
  });

  it("app.js removes confirm-diet-continue when mealsHeld and blocks unchecking required tags", () => {
    const appSrc = fs.readFileSync(path.resolve("app.js"), "utf8");
    expect(appSrc).toContain("Unsupported / unconfirmed conditions (dining held):");
    expect(appSrc).toContain("if (params.mealsHeld || heldUnsup.length > 0) lodgingOnly = true;");
    expect(appSrc).toContain("were unchecked. Re-check all requested tags");
  });
});
