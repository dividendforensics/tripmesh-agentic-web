/**
 * TripMesh Open Agentic Web Runtime (MVP Profile 0.3)
 * Pure ES module — zero external dependencies, runs identically in browsers and Node.js tests.
 */

export function validateManifest(manifest) {
  const checks = [];
  const errors = [];

  const check = (id, label, condition, detail) => {
    checks.push({ id, label, ok: Boolean(condition), detail });
    if (!condition) {
      errors.push(`${label}: ${detail}`);
    }
  };

  check("manifest-object", "Valid JSON object", manifest && typeof manifest === "object", "Manifest must be a JSON object.");
  const networks = Array.isArray(manifest?.networks) ? manifest.networks : [];
  check("manifest-networks", "Published networks list", networks.length > 0, "At least one network entry is required.");

  const first = networks[0];
  check("manifest-name", "Network name declared", typeof first?.name === "string" && first.name.trim().length > 0, "networks[0].name is required.");
  check("manifest-front-man", "Front agent declared", typeof first?.front_man === "string" && first.front_man.trim().length > 0, "networks[0].front_man is required.");
  check("manifest-hocon", "Network definition location", typeof first?.hocon === "string" && first.hocon.trim().length > 0, "networks[0].hocon URL or path is required.");
  check("manifest-router", "LLM router metadata", manifest?.llm_router && typeof manifest.llm_router === "object", "llm_router metadata should be present for pluggable inference.");
  check("manifest-policy", "Peer policy declared", manifest?.peer_policy && typeof manifest.peer_policy === "object", "peer_policy metadata is required for trust boundaries.");

  return { ok: errors.length === 0, checks, errors };
}

export function validateNetwork(network, expectedFrontMan) {
  const checks = [];
  const errors = [];

  const check = (id, label, condition, detail) => {
    checks.push({ id, label, ok: Boolean(condition), detail });
    if (!condition) {
      errors.push(`${label}: ${detail}`);
    }
  };

  check("network-object", "Valid network object", network && typeof network === "object", "Network definition must be a JSON object.");
  check("network-metadata", "Metadata description", typeof network?.metadata?.description === "string" && network.metadata.description.length > 0, "metadata.description is required.");
  const tools = Array.isArray(network?.tools) ? network.tools : [];
  check("network-tools", "Agent tools array", tools.length > 0, "tools[] must declare at least one agent.");

  const names = tools.map((t) => t?.name).filter((n) => typeof n === "string");
  const uniqueNames = new Set(names);
  check("network-unique", "Unique agent names", names.length === uniqueNames.size && names.length === tools.length && names.length > 0 && names.every(n => n.trim()), "Each agent in tools[] must have a unique name.");

  if (expectedFrontMan) {
    check("network-front-man", "Front agent exists", uniqueNames.has(expectedFrontMan), `front_man '${expectedFrontMan}' must exist in tools[].`);
  }

  const missing = tools.flatMap((agent) => (Array.isArray(agent?.tools) ? agent.tools : [])
    .filter(ref => {
      if (typeof ref !== "string") return true;
      if (uniqueNames.has(ref)) return false;
      try {
        const url = new URL(ref);
        return url.protocol !== "https:" || !ref.startsWith("https://") || url.pathname === "/" ||
          !!(url.username || url.password || url.search || url.hash);
      } catch { return true; }
    }).map(ref => typeof ref === "string" ? ref : "[invalid reference]"));
  check("network-references", "Every listed tool is defined", missing.length === 0, missing.length ? `Not defined: ${missing.join(", ")}.` : "Every tool name is defined here or is a full partner URL.");

  const frontAgent = expectedFrontMan
    ? tools.find((t) => t?.name === expectedFrontMan)
    : tools[0];
  const rawSly = frontAgent?.allow?.to_downstream?.sly_data;
  const hasValidSlyRule =
    rawSly === undefined || (Array.isArray(rawSly) && !rawSly.includes("*"));
  const slyDetail =
    rawSly === undefined
      ? "Implicit deny-by-default (no sly_data forwarded downstream)."
      : Array.isArray(rawSly)
        ? rawSly.includes("*")
          ? "Wildcard '*' is forbidden in allow.to_downstream.sly_data."
          : `Explicit allowlist declared (${rawSly.length} key(s)).`
        : "allow.to_downstream.sly_data must be an array of explicit keys or omitted.";
  check(
    "network-sly-rule",
    "Deny-by-default sly_data rule",
    hasValidSlyRule,
    slyDetail
  );

  return { ok: errors.length === 0, checks, errors };
}

