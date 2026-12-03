export interface ManifestNetworkEntry {
  name: string;
  front_man: string;
  hocon: string;
  description?: string;
  tags?: string[];
  sample_queries?: string[];
}

export interface AgentManifest {
  spec_profile?: string;
  brand?: string;
  networks?: ManifestNetworkEntry[];
  llm_router?: {
    base_url?: string;
    mock?: boolean;
    byok_router?: string;
  };
  allowed_peers?: string[];
  peer_policy?: {
    mode?: string;
    deny_origins?: string[];
    require_explicit_consent?: boolean;
    forward_credentials?: boolean;
    note?: string;
  };
  agent_mcp?: {
    protocol?: string;
    network?: string;
    front_man?: string;
    available?: boolean;
    reason?: string;
  };
  linking?: {
    protocol?: string;
    exports?: Array<{ network: string; front_man: string; url: string; aliases?: string[] }>;
    imports?: Array<{ alias: string; url: string; origin?: string }>;
  };
  deployment?: {
    mode?: string;
    self_contained?: boolean;
  };
}

export interface NetworkToolNode {
  name: string;
  function?: {
    description?: string;
    parameters?: Record<string, unknown>;
  };
  instructions?: string;
  tools?: string[];
}

export interface AgentNetworkDoc {
  metadata?: {
    name?: string;
    description?: string;
    spec_profile?: string;
    sample_queries?: string[];
  };
  llm_config?: {
    model_name?: string;
  };
  max_steps?: unknown;
  link_labels?: Record<string, string>;
  tools?: NetworkToolNode[];
}

export interface ConformanceCheck {
  id: string;
  rule: string;
  status: "PASS" | "WARN" | "FAIL";
  detail: string;
}

export interface ConformanceReport {
  specProfile: string;
  conformant: boolean;
  manifestUrl: string;
  brand: string;
  score: number;
  passed: number;
  total: number;
  checks: ConformanceCheck[];
  frontMan: string | null;
  nodes: NetworkToolNode[];
  edges: Array<{ from: string; to: string }>;
  auditedAt: string;
}

const SHARED_HOST_ORIGINS = new Set([
  "https://raw.githubusercontent.com",
  "https://gist.githubusercontent.com",
  "https://cdn.jsdelivr.net",
  "https://unpkg.com",
]);

export function validateAllowlistedOrigin(originStr: unknown): { ok: boolean; reason?: string } {
  if (typeof originStr !== "string" || !originStr.trim()) {
    return { ok: false, reason: "empty origin" };
  }
  if (originStr.includes("*")) {
    return { ok: false, reason: `wildcard origin "${originStr}"` };
  }
  try {
    const u = new URL(originStr);
    if (u.protocol !== "https:") return { ok: false, reason: `non-HTTPS origin "${originStr}"` };
    if (u.origin !== originStr) return { ok: false, reason: `non-canonical origin "${originStr}" (expected "${u.origin}")` };
    if (SHARED_HOST_ORIGINS.has(u.origin)) {
      return { ok: false, reason: `shared multi-tenant host "${u.origin}" violates fail-closed isolation` };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: `malformed URL "${originStr}"` };
  }
}

export function isOriginAllowedByManifest(
  targetUrl: string,
  baseManifestUrl: string,
  manifest: AgentManifest | null | undefined
): { allowed: boolean; resolvedUrl: string; origin: string; reason: string } {
  try {
    const base = /^https?:\/\//i.test(baseManifestUrl)
      ? baseManifestUrl
      : typeof window !== "undefined"
      ? new URL(baseManifestUrl, window.location.href).href
      : `https://oppo2357.github.io/${baseManifestUrl.replace(/^\.?\//, "")}`;
    const resolved = new URL(targetUrl, base);
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") {
      return { allowed: false, resolvedUrl: resolved.href, origin: resolved.origin, reason: "Disallowed URL scheme" };
    }
    const allowedList = Array.isArray(manifest?.allowed_peers) ? manifest.allowed_peers : [];
    const denyList = Array.isArray(manifest?.peer_policy?.deny_origins) ? manifest.peer_policy.deny_origins : [];
    if (denyList.includes(resolved.origin)) {
      return { allowed: false, resolvedUrl: resolved.href, origin: resolved.origin, reason: `Origin ${resolved.origin} is explicitly denied` };
    }
    const match = allowedList.includes(resolved.origin);
    return {
      allowed: match,
      resolvedUrl: resolved.href,
      origin: resolved.origin,
      reason: match
        ? `Origin ${resolved.origin} verified in allowed_peers`
        : `Origin ${resolved.origin} is NOT in allowed_peers (${allowedList.join(", ") || "empty"})`,
    };
  } catch {
    return { allowed: false, resolvedUrl: targetUrl, origin: "invalid", reason: "Malformed peer URL" };
  }
}

