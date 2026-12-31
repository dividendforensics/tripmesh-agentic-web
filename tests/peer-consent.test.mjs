import { describe,it,expect,vi } from 'vitest';
import { AgenticWebRuntime, resolvePeerReference } from '../runtime/agentic-runtime.js';
const manifest=(hocon)=>({networks:[{name:'sample',front_man:'front',hocon}],llm_router:{},peer_policy:{}});
const graph={metadata:{description:'fixture'},tools:[{name:'front'}]};
const mockFetch=(hocon)=>vi.fn(async u=>new Response(JSON.stringify(String(u).endsWith('agent-manifest.json')?manifest(hocon):graph),{status:200}));
describe('explicit peer-origin consent boundary',()=>{
 it('declines an unapproved second origin with no request to it',async()=>{
   const fetchImpl=mockFetch('https://cdn.example/network.json');
   const requestConsent=vi.fn(async d=>d.origin==='https://peer.example'?'approve-once':'decline');
   const runtime=new AgenticWebRuntime({fetchImpl,requestConsent});
   const out=await runtime.inspectPeer('https://peer.example/sample');
   expect(out.ok).toBe(false);
   expect(requestConsent.mock.calls.map(([d])=>d.origin)).toEqual(['https://peer.example','https://cdn.example']);
   expect(fetchImpl.mock.calls.map(([u])=>u)).toEqual(['https://peer.example/agent-manifest.json']);
 });
 it('permits an explicitly approved separate host and never sends credentials or follows redirects',async()=>{
   const fetchImpl=mockFetch('https://cdn.example/network.json');
   const requestConsent=vi.fn(async()=> 'approve-once');
   const runtime=new AgenticWebRuntime({fetchImpl,requestConsent});
   expect((await runtime.inspectPeer('https://peer.example/sample')).ok).toBe(true);
   expect(requestConsent.mock.calls.map(([d])=>d.origin)).toEqual(['https://peer.example','https://cdn.example']);
   for(const [,opts] of fetchImpl.mock.calls){expect(opts.credentials).toBe('omit');expect(opts.redirect).toBe('error')}
 });
 it('does not require an extra approval for same-origin network definition',async()=>{
   const fetchImpl=mockFetch('./network.json');const requestConsent=vi.fn(async()=> 'approve-once');const r=new AgenticWebRuntime({fetchImpl,requestConsent});
   expect((await r.inspectPeer('https://peer.example/sample')).ok).toBe(true);
   expect(requestConsent).toHaveBeenCalledTimes(1); expect(fetchImpl).toHaveBeenCalledTimes(2);
 });
 it('does not interpret absent or unrecognized consent as approval',async()=>{
   for(const decision of [undefined,null,'unexpected']){
     const fetchImpl=vi.fn();const runtime=new AgenticWebRuntime({fetchImpl,requestConsent:async()=>decision});
     expect((await runtime.inspectPeer('https://peer.example/sample')).ok).toBe(false);expect(fetchImpl).not.toHaveBeenCalled();
   }
   const fetchImpl=vi.fn();const runtime=new AgenticWebRuntime({fetchImpl});
   expect((await runtime.inspectPeer('https://peer.example/sample')).ok).toBe(false);expect(fetchImpl).not.toHaveBeenCalled();
 });
 it('denies writes by default if no confirmation handler is installed',async()=>{
   const handler=vi.fn(()=>({ok:true}));const runtime=new AgenticWebRuntime({fetchImpl:vi.fn()});
   expect((await runtime.executeLocalAction({name:'save',effect:'write',purpose:'fixture'},handler,{})).cancelled).toBe(true);
   expect(handler).not.toHaveBeenCalled();
 });
 it('rejects invalid URL schemes and credentials before contact',()=>{
   for(const url of ['ftp://peer.example/sample','http://peer.example/sample','https://u:p@peer.example/sample','https://peer.example/sample?secret=x'])expect(()=>resolvePeerReference(url)).toThrow();
   expect(resolvePeerReference('http://127.0.0.1:8000/sample').networkName).toBe('sample');
 });
 it('refuses invalid network URLs without trying a second request', async()=>{
   for(const url of ['ftp://example.org/network.json','https://x:y@cdn.example/network.json','http://cdn.example/network.json']){
     const fetchImpl=mockFetch(url);const r=new AgenticWebRuntime({fetchImpl,requestConsent:async()=> 'approve-once'});
     expect((await r.inspectPeer('https://peer.example/sample')).ok).toBe(false);expect(fetchImpl).toHaveBeenCalledTimes(1);
   }
 });
});
