import { getPublicDemoScope } from '../site-actions.js';
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const tags={type:'array',items:{type:'string',maxLength:40},maxItems:12};
const share=(registry,name,description,inputSchema,execute)=>registry.register({name,description,inputSchema,effect:'read',availability:'bridge',callerOrigins:['*'],execute});
export function registerActions(r){share(r,'get_public_demo_scope','Read only the public synthetic demonstration scope. Never reads visitor state or private vault.',object(),()=>getPublicDemoScope());}
