import {it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {AgenticWebRuntime} from '../runtime/agentic-runtime.js';
import {registerActions} from '../peers/hearth-table/bridge/bridge-actions.js';
import {canonicalHold,PrivateChecks} from '../private-checks.js';

const actions = {};
registerActions({register: def=>{actions[def.name]=def}});
for (const name of ['filter_allergen_safe','quote_group_dinner']) {
  it(name+' declares a nonempty array of nonempty labels',()=>{
    const schema=actions[name].inputSchema.properties.requiredTags;
    expect(schema.minItems).toBe(1); expect(schema.items.minLength).toBe(1);
  });
  it.each([[],[''],['   '],['nut-free',' '],['\t'],['\u200b']].map(t=>({t})))(name+' rejects $t even without schema validation',({t})=>{
    const result=actions[name].execute({requiredTags:t,guests:4,dinners:1});
    expect(result).toMatchObject({ok:false,safeDishes:[]});
    expect(result.estimatedTotalUsd).toBeUndefined();expect(result.holdCode).toBeUndefined();
  });
}
const peer='https://sample.test/harbor_stay';
function setup(requestConsent, cdn=false) {
  const fetchImpl=vi.fn(async u=>new Response(JSON.stringify(String(u).endsWith('agent-manifest.json')
    ?{networks:['harbor_stay','hearth_table'].map(name=>({name,front_man:'front',hocon:(cdn?'https://cdn.test/':'./')+name+'.json'})),peer_policy:{},llm_router:{}}
    :{tools:[{name:'front'}],metadata:{description:'sample'}})));
  const runtime=new AgenticWebRuntime({fetchImpl,requestConsent,maxPeerCalls:15,maxSteps:20});
  return {runtime,fetchImpl};
}
it('keeps an exact read grant, revokes it and ignores legacy origin grants',async()=>{
  const consent=vi.fn(async()=> 'allow-origin');
  const {runtime:r,fetchImpl}=setup(consent);
  const visit=(url,fields,purpose='test')=>r.inspectPeer(url,{allowedSlyFields:fields,purpose,slyData:{a:'PRIVATE_SENTINEL'}});
  await visit(peer,['b','a']); await visit(peer,['a','b']); expect(consent).toHaveBeenCalledTimes(1);
  await visit(peer,['a','b','c']); await visit('https://sample.test/hearth_table',['a','b']); await visit(peer,['a','b'],'changed');
  expect(consent).toHaveBeenCalledTimes(4);
  r.revokeReadGrants(); await visit(peer,['a','b']); expect(consent).toHaveBeenCalledTimes(5);
  expect(JSON.stringify(fetchImpl.mock.calls)).not.toContain('PRIVATE_SENTINEL');
  const fresh=new AgenticWebRuntime({fetchImpl:vi.fn(),allowedOrigins:['https://sample.test']});
  expect((await fresh.inspectPeer(peer)).declined).toBe(true);
});
it('does not reuse approval for the second origin across networks',async()=>{
  const consent=vi.fn(async()=> 'allow-origin'); const {runtime:r}=setup(consent,true);
  await r.inspectPeer(peer); await r.inspectPeer(peer); await r.inspectPeer('https://sample.test/hearth_table');
  expect(consent).toHaveBeenCalledTimes(4);
});
it('revocation beats an approval still on screen',async()=>{
  let resolve; const {runtime:r,fetchImpl}=setup(()=>new Promise(done=>{resolve=done}));
  const result=r.inspectPeer(peer); r.revokeReadGrants(); resolve('allow-origin');
  expect((await result).ok).toBe(false); expect(fetchImpl).not.toHaveBeenCalled();
});
it('checks write confirmation as a literal boolean',async()=>{
  const r=new AgenticWebRuntime({requestWriteConfirmation:async()=> 'decline'});const fn=vi.fn();
  expect((await r.executeLocalAction({name:'test',effect:'write'},fn,{})).cancelled).toBe(true);expect(fn).not.toHaveBeenCalled();
});
it('does not identify the private reason for refusing the same order',()=>{
  const why=new Set(),diet=new Set();
  for(const label of ['vegan','nut-free','contains-nuts','contains-canary','unknown']){
    const vault={dietary_allergies:label};
    const r=canonicalHold({peer:'hearth_table',room_id:'cedar-suite',nights:2,guests:4,dinners:2,menu_tags:[]},vault);
    expect(r.ok).toBe(false);why.add(r.reason);
    if(label.startsWith('contains')||label==='unknown')diet.add(new PrivateChecks(()=>vault).diet({dish_ids:['kelp-mushroom-risotto']}).reason);
  }
  expect(why.size).toBe(1);expect(diet.size).toBe(1);
});
it('keeps the guided walkthrough model-free and the private writer out of the tool list',()=>{
  const file=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
  expect(file('app.js')).not.toMatch(/combinedUsd|withinPrivateBudget|\bdining\s*:|chat\/completions|api\.openai\.com/);
  expect(file('tripmesh_concierge.network.json')).not.toContain('website_update_private_vault');
});
