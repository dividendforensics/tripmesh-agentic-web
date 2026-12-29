import {list_rooms,check_availability,create_room_hold} from '../site-actions.js';
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const tags={type:'array',items:{type:'string',maxLength:40},maxItems:12};
const share=(registry,name,description,inputSchema,execute)=>registry.register({name,description,inputSchema,effect:'read',availability:'bridge',callerOrigins:['*'],execute});
const mark=(v)=>({...v,demoOnly:true,source:'synthetic catalog; no live booking'});
export function registerActions(r){
share(r,'list_rooms','Read synthetic room catalog, never actual hotel availability.',object(),()=>mark(list_rooms()));
share(r,'check_availability','Compare sample room capacity and synthetic prices; no live availability.',object({guests:integer(1,20),nights:integer(1,30),requireStepFree:{type:'boolean'}}),a=>mark(check_availability(a)));
share(r,'create_room_hold','Calculate a simulated hold code only; does not create a reservation or charge.',object({roomId:{type:'string',maxLength:50},nights:integer(1,30)},['roomId']),a=>mark(create_room_hold(a)));
}
