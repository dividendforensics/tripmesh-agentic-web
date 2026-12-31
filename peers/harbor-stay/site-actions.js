// The one source for names, tags and prices. Frozen, so no caller can change a record.
const frozen = (list) => Object.freeze(list.map((r) => Object.freeze({ ...r, ...Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, Object.freeze(v)])) })));
export const HARBOR_ROOMS = frozen([
  {
    id: "cedar-suite",
    name: "Cedar Garden Suite",
    maxGuests: 4,
    nightlyUsd: 215,
    stepFree: true,
    quietWing: true,
    highlights: ["Ground floor", "Private cedar deck", "Tea bar & kitchenette", "Wheelchair-wide bath"]
  },
  {
    id: "lantern-loft",
    name: "Lantern Cove Loft",
    maxGuests: 4,
    nightlyUsd: 190,
    stepFree: false,
    quietWing: true,
    highlights: ["Harbor skylight", "2 queen beds", "Reading alcove", "Stair access (14 steps)"]
  },
  {
    id: "driftwood-studio",
    name: "Driftwood Twin Studio",
    maxGuests: 2,
    nightlyUsd: 145,
    stepFree: true,
    quietWing: false,
    highlights: ["Courtyard patio", "Fast fiber Wi-Fi", "Steps from bakery"]
  }
]);

export function list_rooms() {
  return { ok: true, peer: "harbor_stay", rooms: HARBOR_ROOMS };
}

export function check_availability({ guests = 2, nights = 2, requireStepFree = false } = {}) {
  if (!(Number.isInteger(nights) && nights > 0 && nights <= 30 && Number.isInteger(guests) && guests > 0 && guests <= 20)) return { ok: false, demoOnly: true, reason: "Use whole numbers for 1–20 guests and 1–30 nights.", matches: [] };
  const matches = HARBOR_ROOMS.filter(
    (room) => room.maxGuests >= guests && (!requireStepFree || room.stepFree)
  ).map((room) => ({
    ...room,
    nights,
    totalUsd: room.nightlyUsd * nights,
    available: true
  }));
  return {
    ok: true,
    peer: "harbor_stay",
    query: { guests, nights, requireStepFree },
    matches
  };
}

export function create_room_hold({ roomId = "cedar-suite", nights = 2 } = {}) {
  const room = HARBOR_ROOMS.find((r) => r.id === roomId);
  if (!(Number.isInteger(nights) && nights > 0 && nights <= 30)) return { ok: false, demoOnly: true, reason: "Nights must be a whole number from 1 to 30." };
  if (!room) return {ok:false,demoOnly:true,reason:"Unknown sample room; no simulated hold created."};
  return {
    ok: true,
    demoOnly: true,
    holdCode: `HS-${room.id.slice(0, 3).toUpperCase()}-${nights}N`,
    roomName: room.name,
    estimatedTotalUsd: room.nightlyUsd * nights,
    note: "Simulated demo hold only — no reservation or charge created."
  };
}

// The reads this page and its bridge share, defined once.
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const mark=(v)=>({...v,demoOnly:true,source:'synthetic catalog; no live booking'});
const read=(name,description,inputSchema,execute)=>({name,description,inputSchema,effect:'read',execute});
export const READS=[
read('list_rooms','Read synthetic room catalog, never actual hotel availability.',object(),()=>mark(list_rooms())),
read('check_availability','Compare sample room capacity and synthetic prices; no live availability.',object({guests:integer(1,20),nights:integer(1,30),requireStepFree:{type:'boolean'}}),a=>mark(check_availability(a))),
read('create_room_hold','Calculate a simulated hold code only; does not create a reservation or charge.',object({roomId:{type:'string',maxLength:50},nights:integer(1,30)},['roomId']),a=>mark(create_room_hold(a))),
];

export function registerActions(actions){for(const def of READS)actions.register(def);}
