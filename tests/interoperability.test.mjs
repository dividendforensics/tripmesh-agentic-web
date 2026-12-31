import {describe,it,expect} from 'vitest';
import {ActionRegistry, validateData} from '../runtime/actions.js';
import {registerActions as root} from '../bridge/bridge-actions.js';
import {registerActions as harbor} from '../peers/harbor-stay/bridge/bridge-actions.js';
import {registerActions as hearth} from '../peers/hearth-table/bridge/bridge-actions.js';
import {getPublicDemoScope} from '../site-actions.js';
import {quote_group_dinner} from '../peers/hearth-table/site-actions.js';
import {create_room_hold} from '../peers/harbor-stay/site-actions.js';
function register(fn){const registry=new ActionRegistry();const scope={base:'https://sample.invalid/bridge',network:'sample'};fn({register:d=>registry.register(scope,d)});return [...registry.entries.values()]}
function run(actions,name,args){const a=actions.find(x=>x.name===name);if(!a)throw Error('not shared');validateData(a.inputSchema,args);return a.execute(args,{slyData:{}})}
describe('public bridge action registry (no browser handshake)',()=>{
 it('root has only public scope and not user state',()=>{const a=register(root);expect(a.map(x=>x.name)).toEqual(['get_public_demo_scope']);expect(a[0].slyData).toEqual({reads:[],writes:[]});expect(run(a,'get_public_demo_scope',{})).toEqual(getPublicDemoScope());expect(()=>run(a,'update_private_vault',{})).toThrow('not shared');expect(()=>run(a,'get_trip_state',{})).toThrow('not shared')});
 it('root rejects unexpected inputs',()=>{expect(()=>run(register(root),'get_public_demo_scope',{private_notes:'CANARY'})).toThrow()});
 it('harbor authentic sample prices and capacity',()=>{const a=register(harbor);const x=run(a,'check_availability',{guests:4,nights:2,requireStepFree:true});expect(x.matches.map(r=>[r.id,r.totalUsd])).toEqual([['cedar-suite',430]]);expect(x.demoOnly).toBe(true)});
 it('harbor rejects negative or excess count',()=>{const a=register(harbor);expect(()=>run(a,'check_availability',{guests:-1})).toThrow();expect(()=>run(a,'check_availability',{guests:21})).toThrow()});
 it('unknown room never substitutes',()=>{expect(create_room_hold({roomId:'unknown'}).ok).toBe(false);expect(run(register(harbor),'create_room_hold',{roomId:'unknown'}).ok).toBe(false)});
 it('hearth checks all labels in synthetic catalog',()=>{const x=run(register(hearth),'filter_allergen_safe',{requiredTags:['vegan','nut-free']});expect(x.demoOnly).toBe(true);expect(x.safeDishes.map(r=>r.id)).toEqual(['kelp-mushroom-risotto','charred-cauliflower-tahini'])});
 it('NO MATCH no quote nor hold',()=>{const x=quote_group_dinner({requiredTags:['unknown-tag']});expect(x.ok).toBe(false);expect(x.safeDishes).toEqual([]);expect(x.holdCode).toBeUndefined();expect(x.estimatedTotalUsd).toBeUndefined()});
 it('bridge rejects missing guests/dinners and fails closed on unknown-tag with valid counts',()=>{expect(()=>run(register(hearth),'quote_group_dinner',{requiredTags:['unknown-tag']})).toThrow(/guests|dinners/i);const x=run(register(hearth),'quote_group_dinner',{guests:4,dinners:2,requiredTags:['unknown-tag']});expect(x.ok).toBe(false);expect(x.safeDishes).toEqual([]);expect(x.holdCode).toBeUndefined();expect(x.estimatedTotalUsd).toBeUndefined()});
 it('hearth rejects raw fields and invalid counts',()=>{const a=register(hearth);expect(()=>run(a,'quote_group_dinner',{requiredTags:['vegan'],private_notes:'CANARY'})).toThrow();expect(()=>run(a,'quote_group_dinner',{requiredTags:['vegan'],dinners:-1})).toThrow()});
 it('all shared actions read-only, no sly data access',()=>{for(const fn of [root,harbor,hearth])for(const a of register(fn)){expect(a.effect).toBe('read');expect(a.availability).toBe('bridge');expect(a.slyData).toEqual({reads:[],writes:[]})}})
});
import {parseTripParams} from '../runtime/trip-params.js';
describe('local demo input privacy and bounds',()=>{
 it('combines vault labels with public prompt without dropping unknown',()=>{const x=parseTripParams('4 guests, 2 nights, vegan','nut-free, sesame-free');expect(x.dietaryTags).toEqual(['nut-free','sesame-free','vegan']);expect(quote_group_dinner({requiredTags:x.dietaryTags}).ok).toBe(false)});
 it('rejects invalid demo values before peer contact',()=>{for(const request of ['-1 guests','0 nights','999 guests','31 nights']) expect(parseTripParams(request).ok).toBe(false)});
 it('empty dietary input does not fabricate restrictions',()=>expect(parseTripParams('4 guests','').dietaryTags).toEqual([]));
});
