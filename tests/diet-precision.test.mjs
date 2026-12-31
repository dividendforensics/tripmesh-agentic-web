import { describe, expect, it } from 'vitest';
import { parseTripParams, dietaryLabelsIn } from '../runtime/trip-params.js';
import { filter_allergen_safe } from '../peers/hearth-table/site-actions.js';

describe('Explicit labels and unresolved dietary requirements', () => {
  it('does not merge a peanut restriction into the nut-free sample tag', () => {
    for (const text of ['peanut-free', 'no peanuts', 'peanut allergy', 'allergic to peanuts']) {
      expect(dietaryLabelsIn(text)).toEqual(['peanut-free']);
      expect(parseTripParams(text).ok).toBe(false);
      expect(filter_allergen_safe({requiredTags: dietaryLabelsIn(text)}).safeDishes).toEqual([]);
    }
  });

  it('retains travel preferences, supported combinations and explicit positive labels', () => {
    for (const [text, tags] of [
      ['No nuts!', ['nut-free']],
      ['Two nights for four people. No nuts.', ['nut-free']],
      ['Wheelchair access, dairy-free and vegetarian', ['dairy-free', 'vegetarian']],
      ['Please plan a gluten-free retreat for six guests', ['gluten-free']],
      ['3 guests, 2 nights, vegan + nut-free', ['nut-free', 'vegan']],
      ['A room near the station for 3 guests under €800', []],
      ['Two nights, quiet location, £500 or less', []],
      ['No stairs, no parking', []],
      ['I cannot drive, need a ground-floor room', []]
    ]) expect(parseTripParams(text), text).toMatchObject({ok:true, dietaryTags:tags});
  });

  it('never treats an unresolved restriction as an empty successful request', () => {
    for (const text of [
      'sesame-free', 'peanut-free and nut-free', 'peanut free please', 'nutfree',
      'dairyfree', 'citrusfree', 'gluten-free and cumin', 'no nuts & coriander',
      'no nuts, plus garlic', 'nut-free, paprika', 'coriander, vegan', 'vegan or dairy-free', 'vegan + paprika',
      'tree nuts only', 'vegetarain', 'vegitarian', 'must follow a special diet',
      'I follow an entirely plant based lifestyle', 'we gave up animal foods',
      'I am on an exclusion diet', 'food sensitivities', 'WF only', 'ABCD.',
      'No shellfish or peanuts', 'wheat-free', 'my spouse cannot eat any spices',
      'I am intolerant to onions', 'no parking, no truffles', 'non-vegetarian'
    ]) {
      for (const vault of ['', 'vegan']) {
        const result=parseTripParams('3 guests, 2 nights, '+text, vault);
        expect(result.ok, text).toBe(false);
      }
    }
  });

  it('never echoes private hazard text in a refusal', () => {
    const result=parseTripParams('3 guests', 'contains-demo-secret');
    expect(result).toMatchObject({ok:false, hazard:true});
    expect(result.reason).not.toContain('demo-secret');
  });
});

describe('Guest and night counts are complete, unambiguous tokens', () => {
  it('rejects fractional, numeric-suffix, conflicting or invalid requests', () => {
    for (const text of [
      '0.5 guests', '.5 guests', '1/2 guest', '1.5 nights', '2e1 guests',
      '1e-2 nights', '0x2 guests', '1,000 guests', 'NaN people', 'Infinity guests',
      'two to four guests', '2-3 guests', 'twenty-one guests', 'twenty one guests', '1 004 guests', '4 guests, 0 guests',
      '2 nights, 3 nights', '0 guests', '2. guests', '-1 person', '3/4-night stay',
      '- 2 guests', '31 nights', '21 people', '1 1/2 guests', '2 guests and .5 guests'
    ]) expect(parseTripParams(text).ok, text).toBe(false);
  });
  it('accepts the demo boundaries, word counts and hyphenated adjectives', () => {
    for (const [text, guests, nights] of [
      ['A two-night stay for one person',1,2],
      ['20 guests for 30 nights',20,30],
      ['2 nights,4 guests',4,2],
      ['4 guests, two nights',4,2],
      ['Quiet room',4,2]
    ]) expect(parseTripParams(text),text).toMatchObject({ok:true, guests, nights});
  });
});
