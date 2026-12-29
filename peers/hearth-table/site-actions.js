export const HEARTH_MENU = [
  {
    id: "kelp-mushroom-risotto",
    name: "Wild Mushroom & Kelp Risotto",
    priceUsd: 26,
    tags: ["vegan", "gluten-free", "nut-free", "dairy-free"]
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
    tags: ["vegan", "gluten-free", "nut-free", "dairy-free"]
  },
  {
    id: "walnut-pesto-gnocchi",
    name: "Coastal Herb Walnut Pesto Gnocchi",
    priceUsd: 28,
    tags: ["vegetarian", "contains-nuts"]
  }
];

export function list_menu() {
  return { ok: true, peer: "hearth_table", menu: HEARTH_MENU };
}

export function filter_allergen_safe({ requiredTags = ["nut-free"] } = {}) {
  const normalized = requiredTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const safeDishes = HEARTH_MENU.filter((dish) =>
    normalized.every((tag) => dish.tags.includes(tag))
  );
  return {
    ok: true,
    peer: "hearth_table",
    requiredTags: normalized,
    safeDishes
  };
}

export function quote_group_dinner({ guests = 4, dinners = 2, requiredTags = ["nut-free"] } = {}) {
  const { safeDishes } = filter_allergen_safe({ requiredTags });
  if (!safeDishes.length) return {ok:false, demoOnly:true, reason:"No sample dish matches every requested tag; no quote or hold was created.", safeDishes:[]};
  const pool = safeDishes;
  const avgPrice = Math.round(pool.reduce((sum, d) => sum + d.priceUsd, 0) / pool.length);
  const estimatedTotalUsd = avgPrice * guests * dinners;
  return {
    ok: true,
    demoOnly: true,
    holdCode: `HT-${guests}G-${dinners}D`,
    guests,
    dinners,
    avgPerPersonUsd: avgPrice,
    estimatedTotalUsd,
    safeDishes: pool.map((d) => d.name)
  };
}