export function auditOpenAgenticSite(
  manifestUrl: string,
  rawManifest: unknown,
  rawNetworkDoc: unknown
): ConformanceReport {
  const manifest: AgentManifest =
    rawManifest && typeof rawManifest === "object" && !Array.isArray(rawManifest)
      ? (rawManifest as AgentManifest)
      : {};
  const networkDoc: AgentNetworkDoc | null =
    rawNetworkDoc && typeof rawNetworkDoc === "object" && !Array.isArray(rawNetworkDoc)
      ? (rawNetworkDoc as AgentNetworkDoc)
      : null;

  const checks: ConformanceCheck[] = [];

  // 1. Spec Profile MVP 0.3 declaration
  const specProfile = typeof manifest.spec_profile === "string" ? manifest.spec_profile : "";
  checks.push({
    id: "spec-profile",
    rule: "agent-manifest.json declares spec_profile = 'worldwide-agentic-web-mvp/0.3'",
    status: specProfile === "worldwide-agentic-web-mvp/0.3" ? "PASS" : "FAIL",
    detail:
      specProfile === "worldwide-agentic-web-mvp/0.3"
        ? `Verified spec_profile="${specProfile}".`
        : `Missing or unsupported spec_profile ("${specProfile || "none"}").`,
  });

  // 2. Brand & valid networks array
  const networks = Array.isArray(manifest.networks)
    ? manifest.networks.filter(
        (n): n is ManifestNetworkEntry => Boolean(n && typeof n === "object" && typeof n.name === "string")
      )
    : [];
  checks.push({
    id: "manifest-networks",
    rule: "agent-manifest.json declares >= 1 portable network",
    status: networks.length > 0 ? "PASS" : "FAIL",
    detail:
      networks.length > 0
        ? `Found ${networks.length} network(s): ${networks.map((n) => n.name).join(", ")}`
        : "Missing non-empty networks[] array.",
  });

  // 3. Front-man & hocon pointer
  const primary = networks[0];
  const hasFront = Boolean(primary?.front_man && primary?.hocon);
  checks.push({
    id: "front-man-pointer",
    rule: "Primary network defines front_man & resolved .network.json path",
    status: hasFront ? "PASS" : "FAIL",
    detail: hasFront
      ? `front_man="${primary?.front_man}" -> "${primary?.hocon}"`
      : "Primary network must define both front_man and hocon fields.",
  });

  // 4. Pluggable BYOK llm_router
  const hasRouter = Boolean(manifest.llm_router?.base_url || manifest.llm_router?.byok_router);
  checks.push({
    id: "pluggable-llm-router",
    rule: "Pluggable inference (llm_router / BYOK endpoint)",
    status: hasRouter ? "PASS" : "WARN",
    detail: hasRouter
      ? `Router: ${manifest.llm_router?.byok_router ?? manifest.llm_router?.base_url} (mock=${String(
          Boolean(manifest.llm_router?.mock)
        )})`
      : "No llm_router configured; visitor BYOK inference not advertised.",
  });

  // 5. Strict fail-closed peer policy, consent, zero credential forwarding & canonical HTTPS allowlist
  const pp = manifest.peer_policy;
  const allowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
  const badOrigins = allowed
    .map((o) => validateAllowlistedOrigin(o))
    .filter((r) => !r.ok)
    .map((r) => r.reason);
  const policyStrict =
    pp?.mode === "allowlist" &&
    pp.require_explicit_consent === true &&
    pp.forward_credentials === false &&
    badOrigins.length === 0;
  checks.push({
    id: "peer-policy-boundary",
    rule: "Fail-closed allowlist peer_policy (explicit consent, forward_credentials=false, strict HTTPS origins)",
    status: policyStrict ? "PASS" : "FAIL",
    detail: policyStrict
      ? `mode="allowlist", explicit_consent=true, forward_credentials=false, ${allowed.length} verified HTTPS origin(s).`
      : [
          pp?.mode !== "allowlist" ? `mode="${pp?.mode ?? "missing"}" (expected "allowlist")` : "",
          pp?.require_explicit_consent !== true ? "require_explicit_consent must be true" : "",
          pp?.forward_credentials !== false ? "forward_credentials must be false" : "",
          badOrigins.length > 0 ? `invalid allowed_peers: ${badOrigins.join("; ")}` : "",
        ]
          .filter(Boolean)
          .join("; "),
  });

  // 6. Linking protocol (nsdeploy-link/v1)
  const linkProto = manifest.linking?.protocol;
  checks.push({
    id: "linking-protocol",
    rule: "Interoperable linking metadata (nsdeploy-link/v1)",
    status: linkProto === "nsdeploy-link/v1" ? "PASS" : "WARN",
    detail: linkProto
      ? `Protocol "${linkProto}" with ${manifest.linking?.exports?.length ?? 0} export(s).`
      : "Missing linking.protocol = 'nsdeploy-link/v1'.",
  });

  // 7. Agent MCP descriptor
  const mcpProto = manifest.agent_mcp?.protocol;
  checks.push({
    id: "agent-mcp",
    rule: "agent_mcp capability descriptor declared",
    status: mcpProto ? "PASS" : "WARN",
    detail: mcpProto
      ? `${mcpProto} (available=${String(Boolean(manifest.agent_mcp?.available))})`
      : "No agent_mcp descriptor found.",
  });

  // 8. Resolved network graph loaded
  const nodes = Array.isArray(networkDoc?.tools)
    ? networkDoc.tools.filter((n): n is NetworkToolNode => Boolean(n && typeof n === "object" && typeof n.name === "string"))
    : [];
  checks.push({
    id: "resolved-network-graph",
    rule: "Resolved data-only network graph fetched & parsed",
    status: nodes.length > 0 ? "PASS" : "FAIL",
    detail:
      nodes.length > 0
        ? `Loaded ${nodes.length} agent/tool node(s): ${nodes.map((n) => n.name).join(", ")}`
        : "Could not resolve tools[] in network JSON.",
  });

  // 9. Front-man exists in network graph with real instructions & function schema
  const frontNode = primary?.front_man ? nodes.find((n) => n.name === primary.front_man) : undefined;
  const frontValid = Boolean(
    frontNode &&
      typeof frontNode.instructions === "string" &&
      frontNode.instructions.trim().length > 0 &&
      frontNode.function &&
      typeof frontNode.function.description === "string"
  );
  checks.push({
    id: "front-man-resolved",
    rule: "Declared front_man resolves inside network graph with instructions & schema",
    status: frontValid ? "PASS" : "FAIL",
    detail: frontValid
      ? `Verified front_man "${primary?.front_man}" node with non-empty instructions & function metadata.`
      : `front_man "${primary?.front_man ?? "?"}" missing or lacks instructions/function schema in tools[].`,
  });

  // 10. Graph integrity: no duplicate node names or dangling tool references
  const nodeNameSet = new Set<string>();
  const duplicates: string[] = [];
  for (const n of nodes) {
    if (nodeNameSet.has(n.name)) duplicates.push(n.name);
    nodeNameSet.add(n.name);
  }
  const edges: Array<{ from: string; to: string }> = [];
  const dangling: string[] = [];
  for (const node of nodes) {
    if (Array.isArray(node.tools)) {
      for (const target of node.tools) {
        edges.push({ from: node.name, to: target });
        if (!nodeNameSet.has(target)) dangling.push(`${node.name}->${target}`);
      }
    }
  }
  const graphClean = nodes.length > 0 && duplicates.length === 0 && dangling.length === 0;
  checks.push({
    id: "graph-integrity",
    rule: "Network graph has unique node names and zero dangling tool edges",
    status: graphClean ? "PASS" : "FAIL",
    detail: graphClean
      ? `Verified ${nodes.length} unique nodes and ${edges.length} valid directed edge(s).`
      : [
          duplicates.length > 0 ? `Duplicate nodes: ${duplicates.join(", ")}` : "",
          dangling.length > 0 ? `Dangling edges: ${dangling.join(", ")}` : "",
          nodes.length === 0 ? "No graph loaded" : "",
        ]
          .filter(Boolean)
          .join("; "),
  });

  // 11. Bounded execution cap (strict integer 1 <= max_steps <= 25)
  const rawSteps = networkDoc?.max_steps;
  const stepsOk = typeof rawSteps === "number" && Number.isInteger(rawSteps) && rawSteps >= 1 && rawSteps <= 25;
  checks.push({
    id: "bounded-max-steps",
    rule: "Execution step limit bounded (integer 1 <= max_steps <= 25)",
    status: stepsOk ? "PASS" : "FAIL",
    detail: stepsOk
      ? `max_steps=${rawSteps} enforces tab-scoped termination.`
      : `Invalid or non-integer max_steps (${String(rawSteps ?? "missing")}).`,
  });

  // 12. Static deployment / CORS portability
  const isStatic = manifest.deployment?.mode === "static";
  checks.push({
    id: "static-portability",
    rule: "Browser-portable static deployment metadata",
    status: isStatic ? "PASS" : "WARN",
    detail: isStatic
      ? "deployment.mode='static' (runs inside any standard browser tab)."
      : `deployment.mode='${manifest.deployment?.mode ?? "unspecified"}'`,
  });

  const passed = checks.filter((c) => c.status === "PASS").length;
  const conformant = checks.every((c) => c.status !== "FAIL");
  const score = Math.round((passed / checks.length) * 100);

  return {
    specProfile: specProfile || "unspecified",
    conformant,
    manifestUrl,
    brand: typeof manifest.brand === "string" ? manifest.brand : primary?.name ?? "Unnamed Agent Site",
    score,
    passed,
    total: checks.length,
    checks,
    frontMan: primary?.front_man ?? null,
    nodes,
    edges,
    auditedAt: new Date().toISOString(),
  };
}

