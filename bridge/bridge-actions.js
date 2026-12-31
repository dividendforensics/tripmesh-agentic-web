import { getPublicDemoScope } from '../demo-scope.js';

// The one action other sites can call. It never reads visitor state or the private vault.
export function registerActions(actions) {
  actions.register({
    name: "get_public_demo_scope",
    description: "Read what this synthetic demo can and cannot do. Never reads visitor state or the private vault.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => getPublicDemoScope()
  });
}