/**
 * Per MVP Profile 0.3 §3.2:
 * A peer URL's final path component is the requested network name, and the
 * preceding path is the site base hosting `agent-manifest.json`.
 */
function requireSafeContactUrl(value, baseHref, { peerReference = false } = {}) {
  const url = new URL(value, baseHref);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error("Peer contacts require HTTPS (except loopback development).");
  }
  if (url.username || url.password || url.hash || (peerReference && url.search)) {
    throw new Error("Peer URLs may not contain credentials, fragments, or reference query parameters.");
  }
  return url;
}

export function resolvePeerReference(peerUrl, baseHref = "https://example.invalid/") {
  if (typeof peerUrl !== "string" || peerUrl.trim().length === 0) {
    throw new Error("Peer URL must be a non-empty string.");
  }
  const absolute = requireSafeContactUrl(peerUrl.trim(), baseHref, { peerReference: true });
  const segments = absolute.pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    throw new Error(`Peer URL '${peerUrl}' is missing a network name path segment.`);
  }
  const networkName = decodeURIComponent(segments.pop());
  const basePath = segments.length > 0 ? `/${segments.join("/")}/` : "/";
  const siteBase = `${absolute.origin}${basePath}`;
  const manifestUrl = new URL("agent-manifest.json", siteBase).toString();
  return {
    peerUrl: absolute.toString(),
    origin: absolute.origin,
    siteBase,
    manifestUrl,
    networkName
  };
}

/**
 * Deny-by-default private context filter.
 * Only keys explicitly listed in `allowedFields` may cross a site boundary.
 */
export function filterSlyData(slyData, allowedFields = []) {
  const allowSet = new Set(Array.isArray(allowedFields) ? allowedFields : []);
  const forwarded = {};
  const redactedKeys = [];

  if (slyData && typeof slyData === "object") {
    for (const [key, value] of Object.entries(slyData)) {
      if (allowSet.has(key)) {
        forwarded[key] = value;
      } else if (value !== undefined && value !== null && String(value).length > 0) {
        redactedKeys.push(key);
      }
    }
  }
  return { forwarded, redactedKeys };
}

