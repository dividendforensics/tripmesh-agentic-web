// Parse only bounded demo arguments. Dietary labels are combined locally; unknown
// vault tags remain unknown and therefore cannot accidentally allow a meal.
// Hazard tags (e.g., "contains-nuts") are refused immediately rather than used as safe filters.
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ALIAS = {
  nut: 'nut-free',
  nuts: 'nut-free',
  peanuts: 'peanut-free',
  walnut: 'nut-free',
  walnuts: 'nut-free',
  gluten: 'gluten-free',
  dairy: 'dairy-free'
};
const SAFE_TAGS = ['nut-free', 'gluten-free', 'dairy-free', 'vegan', 'vegetarian'];
const SAFE_LESS_WORDS = new Set([
  'step-less', 'stepless', 'wireless', 'cordless', 'effortless', 'stressless', 'regardless',
  'unless', 'endless', 'timeless', 'seamless', 'spotless', 'noiseless', 'harmless',
  'careless', 'useless', 'priceless', 'countless', 'matchless', 'peerless', 'flawless',
  'limitless', 'restless', 'reckless', 'needless', 'helpless', 'hopeless', 'speechless',
  'breathless', 'sleepless', 'tireless', 'fearless', 'painless', 'stainless', 'homeless',
  'penniless', 'worthless', 'cashless', 'contactless', 'keyless', 'paperless', 'touchless',
  'windowless', 'driverless', 'petless', 'childless'
]);
const DISLIKE_OR_EXCLUSION_RE = /\b(?:hate[sd]?|hating|dislike[sd]?|disliking|loathe[sd]?|detest[sd]?|despise[sd]?|can'?t\s+stand|cannot\s+stand|do\s+not\s+like|don'?t\s+like|doesn'?t\s+like|minus|sans|free\s+of|without\s+any|zero\s+(?:dairy|gluten|nuts?|peanuts?|wheat|milk|eggs?|fish|seafood|meat|sugar|salt|sodium|oil|fat|carbs?|animal|allergens?))\b/;
const DIET_SYSTEM_RE = /\b(?:fodmap|keto\w*|paleo\w*|atkins|whole30|macrobiotic|carnivore|flexitarian|pollotarian|fruitarian|jain|sattvic|ibs|ibd|sibo|gerd|gout|renal|pku|histamine|oxalate|lectin|purine|casein|whey|fructose|sucrose|malabsorption|strictly|anti[- ]inflammatory|(?:low|high)[- ](?:carb|fat|sodium|salt|sugar|fodmap|histamine|gi|glycemic|cholesterol|calorie|protein|potassium|oxalate)|(?:sugar|salt|oil|fat|carb|alcohol|caffeine)[- ]?free)\b/;
const QUALIFIED_LABEL_RE = /\b(?:(?:vegans?|vegetarians?|(?:nut|gluten|dairy)[ -]free)[- ](?:ish|like|leaning|adjacent|style|friendly)|(?:mostly|partially|semi|almost|half|nearly|usually|sometimes|lightly|mainly)[- ]+(?:vegans?|vegetarians?|(?:nut|gluten|dairy)[ -]free))\b/;
const FOOD_IDIOM_RE = /\b(?:nothing|none|anything|[a-z]*phobi(?:c|a)|pureed?|pur[eé]ed?|blended|liquids?|soft\s+(?:food|foods|meals?|diet|textures?)|bland\s+(?:food|foods|meals?|diet)|special\s+menu|what\s+i\s+can\s+eat|plant\s+powered|eats?\s+green|plants?|herbivor\w*|omnivor\w*|animals?|flesh|meals?|dishes?|kitchen|hindu|buddhist|muslim|jewish|ayurved\w*|ramadan|lent|dialysis|warfarin|hospital|throat|hazels?|pine\s+kernels?|bakery|lactase|deficienc(?:y|ies)|eoe|tube\s+feeding|cardiac|doctor|physician|medical|stomach|gut|swell(?:ing)?|rash(?:es)?|epipen|upsets?|\bfast(?:ing)?\b)\b|\bonly\s+(?:eat|eating|have|having|consume|drink|plants?|vegetables?|veggies?|fruits?|meat|fish|soft|liquid|pureed?|raw|boiled|steamed)\b|\b(?:eat|eating)\s+only\b|\b(?:quit|quitting|stopped|stop|gave\s+up|give\s+up)\s+(?:eating|having|drinking|consuming|animals?|meat|fish|dairy|gluten|nuts?)\b|\bkeep\s+.*\s+away\s+from\s+me\b|\bnothing\s+raw\b|\braw\s+(?:food|foods|meals?|diet|fish|meat|milk|veg\w*)\b/;
const FOOD_INGREDIENTS_RE = /\b(?:mushrooms?|kelp|risotto|halibut|fennel|cauliflower|tahini|pesto|gnocchi|citrus|herbs?|garlic|onions?|chili|chilli|peppers?|spic(?:e|es|y)|sugar|salt|sodium|carbs?|oil|cheese|butter|cream|yogurt|yoghurt|bread|pasta|flour|rice|oats?|barley|rye|corn|beans?|legumes?|lentils?|chickpeas?|peas?|lupin|celery|cilantro|coriander|parsley|basil|honey|gelatin|pork|beef|chicken|poultry|duck|lamb|bacon|ham|turkey|sausage|crustaceans?|molluscs?|mollusks?|crab|lobster|oysters?|clams?|mussels?|scallops?|squid|octopus|salmon|tuna|cod|anchov(?:y|ies)|pecans?|pistachios?|macadamias?|chestnuts?|coconut|seeds?|sulfites?|sulphites?|msg|alcohol|wine|beer|caffeine|chocolate|cocoa|yeast|tomato(?:es)?|potato(?:es)?|eggplant|nightshades?|avocado|strawberr(?:y|ies)|kiwi|mango|banana)\b/;

// Words that follow "no"/"without" in trip requests and are not food.
const NOT_FOOD = new Set([
  'stairs', 'steps', 'smoking', 'pets', 'pet', 'fee', 'fees', 'deposit', 'budget', 'rush',
  'preference', 'preferences', 'more', 'problem', 'car', 'parking', 'view', 'dinner', 'dinners',
  'meals', 'elevator', 'balcony', 'noise', 'crowds', 'connecting', 'adjoining', 'door', 'doors',
  'cot', 'cots', 'crib', 'cribs', 'rollaway', 'bunk', 'bed', 'beds', 'carpet', 'carpets', 'tv',
  'wifi', 'desk', 'desks', 'tub', 'bathtub', 'bathtubs', 'shower', 'showers', 'pool', 'pools',
  'gym', 'gyms', 'shuttle', 'shuttles', 'valet', 'housekeeping', 'lift', 'lifts', 'window',
  'windows', 'street', 'traffic', 'neighbor', 'neighbors', 'neighbour', 'neighbours', 'toddler',
  'toddlers', 'children', 'kids', 'extra'
]);
const NON_FOOD_PHRASE_SRC = "(?:connecting\\s+doors?|adjoining\\s+(?:rooms?|doors?)|(?:extra|rollaway|bunk)\\s+beds?|pet(?:\\s+fees?)?|fees?|deposit|stairs|steps|smoking|pets|rush|car|parking|view|preferences?|budget|problem|elevator|lifts?|balcony|noise|crowds|cots?|cribs?|beds?|carpets?|doors?|tv|wifi|desks?|bathtubs?|tubs?|showers?|pools?|gyms?|shuttles?|valet|housekeeping|windows?|street|traffic|neighbou?rs?)";
const LODGING_NON_FOOD_RE = new RegExp(`\\b(?:no|without|avoid|neither)\\s+(?:a\\s+|any\\s+)?${NON_FOOD_PHRASE_SRC}(?:\\s*(?:,|&|\\+|or|nor|and)\\s*(?:no\\s+|without\\s+)?${NON_FOOD_PHRASE_SRC})*\\b`, 'gi');

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ');
}

