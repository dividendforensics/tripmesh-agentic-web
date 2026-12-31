import { READS } from "../site-actions.js";

// Only stateless public sample data is shared. The closed peer policy
// governs outgoing calls. Schemas and execution stay in site-actions.js.
const publicReads = [
  { name: "list_menu", effect: "read" },
  { name: "filter_allergen_safe", effect: "read" },
  { name: "quote_group_dinner", effect: "read" }
];

export function registerActions(registry) {
  const byName = new Map(READS.map(def => [def.name, def]));
  if (READS.length !== publicReads.length || byName.size !== READS.length) {
    throw new Error("Unexpected bridge capability set");
  }
  // Validate the entire set before exposing even one action.
  const actions = publicReads.map(({ name, effect }) => {
    const def = byName.get(name);
    if (effect !== "read" || def?.effect !== effect || def.slyData != null ||
        typeof def.execute !== "function" || def.inputSchema?.additionalProperties !== false) {
      throw new Error("Unexpected bridge capability");
    }
    return { name, effect, availability: "bridge", callerOrigins: ["*"],
      description: def.description, inputSchema: def.inputSchema, execute: def.execute };
  });
  for (const action of actions) registry.register(action);
}
