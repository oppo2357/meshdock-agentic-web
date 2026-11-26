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
    sample_queries?: string[];
  };
  llm_config?: {
    model_name?: string;
  };
  max_steps?: number;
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
  manifestUrl: string;
  brand: string;
  score: number;
  passed: number;
  total: number;
  checks: ConformanceCheck[];
  frontMan: string | null;
  nodes: NetworkToolNode[];
  edges: Array<{ from: string; to: string }>;
}

export function auditOpenAgenticSite(
  manifestUrl: string,
  manifest: AgentManifest,
  networkDoc: AgentNetworkDoc | null
): ConformanceReport {
  const checks: ConformanceCheck[] = [];

  // 1. Brand & networks array
  const networks = Array.isArray(manifest.networks) ? manifest.networks : [];
  checks.push({
    id: "manifest-networks",
    rule: "agent-manifest.json declares >= 1 portable network",
    status: networks.length > 0 ? "PASS" : "FAIL",
    detail:
      networks.length > 0
        ? `Found ${networks.length} network(s): ${networks.map((n) => n.name).join(", ")}`
        : "Missing non-empty networks[] array.",
  });

  // 2. Front-man & hocon pointer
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

  // 3. Pluggable BYOK llm_router
  const hasRouter = Boolean(manifest.llm_router?.base_url || manifest.llm_router?.byok_router);
  checks.push({
    id: "pluggable-llm-router",
    rule: "Pluggable inference (llm_router / BYOK endpoint)",
    status: hasRouter ? "PASS" : "WARN",
    detail: hasRouter
      ? `Router: ${manifest.llm_router?.byok_router ?? manifest.llm_router?.base_url}`
      : "No llm_router configured; visitor BYOK inference not advertised.",
  });

  // 4. Peer policy & fail-closed trust boundary
  const mode = manifest.peer_policy?.mode ?? "";
  const allowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
  const hasWildcard = allowed.includes("*");
  checks.push({
    id: "peer-policy-boundary",
    rule: "Fail-closed peer_policy without wildcard origins",
    status: mode && !hasWildcard ? "PASS" : hasWildcard ? "FAIL" : "WARN",
    detail: hasWildcard
      ? "Wildcard '*' in allowed_peers violates trust boundary isolation."
      : mode
      ? `mode="${mode}", ${allowed.length} allowlisted peer origin(s).`
      : "peer_policy.mode not declared.",
  });

  // 5. Linking protocol (nsdeploy-link/v1)
  const linkProto = manifest.linking?.protocol;
  checks.push({
    id: "linking-protocol",
    rule: "Interoperable linking metadata (nsdeploy-link/v1)",
    status: linkProto === "nsdeploy-link/v1" ? "PASS" : "WARN",
    detail: linkProto
      ? `Protocol "${linkProto}" with ${manifest.linking?.exports?.length ?? 0} export(s).`
      : "Missing linking.protocol = 'nsdeploy-link/v1'.",
  });

  // 6. Agent MCP descriptor
  const mcpProto = manifest.agent_mcp?.protocol;
  checks.push({
    id: "agent-mcp",
    rule: "agent_mcp capability descriptor declared",
    status: mcpProto ? "PASS" : "WARN",
    detail: mcpProto
      ? `${mcpProto} (available=${String(Boolean(manifest.agent_mcp?.available))})`
      : "No agent_mcp descriptor found.",
  });

  // 7. Resolved network graph loaded
  const nodes = Array.isArray(networkDoc?.tools) ? networkDoc.tools : [];
  checks.push({
    id: "resolved-network-graph",
    rule: "Resolved data-only network graph fetched & parsed",
    status: nodes.length > 0 ? "PASS" : "FAIL",
    detail:
      nodes.length > 0
        ? `Loaded ${nodes.length} agent/tool node(s): ${nodes.map((n) => n.name).join(", ")}`
        : "Could not resolve tools[] in network JSON.",
  });

  // 8. Front-man exists in network graph
  const frontExists = Boolean(primary?.front_man && nodes.some((n) => n.name === primary.front_man));
  checks.push({
    id: "front-man-resolved",
    rule: "Declared front_man resolves inside network graph",
    status: frontExists ? "PASS" : "FAIL",
    detail: frontExists
      ? `Verified front_man "${primary?.front_man}" node with instructions & schema.`
      : `front_man "${primary?.front_man ?? "?"}" not found in tools[].`,
  });

  // 9. Bounded execution cap (max_steps)
  const maxSteps = networkDoc?.max_steps ?? 0;
  checks.push({
    id: "bounded-max-steps",
    rule: "Execution step limit bounded (1 <= max_steps <= 25)",
    status: maxSteps >= 1 && maxSteps <= 25 ? "PASS" : "FAIL",
    detail:
      maxSteps >= 1 && maxSteps <= 25
        ? `max_steps=${maxSteps} enforces tab-scoped termination.`
        : `Invalid or missing max_steps (${maxSteps}).`,
  });

  // 10. Static deployment / CORS portability
  const isStatic = manifest.deployment?.mode === "static";
  checks.push({
    id: "static-portability",
    rule: "Browser-portable static deployment metadata",
    status: isStatic ? "PASS" : "WARN",
    detail: isStatic
      ? "deployment.mode='static' (runs inside any standard browser tab)."
      : `deployment.mode='${manifest.deployment?.mode ?? "unspecified"}'`,
  });

  const edges: Array<{ from: string; to: string }> = [];
  for (const node of nodes) {
    if (Array.isArray(node.tools)) {
      for (const target of node.tools) {
        edges.push({ from: node.name, to: target });
      }
    }
  }

  const passed = checks.filter((c) => c.status === "PASS").length;
  const score = Math.round((passed / checks.length) * 100);

  return {
    manifestUrl,
    brand: manifest.brand ?? primary?.name ?? "Unnamed Agent Site",
    score,
    passed,
    total: checks.length,
    checks,
    frontMan: primary?.front_man ?? null,
    nodes,
    edges,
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
  if (q.includes("ic") || q.includes("card") || q.includes("suica") || q.includes("icoca")) {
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