function count(prompt, unit, fallback) {
  // Read every unit and its whole token. A fraction, range, exponent or
  // unrecognised word must not silently become its last digit or a default.
  const units = new RegExp('(?<![a-z])(?:' + unit + ')\\b', 'gi');
  let count;
  for (const match of prompt.matchAll(units)) {
    const prefix = prompt.slice(0, match.index).toLowerCase()
      .replace(/([a-z]),(?=[0-9])/g, '$1, ').replace(/(?: |-)$/, '');
    const raw = prefix.split(/[\s(:;]/).at(-1);
    const value = /^[1-9][0-9]?$/.test(raw) ? Number(raw)
      : Object.hasOwn(WORDS, raw) ? WORDS[raw] : NaN;
    if (!Number.isSafeInteger(value) || (count !== undefined && count !== value)) return NaN;
    const before = prefix.slice(0, -raw.length).trimEnd();
    if (/[+\-/]$|\b(?:point|minus|negative|twenty|thirty|hundred|thousand)$/.test(before) ||
        /\d[.,]?$/.test(before) ||
        /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:to|or|and|through)$/.test(before)) return NaN;
    count = value;
  }
  return count ?? fallback;
}

// This extracts candidate tags only. Callers must also check parseTripParams().ok
// before using any tags. The demo cannot infer arbitrary natural-language diets.
const STOP_LIST_WORDS = new Set([
  'for', 'please', 'thanks', 'thank', 'night', 'nights', 'guest', 'guests', 'person', 'people',
  'persons', 'adult', 'adults', 'room', 'rooms', 'budget', 'hotel', 'stay', 'retreat', 'quiet',
  'accessible', 'wheelchair', 'step', 'parking', 'view', 'car', 'with', 'in', 'at', 'on', 'to',
  'we', 'i', 'our', 'my', 'all', 'every', 'only', 'under', 'within', 'max', 'usd', 'gbp', 'eur',
  'plus', 'also', 'but', 'if', 'so', 'who', 'is', 'are', 'have', 'has', 'one', 'two', 'three',
  'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'a', 'an', 'the', 'of', 'severe',
  'food', 'any', 'very', 'meal', 'meals', 'dinner', 'dinners', 'menu', 'ground', 'floor', 'free',
  'safe', 'friendly', 'option', 'options', 'need', 'needs', 'needed', 'want', 'prefer', 'preferred',
  'no', 'without', 'not'
]);

