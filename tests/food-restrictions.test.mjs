import {it,expect} from 'vitest';
import {parseTripParams} from '../runtime/trip-params.js';
import {quote_group_dinner} from '../peers/hearth-table/site-actions.js';
const samples=[
  [
    "no nuts or fish",
    null
  ],
  [
    "contains nuts",
    null
  ],
  [
    "견과류 알레르기",
    null
  ],
  [
    "not vegan",
    null
  ],
  [
    "nut allergy and kiwi",
    null
  ],
  [
    "fish allergy",
    null
  ],
  [
    "unknown allergy",
    null
  ],
  [
    "no sesame",
    null
  ],
  [
    "I cannot eat halibut",
    null
  ],
  [
    "I can't eat gnocchi",
    null
  ],
  [
    "I am sensitive to mushrooms",
    null
  ],
  [
    "Halibut makes me sick",
    null
  ],
  [
    "Do not serve walnut pesto",
    null
  ],
  [
    "I cannot eat cauliflower",
    null
  ],
  [
    "vegan",
    2
  ],
  [
    "vegetarian",
    3
  ],
  [
    "no stairs",
    4
  ],
  [
    "nut-free",
    3
  ],
  [
    "non-smoking room",
    4
  ],
  [
    "quiet room",
    4
  ],
  [
    "We can’t tolerate stock",
    null
  ],
  [
    "Mushrooms give me hives",
    null
  ],
  [
    "I have a sensitivity to kiwi",
    null
  ],
  [
    "I cannot digest kelp",
    null
  ],
  [
    "Please leave out the fennel",
    null
  ],
  [
    "Our child reacts to pesto",
    null
  ],
  [
    "Never serve tahini",
    null
  ],
  [
    "Keep dinner free of corn",
    null
  ],
  [
    "I can’t climb stairs",
    4
  ],
  [
    "We can’t drive",
    4
  ]
];
for (const [phrase,count] of samples) it('walkthrough: '+phrase,()=>{
  const parsed=parseTripParams('2 nights, 4 guests, '+phrase,'');
  if(count===null){
    expect(parsed.ok).toBe(false);
    expect(parseTripParams('2 nights, 4 guests, '+phrase,'vegan').ok).toBe(false);
    return;
  }
  expect(parsed.ok).toBe(true);
  const quote=quote_group_dinner({guests:parsed.guests,dinners:parsed.nights,requiredTags:parsed.dietaryTags});
  expect(quote.ok).toBe(true);
  expect(quote.safeDishes).toHaveLength(count);
});
