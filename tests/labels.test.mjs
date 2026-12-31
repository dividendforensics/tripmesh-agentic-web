import {it,expect} from 'vitest';
import {parseTripParams} from '../runtime/trip-params.js';
import {filter_allergen_safe,quote_group_dinner,HEARTH_MENU} from '../peers/hearth-table/site-actions.js';
import {PrivateChecks} from '../private-checks.js';
function get(prompt,privateTags=""){
 const p=parseTripParams("4 guests, 2 nights, "+prompt,privateTags);
 if(!p.ok)return [];
 return filter_allergen_safe({requiredTags:p.dietaryTags}).safeDishes.map(x=>x.id);
}
for (const s of ['allergic to nuts, fish and sesame','no nuts or fish','avoid nuts and sesame','nut allergy and fish','contains nuts','not vegan','not  vegan','not nut-free','food allergy','unknown allergy','allergy to nuts','견과류 알레르기','알레르기 있음','vegetarian, no fish or sesame','gluten-free but allergic to egg','vegan and allergic to sesame','no nuts and shellfish','nut allergy, also avoid fish','peanut allergy','wheat allergy','nut-free / sesame','allergic to nuts and dairy and fish','allergic to nuts, dairy, fish','vegan; unknown dietary restriction'])
 it('hold: '+s,()=>{expect(get(s)).toEqual([]);expect(get(s,'vegan')).toEqual([])});
for(const [s,k] of [['vegan',2],['vegetarian',3],['nut-free',3],['nut allergy',3],['no nuts',3],['allergic to nuts',3],['no stairs',4],['quiet step-free room',4],['vegan and nut-free',2],['dairy-free',3]])
 it('positive: '+s,()=>expect(get(s)).toHaveLength(k));
for(const tag of ['sesame-free','unknown','fish allergy','contains-nuts','not vegan']){
 it('unsupported tag: '+tag,()=>{
 const requiredTags=['vegetarian',tag];
 const f=filter_allergen_safe({requiredTags});expect(f.safeDishes).toEqual([]);expect(f.ok).toBe(false);
 expect(quote_group_dinner({guests:2,dinners:1,requiredTags}).ok).toBe(false);
 const c=new PrivateChecks(()=>({dietary_allergies:requiredTags.join(',')}));
 expect(c.diet({dish_ids:HEARTH_MENU.map(x=>x.id)}).ok).toBe(false)
 });
}
it('guest limit matches declared tool schema',()=>expect(quote_group_dinner({guests:21,dinners:1,requiredTags:['nut-free']}).ok).toBe(false));