function extractListTokens(rawList) {
  const cleaned = String(rawList ?? '').split(/[.!?;:]/)[0];
  const parts = cleaned.split(/\s*(?:,|&|\+|\band\b|\bor\b|\bnor\b)\s*/i);
  const out = [];
  for (const part of parts) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    while (words.length > 1 && ['no', 'without', 'nor', 'neither', 'a', 'any'].includes(words[0])) {
      words.shift();
    }
    if (!words.length) continue;
    const first = words[0];
    if (STOP_LIST_WORDS.has(first) || ['nor', 'neither'].includes(first) || /^\d/.test(first) || /^allerg/.test(first)) break;
    if (words.length > 2) {
      // Stop if trailing words shift to travel context (e.g. "fish for our trip")
      if (words.slice(1).some((w) => STOP_LIST_WORDS.has(w) || /^\d/.test(w))) {
        if (!NOT_FOOD.has(first)) out.push(first);
        break;
      }
      break;
    }
    if (words.every((w) => NOT_FOOD.has(w))) continue;
    const token = words.length === 2 && !STOP_LIST_WORDS.has(words[1]) && !/^\d/.test(words[1])
      ? `${first}-${words[1]}`
      : first;
    if (token && !STOP_LIST_WORDS.has(token) && !NOT_FOOD.has(token) && !/^allerg/.test(token)) {
      const tokenParts = token.split('-');
      if (!tokenParts.every((p) => NOT_FOOD.has(p))) out.push(token);
    }
    if (words.length === 2 && (STOP_LIST_WORDS.has(words[1]) || /^\d/.test(words[1]))) break;
  }
  return out;
}

