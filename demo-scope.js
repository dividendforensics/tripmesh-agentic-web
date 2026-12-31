// The only thing the root bridge shares. Kept apart from site-actions.js so the bridge
// never loads, or appears to share, this page's private actions.
export function getPublicDemoScope() {
  return { ok: true, demoOnly: true, source: "TripMesh synthetic demonstration", links: { harbor_stay: "https://dividendforensics.github.io/tripmesh-agentic-web/peers/harbor-stay/", hearth_table: "https://dividendforensics.github.io/tripmesh-agentic-web/peers/hearth-table/", open_agentic_web: "https://worldwideagenticweb.org/" }, capabilities: ["sample lodging comparison", "sample menu-tag filtering", "private local budget calculation on the visitor's own page"], limitations: ["No real bookings or payment", "No live supplier inventory", "No access to another visitor's itinerary, notes, budget or API keys", "Menu tags are synthetic and not a real allergy-safety guarantee"] };
}
