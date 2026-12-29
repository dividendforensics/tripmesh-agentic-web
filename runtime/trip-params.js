// Parse only bounded demo arguments. Dietary labels are combined locally; unknown
// vault tags remain unknown and therefore cannot accidentally allow a meal.
export function parseTripParams(prompt, privateDietaryTags = '') {
  const guestMatch = /(-?\d+)\s*(?:people|guests|persons)/i.exec(prompt);
  const nightMatch = /(-?\d+)\s*(?:night|nights)/i.exec(prompt);
  const guests = guestMatch ? Number(guestMatch[1]) : 4;
  const nights = nightMatch ? Number(nightMatch[1]) : 2;
  if (!Number.isSafeInteger(guests)||guests<1||guests>20||!Number.isSafeInteger(nights)||nights<1||nights>30) return {ok:false,reason:'Demo supports 1–20 guests and 1–30 nights.'};
  const privateTags = String(privateDietaryTags).split(/[,;\n]/).map(t=>t.trim().toLowerCase()).filter(Boolean);
  const requested = ['nut-free','gluten-free','vegan','dairy-free'].filter(tag=>prompt.toLowerCase().includes(tag));
  const dietaryTags = [...new Set([...privateTags,...requested])];
  if (dietaryTags.length>12 || dietaryTags.some(t=>t.length>40)) return {ok:false,reason:'Too many or oversized dietary labels; use short comma-separated menu tags.'};
  return {ok:true,guests,nights,requireStepFree:/step-free|wheelchair|ground-floor|accessible/i.test(prompt),dietaryTags};
}