// Classify complete lodging clauses. Never discard a bare list prefix such
// as "no extra towels, sesame", even if the first item is recognisable.
const lodgingUnit = /^(?:please )?(?:no |without )?(?:a |an |any )?(?:(?:extra |spare |additional |feather |down |foam )?(?:towels?|pillows?|blankets?|bedding|duvets?|linens?|cots?|cribs?)|(?:twin |double |shared |bunk |extra |rollaway |sofa |murphy |connecting |adjoining |corner |smoking |non[- ]?smoking |accessible |single |private |basement |attic |loft |carpeted |street[- ]?facing |road[- ]?facing )?(?:beds?|rooms?|bathrooms?|toilets?|showers?|balcon(?:y|ies)|doors?)|(?:resort |cleaning |parking |service |hidden |extra |booking |cancellation |pet )?fees?|(?:security )?deposits?|prepayments?|surcharges?|kitchenettes?|air[- ]?conditioning|a\/c|ac|heating|heaters?|fans?|maid service|turndown(?: service)?|laundry(?: service)?|dry cleaning|concierge|bellhop|porter|valet(?: parking)?|self[- ]?parking|wifi|wi[- ]?fi|internet|cable|tvs?|televisions?|phones?|telephones?|wake[- ]?up calls?|wakeup calls?|hair ?dryers?|ironing boards?|curtains?|blinds?|safes?|desks?|sofas?|couches?|wardrobes?|closets?|carpeted floors?|(?:high|low|top|upper|ground|first|second|third|lower) floors?|(?:late|early) (?:arrivals?|departures?|check[- ]?(?:in|out))|(?:street |elevator |traffic |lift |construction |pool |hallway |road |neighbou?r |loud |breakfast |restaurant |kitchen )?noise|loud music|quiet street|housekeeping|valet|parking|elevators?|lifts?|carpets?|stairs|pets?|shuttles?|gym|pools?|smoking)(?: (?:after|before) (?:[1-9]|1[0-2])(?::[0-5][0-9])? ?(?:am|pm))?(?: for us)?(?: please)?$/;
const SAFE_TAG_ONLY_RE = /^(?:nut-free|gluten-free|dairy-free|vegan|vegetarian)$/;
const EXPLICIT_DIET_SIGNAL_RE = /\b(?:allerg\w*|nuts?|walnuts?|peanuts?|fish|eggs?|sesame|shellfish|seafood|dairy|gluten|soy|wheat|lactose|milk|celiac|coeliac|almonds?|cashews?|tahini|hazelnuts?|mustard|shrimp|prawns?|halal|kosher|pescatarian|diabetic|diet\w*|veg\w*|v[aeiou]?g[aeiou]?n\w*|foods?|meat|truffles?|cumin|paprika|plant[- ](?:based|only)|animal[- ](?:products?|foods?|derived)|[a-z]+free|non[- ]?(?:vegan|vegetarian|dairy|gluten)|not\s+(?:vegan|vegetarian)|contains?|intoleran\w*|restriction[s]?|kitchen|breakfast|minibar|microwave|room\s+service)\b/;
function lodgingOnly(clause) {
  const parts = clause.split(/ (?:and|or|nor) /);
  return /^(?:please )?(?:no|without) /.test(clause) && parts.every(part => lodgingUnit.test(part));
}
function forDietReview(prompt) {
  const text = normalizeText(prompt);
  const parts = text.split(/([,;.!?])/);
  // Work backwards through a travel-only suffix. Skip trailing explicit supported
  // single tags without erasing them; any unknown clause still stops removal.
  for (let i = parts.length - 1; i >= 0; i -= 2) {
    const clause = parts[i].trim().toLowerCase();
    if (!clause || clause === "quiet street" || SAFE_TAG_ONLY_RE.test(clause)) continue;
    if (!lodgingOnly(clause)) break;
    parts[i] = " ";
  }
  return parts.join("");
}
export function hasExplicitDietarySignal(prompt, privateDietaryTags = '') {
  const privateTags = splitVaultDietaryLabels(privateDietaryTags);
  if (privateTags.some((t) => t.startsWith('contains-') || !SAFE_TAGS.includes(t))) return true;
  const text = forDietReview(prompt).toLowerCase();
  if (/[^\x20-\x7e]/.test(text.replace(/\p{Sc}(?= *[0-9])/gu, ''))) return true;
  const travelCleaned = text
    .replace(/\bnon[- ]smoking\b/g, ' ')
    .replace(/\b(?:prefer|rather)\s+not\s+to\s+(?:share|drive|climb|walk|smoke|talk|rush|wait|pay)\b/g, ' ')
    .replace(LODGING_NON_FOOD_RE, ' ');
  const foodAction = /\b(?:eat|eating|have|having|consume|consuming|digest|tolerate|touch|serve|include|handle|ingest|order|cook|take|be\s+served)\b/;
  const negative = /\b(?:cannot|can\s+not|can'?t|mustn'?t|shouldn'?t|don'?t|doesn'?t|won'?t|wouldn'?t|unable\s+to|can\s+never|never|forbidden|prohibited|prefer\s+not|rather\s+not)\b/;
  const reaction = /\b(?:sensitiv(?:e|ity|ities)|hypersensitiv\w*|react(?:s|ed|ing|ion|ions)?|sick(?:ness)?|ill|illness|cramps?|break(?:s|ing)?\s+out|pass(?:es|ing)?\s+out|itch(?:es|ing|y)?|upset(?:s|ting)?|hives|anaphyla\w*|nause\w*|intoleran\w*|unsafe|deadly|fatal|off[- ]limits|disagree[s]?\s+with)\b/;
  const exclusion = /\b(?:hold\s+the|leave\s+out|omit|skip|eliminate|free\s+(?:of|from)|cut\s+out|stay\s+away\s+from|steer\s+clear\s+of)\b/;
  if (reaction.test(travelCleaned) || exclusion.test(travelCleaned) ||
      DISLIKE_OR_EXCLUSION_RE.test(travelCleaned) ||
      DIET_SYSTEM_RE.test(travelCleaned) ||
      QUALIFIED_LABEL_RE.test(travelCleaned) ||
      FOOD_IDIOM_RE.test(travelCleaned) ||
      (negative.test(travelCleaned) && foodAction.test(travelCleaned))) return true;
  for (const m of travelCleaned.matchAll(/\b([a-z]{3,}less)\b/g)) {
    if (!SAFE_LESS_WORDS.has(m[1])) return true;
  }
  if (/\b(?:not|non|except|avoid|exclude)[- ]+(?:vegans?|vegetarians?|(?:nut|gluten|dairy)[- ]free)\b/.test(travelCleaned)) return true;
  const strippedSupported = travelCleaned.replace(/\b(?:step|nut|dairy|gluten)[- ]free\b|\b(?:vegans?|vegetarians?)\b/g, ' ');
  if (FOOD_INGREDIENTS_RE.test(strippedSupported) || EXPLICIT_DIET_SIGNAL_RE.test(strippedSupported)) return true;
  if (/\b(?:i[' ]?m|i am|we are|we're|(?:he|she) is|my [a-z]+ is) +[a-z]+ *(?:[.!?]|$)/.test(strippedSupported)) return true;
  if (/(?:^|[.,:;!?] *)[A-Z]{1,6}(?= *[.!?,;]|$)/.test(normalizeText(prompt).replace(/\b(?:I|A|WIFI|TV|AC|USD|GBP|EUR|VEGANS?)\b/g, ' '))) return true;
  return false;
}

export function dietaryLabelsIn(prompt) {
  const text = forDietReview(prompt).toLowerCase();
  const found = new Set();
  const add = (word) => {
    const w = String(word ?? '').trim();
    if (!w || NOT_FOOD.has(w) || STOP_LIST_WORDS.has(w)) return;
    if (w.split('-').every((p) => NOT_FOOD.has(p))) return;
    found.add(Object.hasOwn(ALIAS, w) ? ALIAS[w] : w + '-free');
  };
  for (const m of text.matchAll(/\b(contains-[a-z0-9-]+)\b/g)) found.add(m[1]);
  for (const m of text.matchAll(/\b([a-z]+)[\s-]free\b/g)) if (m[1] !== 'step') add(m[1]);
  for (const m of text.matchAll(/((?:[a-z]+\s*(?:,|&|\+|and|or)\s*)*[a-z]+)[\s-]+(?:allerg(?:y|ies|ic)|intoleran(?:t|ce))\b/g)) {
    const raw = m[1].trim();
    const parts = raw.split(/\s*(?:,|&|\+|\band\b|\bor\b)\s*/i).map((s) => s.trim().split(/\s+/).at(-1)).filter(Boolean);
    for (const w of parts) {
      if (!['an', 'any', 'food', 'the', 'with', 'is', 'are', 'no', 'severe', 'have', 'has', 'my', 'a', 'of', 'our', 'his', 'her'].includes(w)) add(w);
    }
  }
  for (const m of text.matchAll(/\ballergic to\s+([a-z][a-z ,&+]*(?:\s+(?:and|or)\s+[a-z]+)*)/g)) {
    for (const tok of extractListTokens(m[1])) add(tok);
  }
  for (const m of text.matchAll(/\b(?:no|without)\s+(?:(?:a|any)\s+)?([a-z][a-z ,&+]*(?:\s+(?:and|or|nor)\s+(?:no\s+)?[a-z]+)*)/g)) {
    for (const tok of extractListTokens(m[1])) add(tok);
  }
  for (const m of text.matchAll(/\bneither\s+([a-z][a-z ,&+]*(?:\s+(?:nor|or|and)\s+[a-z]+)*)/g)) {
    for (const tok of extractListTokens(m[1])) add(tok);
  }
  for (const diet of ['vegan', 'vegetarian']) {
    if (new RegExp(`(?<!\\bnot )(?<!\\bnon[- ])(?<!\\b(?:mostly|partially|semi|almost|half|nearly|usually|sometimes|lightly|mainly)[- ])\\b${diet}s?\\b(?![- ](?:ish|like|leaning|adjacent|style|friendly)\\b)`).test(text)) found.add(diet);
  }
  for (const m of text.matchAll(/\b(halal|kosher|pescatarian|celiac|coeliac|diabetic)\b/g)) {
    found.add(/^c/.test(m[1]) ? 'gluten-free' : m[1]);
  }
  return [...found];
}

function collectUnsupportedConditions(prompt, supportedTags, unsupportedFromTags) {
  const out = new Set(unsupportedFromTags);
  const coveredStems = new Set();
  for (const t of [...supportedTags, ...unsupportedFromTags]) {
    coveredStems.add(t);
    const stem = t.replace(/-free$/, '');
    coveredStems.add(stem);
    if (stem === 'nut') { coveredStems.add('nuts'); coveredStems.add('walnut'); coveredStems.add('walnuts'); }
    if (stem === 'peanut') coveredStems.add('peanuts');
    if (stem === 'gluten') { coveredStems.add('celiac'); coveredStems.add('coeliac'); }
  }
  const text = normalizeText(prompt).toLowerCase()
    .replace(/\bnon[- ]smoking\b/g, ' ')
    .replace(LODGING_NON_FOOD_RE, ' ');
  for (const m of text.matchAll(/\bveggies?\b/g)) out.add(m[0]);
  for (const re of [DIET_SYSTEM_RE, QUALIFIED_LABEL_RE, FOOD_INGREDIENTS_RE]) {
    const g = new RegExp(re.source, 'gi');
    for (const m of text.matchAll(g)) {
      const tok = m[0].trim().toLowerCase();
      if (!tok || coveredStems.has(tok) || coveredStems.has(tok.replace(/s$/, ''))) continue;
      if (NOT_FOOD.has(tok)) continue;
      out.add(tok);
    }
  }
  for (const m of text.matchAll(/\b(fish|shellfish|seafood|eggs?|sesame|soy|peanuts?|wheat|milk|lactose|halal|kosher|pescatarian|diabetic|allergic)\b/g)) {
    const tok = m[1];
    if (tok === 'allergic') continue;
    if (coveredStems.has(tok) || coveredStems.has(tok.replace(/s$/, ''))) continue;
    out.add(tok);
  }
  if (out.size === 0) out.add('unverified dietary wording in request');
  return [...out];
}

const TRIP_META_CURRENCY_RE = /(?:\p{Sc}|usd|gbp|eur)\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*(?:usd|gbp|eur)/giu;
const TRIP_META_COUNT_RE = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)[- ]?(?:nights?|guests?|people|persons?|adults?|dinners?|meals?|rooms?|beds?)\b/gi;
const TRIP_META_CATALOGUE_RE = /\b(?:cedar[- ]?(?:garden[- ]?)?suite|lantern[- ]?(?:cove[- ]?)?loft|driftwood[- ]?studio|harbor[- ]?stay|hearth[- ]?table)\b/gi;
const TRIP_META_SAFE_TAG_RE = /\b(?:nut|gluten|dairy)[- ]free\b|\b(?:vegans?|vegetarians?)\b/gi;
const TRIP_META_WORDS_RE = /\b(?:plan|book|find|check|show|get|need|want|prefer|looking|stay|staying|trip|vacation|holiday|retreat|hotel|lodging|room|rooms|budget|under|within|max|maximum|cap|up|to|or|less|step[- ]?free|wheelchair|ground[- ]?floor|accessible|quiet|street|please|thanks|thank|you|for|us|our|my|we|i|with|at|in|on|a|an|the|and|of)\b/gi;
const SIMPLE_EXCLUSION_CLAUSE_RE = /^(?:please )?(?:(?:no|without)\s+(?:a |an |any )?[a-z]+(?:[- ][a-z]+)?|[a-z]+-free)(?:\s*(?:and|or|nor|&|\+)\s*(?:(?:no|without)\s+(?:a |an |any )?)?[a-z]+(?:[- ][a-z]+)?)*(?: for us)?(?: please)?$/;
const LEADING_TRIP_META_RE = /^(?:(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)[- ]?(?:nights?|guests?|people|persons?|adults?|dinners?|meals?|rooms?|beds?)|(?:\p{Sc}|usd|gbp|eur)\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*(?:usd|gbp|eur)|for|us|our|my|we|i|a|an|the|and|of|with|under|within|max|maximum|budget|stay|plan|book|find|check|please|thanks)\s+)+/iu;

