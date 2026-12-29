import {list_menu,filter_allergen_safe,quote_group_dinner} from '../site-actions.js';
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const tags={type:'array',items:{type:'string',maxLength:40},maxItems:12};
const share=(registry,name,description,inputSchema,execute)=>registry.register({name,description,inputSchema,effect:'read',availability:'bridge',callerOrigins:['*'],execute});
const mark=v=>({...v,demoOnly:true,source:'synthetic menu; labels not a real allergy-safety guarantee'});
export function registerActions(r){
share(r,'list_menu','Read synthetic menu and example dietary tags.',object(),()=>mark(list_menu()));
share(r,'filter_allergen_safe','Filter synthetic menu by exact requested tags; not a clinical safety guarantee.',object({requiredTags:tags},['requiredTags']),a=>mark(filter_allergen_safe(a)));
share(r,'quote_group_dinner','Estimate a sample group dinner; no actual reservation or charge.',object({guests:integer(1,20),dinners:integer(1,30),requiredTags:tags},['requiredTags']),a=>mark(quote_group_dinner(a)));
}
