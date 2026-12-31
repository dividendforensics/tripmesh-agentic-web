import { expect, it } from "vitest";
import { Engine } from "../runtime/engine.js";
import { validateMcpArgs, dispatchToolCall, buildToolTable } from "../runtime/runner.js";
import { readFileSync } from "node:fs";

const schema = v => ({ type: "object", properties: { a: v }, additionalProperties: false });
const origin = "https://example.invalid";
const client = { url: origin + "/mcp" };
const trace = { note() {} };
for (const [label, field] of [
  ["type list", {type:["integer","number"]}], ["constant", {type:"string", const:"a"}],
  ["pattern", {type:"string", pattern:"^a$"}], ["union", {anyOf:[{type:"number"}]}],
  ["unknown type", {type:"date"}], ["untyped", {}], ["empty items", {type:"array"}],
  ["extra properties", {type:"object",additionalProperties:true}], ["invalid range", {type:"integer",minimum:4,maximum:2}],
  ["nested union", {type:"array",items:{type:"string",oneOf:[{type:"string"}]}}],
  ["malformed required", {type:"object",required:["notDeclared"]}]
]) {
  it("skips the entire unsupported tool before consent or dispatch, including absent optional " + label, async () => {
    let calls=0, asks=0;
    const inputSchema=schema(field);
    const ctx={isTop:true,trace,baseOrigin:"https://local.invalid",mock:true,
      requestConsent:async()=>{asks++;return "allow";}};
    const entry={kind:"mcp",ref:client.url,mcpName:"check",requiresApproval:true,inputSchema,
      client:{...client, callTool:async()=>{calls++;}}};
    for(const args of [{a:"wrong"},{}]) {
      expect(String(await dispatchToolCall(ctx,entry,args,"p",[]))).toMatch(/^Error from MCP/);
    }
    expect([asks,calls]).toEqual([0,0]);
  });
}
it("allows typed fields, counts characters, and rejects extra nested values", () => {
  const text=schema({type:"string",minLength:1,maxLength:1});
  expect(validateMcpArgs("t",text,{a:"🌲"})).toBeNull();
  expect(validateMcpArgs("t",text,{a:"🌲🌲"})).toBeTruthy();
  expect(validateMcpArgs("t",schema({type:"object"}),{a:{unknown:3}})).toBeTruthy();
  expect(validateMcpArgs("t",schema({type:"array",items:{type:"integer"}}),{a:[1]})).toBeNull();
});
for (const answer of [undefined, "always", true, "unknown"]) {
  it("requires explicit per-call allowance for discovery and sending with answer " + answer, async () => {
    let calls = 0;
    const ctx = {isTop:true,trace,baseOrigin:"https://local.invalid",mock:true,
      network:{classifyTool:()=>({kind:"mcp"}),config:{tools:[]}},
      resolveMcp:async()=>{calls++;return {...client,listTools:async()=>[]};}};
    if(answer!==undefined)ctx.requestConsent=async()=>answer;
    await buildToolTable(ctx,{tools:[client.url]},[],"p");
    const entry={kind:"mcp",ref:client.url,mcpName:"check",requiresApproval:true,
      inputSchema:schema({type:"string"}),client:{...client,callTool:async()=>{calls++;}}};
    await dispatchToolCall(ctx,entry,{a:"local"},"p",[]);
    expect(calls).toBe(0);
  });
}
it("queues separate decisions even on one origin, ignoring stale consent", async () => {
  const engine=new Engine({originUrl:"https://local.invalid"});
  const seen=[];
  engine.consent.set(origin+"::network::call", "always");
  engine.onConsent=async i=>{seen.push(i.requestText);return seen.length===1?"allow":"always";};
  const request=requestText=>engine.requestConsent({kind:"network",peerOrigin:origin,requestText});
  expect(await Promise.all([request("hotel"),request("food")])).toEqual(["allow","decline"]);
  expect(seen).toEqual(["hotel","food"]);
  const ui=readFileSync(new URL("../runtime/ui.js",import.meta.url),"utf8");
  expect(ui).not.toContain('data-d="always"');
  expect(ui).toContain("Show full request");
});