function stripTripMeta(clauseLower) {
  return clauseLower
    .replace(TRIP_META_CURRENCY_RE, ' ')
    .replace(TRIP_META_COUNT_RE, ' ')
    .replace(TRIP_META_CATALOGUE_RE, ' ')
    .replace(TRIP_META_SAFE_TAG_RE, ' ')
    .replace(TRIP_META_WORDS_RE, ' ');
}

export function findUnparsedClauses(prompt, supportedTags = [], unsupportedConditions = []) {
  const knownLabels = new Set([...supportedTags, ...unsupportedConditions].map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean));
  const clauses = normalizeText(prompt).split(/[,;.!?]+/);
  const unparsed = [];
  for (const rawClause of clauses) {
    const trimmed = rawClause.trim();
    if (!trimmed) continue;
    const c = trimmed.toLowerCase();
    if (lodgingOnly(c)) continue;
    if (!/[a-z0-9]/i.test(stripTripMeta(c))) continue;
    const candidate = c.replace(LEADING_TRIP_META_RE, '').trim();
    if (SIMPLE_EXCLUSION_CLAUSE_RE.test(candidate)) {
      if (lodgingOnly(candidate)) continue;
      const labels = dietaryLabelsIn(candidate);
      if (labels.length > 0 && labels.every((lbl) => knownLabels.has(String(lbl).trim().toLowerCase()))) {
        continue;
      }
    }
    unparsed.push(trimmed);
  }
  return unparsed;
}