export interface ExecutionTraceStep {
  step: number;
  agent: string;
  origin: string;
  action: string;
  detail: string;
  credentialBytesForwarded: number;
}

export function runDeterministicPeerTransit(query: string): {
  summary: string;
  steps: ExecutionTraceStep[];
} {
  const q = query.toLowerCase();
  if (/\b(ic|icoca|suica|pasmo|transit\s+card|smart\s+card)\b/.test(q)) {
    return {
      summary:
        "Peer `kyoto_route_agent` verified IC card compatibility: ICOCA, Suica, and PASMO all work tap-and-go across JR West (Sagano Line) and Kyoto Municipal Subway with zero paper ticket purchase required.",
      steps: [
        {
          step: 1,
          agent: "kyoto_route_agent",
          origin: "peer:kyoto_transit_concierge",
          action: "delegate -> ic_card_advisor",
          detail: "Matched IC card query; scoped execution budget max_steps=6.",
          credentialBytesForwarded: 0,
        },
        {
          step: 2,
          agent: "ic_card_advisor",
          origin: "peer:kyoto_transit_concierge",
          action: "return grounded transit guidance",
          detail: "Confirmed nationwide ICOCA/Suica/PASMO mutual acceptance on JR Sagano & Kyoto Subway.",
          credentialBytesForwarded: 0,
        },
      ],
    };
  }

  return {
    summary:
      "Peer `kyoto_route_agent` returned verified step-free route: Board **JR Sagano Line** at Kyoto Station Platform 32/33 (ground-level Central Gate, 0 stairs) -> **Saga-Arashiyama Station** (17 min, ¥240, elevator at North/South exits). Wide wheelchair ticket gates and ICOCA/Suica supported at both stations.",
    steps: [
      {
        step: 1,
        agent: "kyoto_route_agent",
        origin: "peer:kyoto_transit_concierge",
        action: "delegate -> step_free_route_lookup",
        detail: "Parameters: origin='Kyoto Station', destination='Arashiyama', accessible=true.",
        credentialBytesForwarded: 0,
      },
      {
        step: 2,
        agent: "step_free_route_lookup",
        origin: "peer:kyoto_transit_concierge",
        action: "return verified elevator route",
        detail: "JR Sagano Line (Platforms 32/33 -> Saga-Arashiyama), 17 min, ¥240, step-free confirmed.",
        credentialBytesForwarded: 0,
      },
    ],
  };
}
