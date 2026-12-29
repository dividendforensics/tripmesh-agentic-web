export const HARBOR_ROOMS = [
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
];

export function list_rooms() {
  return { ok: true, peer: "harbor_stay", rooms: HARBOR_ROOMS };
}

export function check_availability({ guests = 2, nights = 2, requireStepFree = false } = {}) {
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