export function splitVaultDietaryLabels(raw) {
  return [...new Set(
    String(raw ?? '')
      .split(/[,;\n]/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
  )];
}

// This demo understands a small, explicit set of positive labels. A partially
// parsed list must never silently drop a second restriction.
function needsClarification(prompt) {
  const text = forDietReview(prompt).toLowerCase();
  // A currency sign before a number is unambiguous. Unsupported scripts,
  // invisible characters and control bytes still require clarification.
  if (/[^\x20-\x7e]/.test(text.replace(/\p{Sc}(?= *[0-9])/gu, ''))) return true;
  const travelCleaned = text
    .replace(/\bnon[- ]smoking\b/g, ' ')
    .replace(/\b(?:prefer|rather)\s+not\s+to\s+(?:share|drive|climb|walk|smoke|talk|rush|wait|pay)\b/g, ' ')
    .replace(LODGING_NON_FOOD_RE, ' ');
  // A request to leave out a food cannot be mapped to a positive catalogue
  // tag by dropping the negative clause. Stop before contacting either peer.
  const foodAction = /\b(?:eat|eating|have|having|consume|consuming|digest|tolerate|touch|serve|include|handle|ingest|order|cook|take|be\s+served)\b/;
  const negative = /\b(?:cannot|can\s+not|can'?t|mustn'?t|shouldn'?t|don'?t|doesn'?t|won'?t|wouldn'?t|unable\s+to|can\s+never|never|forbidden|prohibited|prefer\s+not|rather\s+not)\b/;
  const reaction = /\b(?:sensitiv(?:e|ity|ities)|hypersensitiv\w*|react(?:s|ed|ing|ion|ions)?|sick(?:ness)?|ill|illness|cramps?|break(?:s|ing)?\s+out|pass(?:es|ing)?\s+out|itch(?:es|ing|y)?|upset(?:s|ting)?|hives|anaphyla\w*|nause\w*|intoleran\w*|unsafe|deadly|fatal|off[- ]limits|disagree[s]?\s+with)\b/;
  const exclusion = /\b(?:hold\s+the|leave\s+out|omit|skip|eliminate|free\s+(?:of|from)|cut\s+out|stay\s+away\s+from|steer\s+clear\s+of)\b/;
  if (reaction.test(travelCleaned) || exclusion.test(travelCleaned) ||
      DISLIKE_OR_EXCLUSION_RE.test(travelCleaned) ||
      DIET_SYSTEM_RE.test(travelCleaned) ||
      QUALIFIED_LABEL_RE.test(travelCleaned) ||
      FOOD_IDIOM_RE.test(travelCleaned) ||
      (negative.test(travelCleaned) && foodAction.test(travelCleaned))) return true;
  if (/\b(?:not|non|except|avoid|exclude|contains?|unknown|unsure|restriction[s]?|intoleran\w*|peanuts?|wheat|lactose|celiac|coeliac|milk)\b/.test(travelCleaned)) return true;
  // Block food-adjective "*-less" forms (e.g., "eggless", "meatless") while preserving standalone "less" ("£500 or less").
  for (const m of travelCleaned.matchAll(/\b([a-z]{3,}less)\b/g)) {
    if (!SAFE_LESS_WORDS.has(m[1])) return true;
  }
  // Keep trailing-clause guard for standalone nut labels (e.g. "nut allergy, quiet room" stays held)
  // while allowing explicit supported-only compound lists ("allergic to nuts and dairy", "no nuts, no gluten").
  if (/\b(?:allergic to (?:wal)?nuts?|(?:wal)?nuts?[- ]allergy|(?:no|without) (?:wal)?nuts?)\b(?! *(?:, *(?:and )?|and|&|\+) *(?:no |without )?(?:(?:wal)?nuts?|dairy|gluten))(?![.!? ]*$)/.test(travelCleaned)) return true;
  // Collapse ONLY explicit, complete lists of supported positive labels.
  // Any leftover conjunction, "or", "nor", or unknown ingredient holds dining.
  const supAtom = '(?:(?:wal)?nuts?|dairy|gluten)';
  const supPhrase = `\\b(?:allergic to ${supAtom}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|&)\\s+)${supAtom})*|${supAtom}(?:(?:\\s*,\\s*|\\s+and\\s+)${supAtom})*[- ]allerg(?:y|ies)|(?:no|without)\\s+${supAtom}(?:(?:\\s*,\\s*(?:no\\s+|without\\s+)?|\\s+(?:and|&)\\s+(?:no\\s+|without\\s+)?)${supAtom})*|(?:nut|dairy|gluten)[ -]free|vegans?|vegetarians?)\\b`;
  const label = new RegExp(supPhrase, 'g');
  const marked = travelCleaned.replace(label, '\x01');
  const joined = marked.replace(/\x01(?: *(?:, *(?:and )?|and|&|\+) *\x01)+/g, '\x01');
  if (/\x01 *(?:[,;] *)?(?:[&+/]|\b(?:and|or|nor|plus|except|but|also)\b)|(?:[&+/]|\b(?:or|nor|plus|except|but)\b) *\x01/.test(joined)) return true;

  // A bare ingredient beside a known label is not a new travel instruction.
  // Require explicit travel context on either side of a separated list.
  const parts = joined.split(/[,;]+/);
  const travel = /\b(?:nights?|guests?|persons?|people|rooms?|step[- ]free|quiet|accessible|wheelchair|budget|stay|parking|hotel|retreat|please|thanks)\b/;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].includes('\x01')) continue;
    for (const part of [parts[i - 1], parts[i + 1]]) {
      if (part?.trim() && !part.includes('\x01') && !travel.test(part)) return true;
    }
  }

  // Ambiguous acronyms, unsupported compounds, dietary language and
  // unrecognised self-descriptions call for clarification, never a guess.
  const remaining = marked.replaceAll('\x01', ' ');
  if (/\b(?:diet\w*|veg\w*|v[aeiou]?g[aeiou]?n\w*|plant[- ](?:based|only)|animal[- ](?:products?|foods?|derived)|[a-z]+free|foods?|meat|fasting|(?:gave|give) up|exclusion|[a-hj-np-z]f)\b/.test(remaining)) return true;
  if (/\b(?:i[' ]?m|i am|we are|we're|(?:he|she) is|my [a-z]+ is) +[a-z]+ *(?:[.!?]|$)/.test(remaining)) return true;
  if (/(?:^|[.,:;!?] *)[A-Z]{1,6}(?= *[.!?,;]|$)/.test(prompt.replace(/\b(?:I|A|WIFI|TV|AC|USD|GBP|EUR|VEGANS?)\b/g, ' '))) return true;
  return FOOD_INGREDIENTS_RE.test(remaining) || /\b(?:allerg\w*|neither|nor|no|without|nuts?|walnuts?|fish|eggs?|sesame|shellfish|seafood|dairy|gluten|soy|almonds?|cashews?|tahini|hazelnuts?|mustard|shrimp|prawns?|halal|kosher|pescatarian|diabetic)\b/.test(remaining);
}