export class AgenticWebRuntime {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.maxSteps = options.maxSteps ?? 10;
    this.maxDepth = options.maxDepth ?? 3;
    this.maxPeerCalls = options.maxPeerCalls ?? 5;
    // An origin alone never grants a read, an outbound message or a write.
    this.readGrants = new Set();
    this.grantVersion = 0;
    this.requestConsent = options.requestConsent ?? (async () => "decline");
    this.requestWriteConfirmation = options.requestWriteConfirmation ?? (async () => false);
    this.onTrace = options.onTrace ?? (() => undefined);
    this.onBudget = options.onBudget ?? (() => undefined);
    this.baseHref = options.baseHref ?? (globalThis.location?.href ?? "http://127.0.0.1:8090/");
    this.stepCount = 0;
    this.peerCallCount = 0;
  }

  emit(kind, message, data = {}) {
    const event = {
      timestamp: new Date().toISOString(),
      kind,
      message,
      ...data
    };
    this.onTrace(event);
    return event;
  }

  revokeReadGrants() {
    this.grantVersion += 1;
    this.readGrants.clear();
    this.emit("peer.consent.revoked", "Cleared saved read permissions and invalidated pending requests.");
  }

  resetBudgets() {
    this.stepCount = 0;
    this.peerCallCount = 0;
    this.onBudget(this.stepCount, this.maxSteps);
  }

  consumeStep(label) {
    this.stepCount += 1;
    this.onBudget(this.stepCount, this.maxSteps);
    if (this.stepCount > this.maxSteps) {
      throw new Error(`Execution budget exceeded (${this.maxSteps} steps) at ${label}.`);
    }
  }

  async askRead(detail) {
    try { return await this.requestConsent(detail); }
    catch { return "decline"; }
  }

  async inspectPeer(peerUrl, options = {}) {
    const ref = resolvePeerReference(peerUrl, this.baseHref);
    const { forwarded, redactedKeys } = filterSlyData(
      options.slyData ?? {},
      options.allowedSlyFields ?? []
    );

    if (redactedKeys.length > 0) {
      this.emit("sly_data.redacted", `Locked ${redactedKeys.length} private field(s) in browser before contacting ${ref.origin}.`, {
        origin: ref.origin,
        networkName: ref.networkName,
        redactedKeys,
        sharedFields: Object.keys(forwarded)
      });
    }

    const purpose = options.purpose ?? `Fetch manifest and network definition for '${ref.networkName}'.`;
    const fields = options.allowedSlyFields ?? [];
    if (!Array.isArray(fields) || fields.some(f => typeof f !== "string" || !f.trim() || f === "*") ||
        typeof purpose !== "string" || !purpose.trim()) {
      return { ok: false, declined: true, ref, reason: "Invalid scope for a public read." };
    }
    const version = this.grantVersion;
    const revoked = () => version !== this.grantVersion;
    const stopped = { ok: false, declined: true, revoked: true, ref, reason: "Permission expired. Start a new request." };
    const scope = [...new Set(fields)].sort();
    const readKey = JSON.stringify(["manifest GET", ref.origin, ref.siteBase, ref.networkName, scope, purpose, options.requestPreview ?? purpose]);
    if (!this.readGrants.has(readKey)) {
      this.emit("peer.consent.requested", `Consent requested for ${ref.networkName} (${ref.origin}).`, {
        origin: ref.origin,
        networkName: ref.networkName,
        purpose,
        redactedKeys
      });
      const decision = await this.askRead({
        origin: ref.origin,
        networkName: ref.networkName,
        manifestUrl: ref.manifestUrl,
        purpose,
        requestPreview: options.requestPreview ?? purpose,
        redactedKeys,
        sharedFields: [], scope: [...scope]
      });
      if (revoked()) return stopped;
      if (decision !== "approve-once" && decision !== "allow-origin") {
        this.emit("peer.consent.denied", `Visitor declined contact with ${ref.origin} (${ref.networkName}).`, {
          origin: ref.origin,
          networkName: ref.networkName
        });
        return { ok: false, declined: true, ref, reason: "The user declined contact with this peer origin." };
      }
      if (decision === "allow-origin") {
        this.readGrants.add(readKey);
      }
      this.emit("peer.consent.approved", `Visitor approved ${ref.networkName} (${decision}).`, {
        origin: ref.origin,
        networkName: ref.networkName,
        decision
      });
    }

    this.peerCallCount += 1;
    if (this.peerCallCount > this.maxPeerCalls) {
      throw new Error(`Peer call budget exceeded (${this.maxPeerCalls}).`);
    }
    this.consumeStep(`peer:${ref.networkName}`);

    const startMs = Date.now();
    if (revoked()) return stopped;
    let manifestRes;
    try {
      manifestRes = await this.fetchImpl(ref.manifestUrl, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error"
      });
    } catch (error) {
      if (revoked()) return stopped;
      throw error;
    }
    if (revoked()) return stopped;
    if (!manifestRes.ok) {
      this.emit("peer.error", `Failed to fetch ${ref.manifestUrl} (HTTP ${manifestRes.status}).`, {
        origin: ref.origin,
        networkName: ref.networkName
      });
      return { ok: false, ref, reason: `HTTP ${manifestRes.status} fetching agent-manifest.json` };
    }
    let manifest;
    try {
      manifest = await manifestRes.json();
    } catch (error) {
      if (revoked()) return stopped;
      throw error;
    }
    if (revoked()) return stopped;
    const manifestCheck = validateManifest(manifest);

    // Exact network name match per MVP Profile 0.3 §3.2 item 5
    const entry = (manifest.networks ?? []).find((n) => n.name === ref.networkName);
    if (!entry) {
      this.emit("peer.error", `Exact network '${ref.networkName}' not found in manifest (failed closed).`, {
        origin: ref.origin,
        networkName: ref.networkName
      });
      return {
        ok: false,
        ref,
        manifest,
        manifestCheck,
        reason: `Network '${ref.networkName}' was not found in peer manifest (failed closed).`
      };
    }

    let definition;
    try {
      definition = requireSafeContactUrl(entry.hocon, ref.siteBase);
    } catch (error) {
      return { ok: false, ref, manifest, manifestCheck, reason: String(error.message) };
    }
    const networkUrl = definition.toString();
    // A manifest may legitimately publish its network on another origin. Its
    // authority is not the visitor's consent to contact that second origin.
    const definitionKey = JSON.stringify(["definition GET", readKey, networkUrl]);
    if (definition.origin !== ref.origin && !this.readGrants.has(definitionKey)) {
      const definitionPurpose = `Load network definition for '${ref.networkName}' from a different origin declared in its manifest.`;
      this.emit("peer.consent.requested", `Consent requested for network definition at ${definition.origin}.`, {
        origin: definition.origin, networkName: ref.networkName, purpose: definitionPurpose, redactedKeys
      });
      const decision = await this.askRead({
        origin: definition.origin, networkName: ref.networkName, manifestUrl: networkUrl,
        purpose: definitionPurpose, requestPreview: definitionPurpose, redactedKeys, sharedFields: [], scope: []
      });
      if (revoked()) return stopped;
      if (decision !== "approve-once" && decision !== "allow-origin") {
        this.emit("peer.consent.denied", "Visitor declined the network definition's separate origin.", {
          origin: definition.origin, networkName: ref.networkName
        });
        return { ok: false, declined: true, ref, manifest, manifestCheck, reason: "The user declined the separate network definition origin." };
      }
      if (decision === "allow-origin") this.readGrants.add(definitionKey);
      this.emit("peer.consent.approved", "Visitor approved the separate network definition origin.", {
        origin: definition.origin, networkName: ref.networkName, decision
      });
    }
    // Do not silently contact a redirect target whose origin has not been
    // approved. The peer must supply a direct URL instead.
    if (revoked()) return stopped;
    let netRes;
    try {
      netRes = await this.fetchImpl(networkUrl, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error"
      });
    } catch (error) {
      if (revoked()) return stopped;
      throw error;
    }
    if (revoked()) return stopped;
    if (!netRes.ok) {
      return { ok: false, ref, manifest, manifestCheck, reason: `HTTP ${netRes.status} fetching network definition` };
    }
    let network;
    try {
      network = await netRes.json();
    } catch (error) {
      if (revoked()) return stopped;
      throw error;
    }
    if (revoked()) return stopped;
    const networkCheck = validateNetwork(network, entry.front_man);
    const latencyMs = Date.now() - startMs;

    this.emit("peer.network.loaded", `Loaded ${ref.networkName} from ${ref.origin} (${latencyMs}ms).`, {
      origin: ref.origin,
      networkName: ref.networkName,
      frontMan: entry.front_man,
      latencyMs,
      conformant: manifestCheck.ok && networkCheck.ok
    });

    return {
      ok: true,
      ref,
      manifest,
      network,
      entry,
      networkUrl,
      manifestCheck,
      networkCheck,
      conformanceOk: manifestCheck.ok && networkCheck.ok,
      redactedKeys,
      latencyMs
    };
  }

  async executeLocalAction(actionDef, handler, args, options = {}) {
    this.consumeStep(`action:${actionDef.name}`);
    args = structuredClone(args);
    if (actionDef.effect !== "read") {
      const confirmation = {
        actionName: actionDef.name,
        purpose: actionDef.purpose,
        effect: actionDef.effect,
        args: structuredClone(args)
      };
      if (options?.localDetails && typeof options.localDetails === "object" && !Array.isArray(options.localDetails)) {
        confirmation.localDetails = options.localDetails;
      }
      const grantAtConfirm = this.grantVersion;
      const approved = await Promise.resolve().then(() => this.requestWriteConfirmation(confirmation)).catch(() => false);
      if (grantAtConfirm !== this.grantVersion) {
        this.emit("action.cancelled", `Permission revoked while waiting for write action '${actionDef.name}'.`, {
          actionName: actionDef.name
        });
        return { ok: false, cancelled: true, revoked: true, reason: "Permission revoked while waiting for confirmation." };
      }
      if (approved !== true) {
        this.emit("action.cancelled", `Visitor declined write action '${actionDef.name}'.`, {
          actionName: actionDef.name
        });
        return { ok: false, cancelled: true, reason: "Visitor declined this write action." };
      }
    }
    const result = await handler(args);
    this.emit("action.executed", `Executed local action '${actionDef.name}' (${actionDef.effect}).`, {
      actionName: actionDef.name,
      effect: actionDef.effect,
      ok: Boolean(result?.ok)
    });
    return result;
  }
}
