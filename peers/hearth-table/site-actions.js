// The one source for names, tags and prices. Frozen, so no caller can change a record.
const frozen = (list) => Object.freeze(list.map((r) => Object.freeze({ ...r, ...Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, Object.freeze(v)])) })));

export const CATALOG_VERSION = "1.3.0";
export const SAFE_DIETARY_TAGS = Object.freeze(["vegan", "vegetarian", "gluten-free", "nut-free", "dairy-free"]);
export const HAZARD_TAGS = Object.freeze(["contains-nuts"]);

export const HEARTH_MENU = frozen([
  {
    id: "kelp-mushroom-risotto",
    name: "Wild Mushroom & Kelp Risotto",
    priceUsd: 26,
    tags: ["vegan", "vegetarian", "gluten-free", "nut-free", "dairy-free"]
  },
  {
    id: "roasted-halibut-fennel",
    name: "Citrus-Roasted Halibut & Fennel",
    priceUsd: 34,
    tags: ["gluten-free", "nut-free", "dairy-free"]
  },
  {
    id: "charred-cauliflower-tahini",
    name: "Charred Cauliflower & Herb Bowl",
    priceUsd: 24,
    tags: ["vegan", "vegetarian", "gluten-free", "nut-free", "dairy-free"]
  },
  {
    id: "walnut-pesto-gnocchi",
    name: "Coastal Herb Walnut Pesto Gnocchi",
    priceUsd: 28,
    tags: ["vegetarian", "contains-nuts"]
  }
]);

export function validateDietaryTags(tags) {
  if (!Array.isArray(tags)) {
    return { ok: false, normalized: [], hazard: false, reason: "Dietary tags must be an array of labels." };
  }
  const normalized = [...new Set(tags.map((t) => String(t ?? "").trim().toLowerCase()).filter(Boolean))];
  if (tags.some(tag => typeof tag !== "string" || !tag.trim()) || tags.length !== normalized.length) {
    return { ok: false, normalized: [], hazard: false, reason: "Blank, invalid or duplicate dietary label." };
  }
  const hazards = normalized.filter((t) => t.startsWith("contains-") || HAZARD_TAGS.includes(t));
  if (hazards.length > 0) {
    return {
      ok: false,
      normalized,
      hazard: true,
      reason: `Hazard warning label (${hazards.join(", ")}) cannot be used as a safe-menu filter. Use positive safe tags such as nut-free.`
    };
  }
  if (normalized.some(t => !SAFE_DIETARY_TAGS.includes(t))) {
    return { ok: false, normalized, hazard: false, reason: "Unsupported sample menu label." };
  }
  return { ok: true, normalized, hazard: false };
}

export function list_menu() {
  return { ok: true, peer: "hearth_table", catalogVersion: CATALOG_VERSION, menu: HEARTH_MENU };
}

export function filter_allergen_safe(input) {
  if (input === null || typeof input !== "object" || !Array.isArray(input.requiredTags)) {
    return { ok: false, reason: "List the requested labels explicitly.", safeDishes: [] };
  }
  const { requiredTags } = input;
  const checked = validateDietaryTags(requiredTags);
  if (!checked.ok) {
    return {
      ok: false,
      peer: "hearth_table",
      requiredTags: checked.normalized,
      reason: checked.reason,
      safeDishes: []
    };
  }
  const safeDishes = HEARTH_MENU.filter((dish) =>
    checked.normalized.every((tag) => dish.tags.includes(tag))
  );
  return {
    ok: true,
    peer: "hearth_table",
    requiredTags: checked.normalized,
    safeDishes
  };
}

export function quote_group_dinner(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, demoOnly: true, reason: "Provide guests, dinners, and requiredTags explicitly.", safeDishes: [] };
  }
  const { guests, dinners, requiredTags } = input;
  if (!(Number.isSafeInteger(dinners) && dinners >= 1 && dinners <= 30 && Number.isSafeInteger(guests) && guests >= 1 && guests <= 20)) {
    return { ok: false, demoOnly: true, reason: "Use whole numbers for 1–20 guests and 1–30 dinners.", safeDishes: [] };
  }
  const filtered = filter_allergen_safe({ requiredTags });
  if (!filtered.ok) {
    return { ok: false, demoOnly: true, reason: filtered.reason, safeDishes: [] };
  }
  const { safeDishes } = filtered;
  if (!safeDishes.length) {
    return { ok: false, demoOnly: true, reason: "No sample dish matches every requested tag; no quote or hold was created.", safeDishes: [] };
  }
  const pool = safeDishes;
  const avgPrice = Math.round(pool.reduce((sum, d) => sum + d.priceUsd, 0) / pool.length);
  const estimatedTotalUsd = avgPrice * guests * dinners;
  return {
    ok: true,
    demoOnly: true,
    catalogVersion: CATALOG_VERSION,
    holdCode: `HT-${guests}G-${dinners}D`,
    guests,
    dinners,
    avgPerPersonUsd: avgPrice,
    estimatedTotalUsd,
    safeDishes: pool.map((d) => d.name)
  };
}

// The reads this page and its bridge share, defined once.
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const integer=(min,max)=>({type:'integer',minimum:min,maximum:max});
const tags={type:'array',minItems:1,items:{type:'string',minLength:1,maxLength:40},maxItems:12};
// Public filters require an explicit label. Unfiltered public reads use list_menu.
// The local board can still price a plan with an explicitly unrestricted diet.
const withLabels = fn => args => mark(Array.isArray(args?.requiredTags) && args.requiredTags.length
  ? fn(args)
  : {ok:false,reason:"Supply a nonempty list of labels.",safeDishes:[]});
const mark=v=>({...v,demoOnly:true,source:'synthetic menu; labels not a real allergy-safety guarantee'});
const read=(name,description,inputSchema,execute)=>({name,description,inputSchema,effect:'read',execute});
export const READS=[
read('list_menu','Read synthetic menu and example dietary tags.',object(),()=>mark(list_menu())),
read('filter_allergen_safe','Filter synthetic menu by exact requested tags; not a clinical safety guarantee.',object({requiredTags:tags},['requiredTags']),withLabels(filter_allergen_safe)),
read('quote_group_dinner','Estimate a sample group dinner; no actual reservation or charge.',object({guests:integer(1,20),dinners:integer(1,30),requiredTags:tags},['guests','dinners','requiredTags']),withLabels(quote_group_dinner)),
];

export function registerActions(actions){for(const def of READS)actions.register(def);}