export function parseTripParams(prompt, privateDietaryTags = '') {
  if (typeof prompt !== 'string') {
    return { ok: false, reason: 'Please enter a text trip request.' };
  }
  // Both passes must see identical punctuation, case boundaries and whitespace.
  if (prompt.length > 2048) return { ok:false, reason:'Use a short trip request and explicit sample menu labels.' };
  prompt = normalizeText(prompt);
  const guests = count(prompt, 'people|guests?|persons?', 4);
  const nights = count(prompt, 'nights?', 2);
  if (!Number.isSafeInteger(guests) || guests < 1 || guests > 20 || !Number.isSafeInteger(nights) || nights < 1 || nights > 30) {
    return { ok: false, reason: 'Demo supports whole numbers only: 1–20 guests and 1–30 nights.' };
  }
  const privateTags = splitVaultDietaryLabels(privateDietaryTags);
  const dietaryTags = [...new Set([...privateTags, ...dietaryLabelsIn(prompt)])];
  if (dietaryTags.length > 12 || dietaryTags.some((t) => t.length > 40)) {
    return { ok: false, reason: 'Too many or oversized dietary labels; use short comma-separated menu tags.' };
  }
  const hazards = dietaryTags.filter((t) => t.startsWith('contains-'));
  if (hazards.length > 0) {
    return {
      ok: false,
      hazard: true,
      dietaryTags,
      reason: 'Hazard warning labels cannot be used as safe-menu filters. Use positive sample tags such as nut-free, gluten-free, vegan, vegetarian, or dairy-free.'
    };
  }
  const supportedTags = dietaryTags.filter(t => SAFE_TAGS.includes(t));
  const unsupportedFromTags = dietaryTags.filter(t => !SAFE_TAGS.includes(t));
  if (needsClarification(prompt) || unsupportedFromTags.length > 0) {
    const unsupportedConditions = collectUnsupportedConditions(prompt, supportedTags, unsupportedFromTags);
    const unparsedClauses = findUnparsedClauses(prompt, supportedTags, unsupportedConditions);
    const allUnsupported = [...new Set([...unsupportedConditions, ...unparsedClauses])];
    const hasDietarySignal = hasExplicitDietarySignal(prompt, privateDietaryTags);
    const allClausesAccountedFor = unparsedClauses.length === 0;
    const canMarkNonDietary = Boolean(!hasDietarySignal && allClausesAccountedFor && allUnsupported.length > 0);
    const conditionStatus = [
      ...supportedTags.map((condition) => ({ condition, status: 'supported' })),
      ...allUnsupported.map((condition) => ({ condition, status: 'unsupported' }))
    ];
    return {
      ok: false,
      needsConfirmation: true,
      mealsHeld: true,
      hasDietarySignal,
      unparsedClauses,
      allClausesAccountedFor,
      canMarkNonDietary,
      interpretedTags: supportedTags,
      supportedTags,
      unsupportedConditions: allUnsupported,
      conditionStatus,
      dietaryTags,
      guests,
      nights,
      requireStepFree: /step-free|wheelchair|ground-floor|accessible/i.test(prompt),
      reason: `Dining held: this sample menu cannot verify unsupported or unconfirmed condition(s) (${allUnsupported.join(', ')}). Reflected sample tags: ${supportedTags.length ? supportedTags.join(', ') : 'none'}. Only lodging-only lookup is allowed until all conditions are supported positive sample tags (nut-free, gluten-free, dairy-free, vegan, vegetarian). No menu, dinner quote, or dinner hold was created.`
    };
  }
  return {
    ok: true,
    mealsHeld: false,
    supportedTags: [...dietaryTags],
    unsupportedConditions: [],
    conditionStatus: dietaryTags.map((condition) => ({ condition, status: 'supported' })),
    guests,
    nights,
    requireStepFree: /step-free|wheelchair|ground-floor|accessible/i.test(prompt),
    dietaryTags,
    dietaryConfirmed: false
  };
}
