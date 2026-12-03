import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Globe,
  KeyRound,
  Link2,
  Network,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  auditOpenAgenticSite,
  isOriginAllowedByManifest,
  runDeterministicPeerTransit,
  type AgentManifest,
  type AgentNetworkDoc,
  type ConformanceReport,
  type ExecutionTraceStep,
} from "./lib/conformance";

const COGNIZANT_EXAMPLE_MANIFEST =
  "https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/examples/guesthouse_agentified/agent-manifest.json";

export default function App() {
  const [manifestUrl, setManifestUrl] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search).get("manifest");
      if (p && (/^https?:\/\//i.test(p) || p.startsWith("./"))) return p;
    }
    return "./agent-manifest.json";
  });
  const [auditedManifest, setAuditedManifest] = useState<AgentManifest | null>(null);
  const [report, setReport] = useState<ConformanceReport | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // BYOK Mozilla Otari / OpenAI-compatible router settings (strictly caller-tab memory)
  const [routerUrl, setRouterUrl] = useState("https://api.otari.ai/api/v1");
  const [byokKey, setByokKey] = useState("");
  const [showRouterBox, setShowRouterBox] = useState(false);

  // Interactive Browser Agent Runtime + Consent Gate
  const [query, setQuery] = useState(
    "Step-free wheelchair-accessible route from Kyoto Station to Arashiyama"
  );
  const [pendingConsent, setPendingConsent] = useState<{
    peerName: string;
    peerNetworkUrl: string;
    resolvedOrigin: string;
    allowlistVerdict: string;
    delegatedQuery: string;
    maxSteps: number;
  } | null>(null);
  const [agentResponse, setAgentResponse] = useState<string>("");
  const [traceSteps, setTraceSteps] = useState<ExecutionTraceStep[]>([]);

  const runLiveAudit = async (targetUrl: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timer = window.setTimeout(() => ctrl.abort(), 12000);

    setLoadingAudit(true);
    setAuditError(null);
    try {
      const resolvedManifest = new URL(targetUrl, window.location.href);
      if (resolvedManifest.protocol !== "https:" && resolvedManifest.protocol !== "http:") {
        throw new Error("Only http:// and https:// manifest URLs are permitted.");
      }
      const mRes = await fetch(resolvedManifest.href, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: ctrl.signal,
      });
      if (!mRes.ok) throw new Error(`Manifest fetch HTTP ${mRes.status}`);
      const manifest = (await mRes.json()) as AgentManifest;
      setAuditedManifest(manifest);

      const firstNet = Array.isArray(manifest?.networks) ? manifest.networks[0] : undefined;
      let netDoc: AgentNetworkDoc | null = null;
      if (firstNet?.hocon) {
        const resolvedNetUrl = new URL(firstNet.hocon, resolvedManifest);
        if (resolvedNetUrl.protocol === "https:" || resolvedNetUrl.protocol === "http:") {
          try {
            const nRes = await fetch(resolvedNetUrl.href, {
              credentials: "omit",
              referrerPolicy: "no-referrer",
              signal: ctrl.signal,
            });
            if (nRes.ok) {
              netDoc = (await nRes.json()) as AgentNetworkDoc;
            }
          } catch {
            netDoc = null;
          }
        }
      }
      setReport(auditOpenAgenticSite(resolvedManifest.href, manifest, netDoc));
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      const msg = err instanceof Error ? err.message : String(err);
      setAuditError(
        msg.includes("Failed to fetch")
          ? "CORS or network error fetching manifest — target origin may not allow browser CORS."
          : msg
      );
    } finally {
      window.clearTimeout(timer);
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    void runLiveAudit(manifestUrl);
    return () => abortRef.current?.abort();
  }, []);

  const handleAuditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!manifestUrl.trim()) return;
    void runLiveAudit(manifestUrl.trim());
  };

  const handleRunQuery = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;

    // Detect Kyoto transit peer delegation (explicit transit keywords, NOT generic "peer" policy queries!)
    if (/(kyoto|arashiyama|step-free|wheelchair|sagano|icoca|suica|pasmo|\btransit\b)/i.test(q)) {
      const targetPeerUrl = "./kyoto_transit_concierge.network.json";
      const check = isOriginAllowedByManifest(targetPeerUrl, manifestUrl, auditedManifest);
      setPendingConsent({
        peerName: "Kyoto Accessible Transit Peer (kyoto_transit_concierge)",
        peerNetworkUrl: check.resolvedUrl,
        resolvedOrigin: check.origin,
        allowlistVerdict: check.allowed ? `ALLOWLISTED (${check.origin})` : `BLOCKED (${check.reason})`,
        delegatedQuery: q,
        maxSteps: 6,
      });
      return;
    }

    // Local self-audit query
    setTraceSteps([
      {
        step: 1,
        agent: "mesh_orchestrator",
        origin: "caller:meshdock_verifier",
        action: "delegate -> spec_conformance_auditor",
        detail: `Audited ${manifestUrl} locally inside browser tab (conformant=${String(
          report?.conformant ?? false
        )}).`,
        credentialBytesForwarded: 0,
      },
    ]);
    setAgentResponse(
      report
        ? `Local front-man \`mesh_orchestrator\` confirmed ${report.brand} is ${
            report.conformant ? "CONFORMANT" : "NON-CONFORMANT"
          } (${report.passed}/${report.total}, ${report.score}%) under Worldwide Agentic Web MVP Profile 0.3.`
        : "Run a manifest audit on the left to inspect conformance details."
    );
  };

  const handleApprovePeer = async () => {
    if (!pendingConsent) return;
    const req = pendingConsent;
    setPendingConsent(null);

    // Enforce runtime allowed_peers boundary BEFORE making any network request!
    const boundary = isOriginAllowedByManifest(req.peerNetworkUrl, manifestUrl, auditedManifest);
    if (!boundary.allowed) {
      setTraceSteps([
        {
          step: 0,
          agent: "trust_boundary_sentinel",
          origin: "caller:meshdock_verifier",
          action: "ALLOWLIST_BLOCKED (Fail-Closed)",
          detail: boundary.reason,
          credentialBytesForwarded: 0,
        },
      ]);
      setAgentResponse(`Blocked by trust_boundary_sentinel: ${boundary.reason}`);
      return;
    }

    try {
      const peerRes = await fetch(boundary.resolvedUrl, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!peerRes.ok) throw new Error(`Peer HTTP ${peerRes.status}`);
      const peerDoc = (await peerRes.json()) as AgentNetworkDoc;
      const peerRun = runDeterministicPeerTransit(req.delegatedQuery);
      setTraceSteps([
        {
          step: 0,
          agent: "mesh_orchestrator",
          origin: "caller:meshdock_verifier",
          action: "CONSENT_GRANTED -> load verified peer network",
          detail: `Verified ${boundary.origin} in allowed_peers; fetched ${boundary.resolvedUrl} (tools=${
            peerDoc.tools?.length ?? 0
          }, max_steps=${String(peerDoc.max_steps ?? req.maxSteps)}). 0 credential bytes forwarded.`,
          credentialBytesForwarded: 0,
        },
        ...peerRun.steps,
      ]);
      setAgentResponse(peerRun.summary);
    } catch (err) {
      setAgentResponse(
        `Failed to load peer agent network JSON (${err instanceof Error ? err.message : "network error"}).`
      );
    }
  };

  const handleDenyPeer = () => {
    if (!pendingConsent) return;
    setTraceSteps([
      {
        step: 1,
        agent: "trust_boundary_sentinel",
        origin: "caller:meshdock_verifier",
        action: "CONSENT_DENIED (Fail-Closed)",
        detail: `Visitor declined peer invocation to ${pendingConsent.peerNetworkUrl}. Zero network requests made.`,
        credentialBytesForwarded: 0,
      },
    ]);
    setAgentResponse("Peer delegation cancelled by visitor. Nothing was sent to the peer site.");
    setPendingConsent(null);
  };

  return (
    <div className="md-shell">
      <header className="md-header">
        <div className="md-brand">
          <div className="md-logo">
            <Network size={20} />
          </div>
          <div>
            <h1 className="md-title">MeshDock</h1>
            <div className="md-sub">
              Open Agentic Web MVP 0.3 Conformance Verifier · Browser Agent Runtime · Consent Trust Boundary
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <a
            href="./agent-manifest.json"
            target="_blank"
            rel="noreferrer"
            className="pill teal mono"
            style={{ textDecoration: "none" }}
          >
            <Globe size={12} />
            /agent-manifest.json
          </a>
          <a
            href="./meshdock_verifier.network.json"
            target="_blank"
            rel="noreferrer"
            className="pill neutral mono"
            style={{ textDecoration: "none" }}
          >
            <Link2 size={12} />
            .network.json
          </a>
          <button
            type="button"
            className="btn sm"
            onClick={() => setShowRouterBox((s) => !s)}
          >
            <KeyRound size={12} />
            {byokKey ? "BYOK Key (Tab-Isolated)" : "Deterministic Mock · BYOK"}
          </button>
        </div>
      </header>

      {showRouterBox && (
        <section className="card" style={{ borderColor: "var(--teal)" }}>
          <div className="eyebrow">Pluggable BYOK Inference Router (Mozilla Otari / OpenAI-Compatible)</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8 }}>
            <input
              className="input mono"
              value={routerUrl}
              onChange={(e) => setRouterUrl(e.target.value)}
              placeholder="https://api.otari.ai/api/v1"
            />
            <input
              className="input mono"
              type="password"
              value={byokKey}
              onChange={(e) => setByokKey(e.target.value)}
              placeholder="Optional BYOK API key (kept strictly in caller tab)"
            />
            <button type="button" className="btn primary sm" onClick={() => setShowRouterBox(false)}>
              Save Locally
            </button>
          </div>
          <div className="row-desc">
            Zero-trust guarantee: peer agent sites loaded via <code className="mono">nsdeploy-link/v1</code>{" "}
            can never read or receive your BYOK router credential.
          </div>
        </section>
      )}

      <main className="md-grid">
        {/* Column 1: Live MVP Profile 0.3 Manifest & Graph Inspector */}
        <section className="card" aria-label="Open Agentic Web Manifest Auditor">
          <div>
            <div className="eyebrow">1 · Worldwide Agentic Web MVP 0.3 Auditor</div>
            <h2 className="card-h">Inspect Any Open Agentic Website</h2>
          </div>

          <form onSubmit={handleAuditSubmit} style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              className="input mono"
              value={manifestUrl}
              onChange={(e) => setManifestUrl(e.target.value)}
              aria-label="Target agent-manifest.json URL"
            />
            <button type="submit" className="btn primary sm" disabled={loadingAudit}>
              Audit
            </button>
          </form>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                setManifestUrl("./agent-manifest.json");
                void runLiveAudit("./agent-manifest.json");
              }}
            >
              Self-Audit MeshDock
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                setManifestUrl(COGNIZANT_EXAMPLE_MANIFEST);
                void runLiveAudit(COGNIZANT_EXAMPLE_MANIFEST);
              }}
            >
              Audit Cognizant Tidewhistle
            </button>
          </div>

          {auditError && (
            <div className="pill red" style={{ borderRadius: 8 }}>
              Audit error: {auditError}
            </div>
          )}

          {report && (
            <>
              <div
                className="row-box"
                style={{
                  background: report.score >= 90 ? "var(--teal-bg)" : "var(--amber-bg)",
                  borderColor: report.score >= 90 ? "var(--teal)" : "var(--amber)",
                }}
                data-testid="conformance-summary"
              >
                <div className="row-top">
                  <span>{report.brand}</span>
                  <span className="mono" style={{ fontSize: 16, fontWeight: 800 }}>
                    {report.passed}/{report.total} ({report.score}%)
                  </span>
                </div>
                <div className="row-desc">
                  Front-man: <code className="mono">{report.frontMan ?? "none"}</code> ·{" "}
                  {report.nodes.length} agent nodes · {report.edges.length} delegation edges
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {report.checks.map((ck) => (
                  <div key={ck.id} className="row-box">
                    <div className="row-top">
                      <span>{ck.rule}</span>
                      <span
                        className={`pill ${
                          ck.status === "PASS" ? "teal" : ck.status === "WARN" ? "amber" : "red"
                        }`}
                        style={{ padding: "2px 7px", fontSize: 10.5 }}
                      >
                        {ck.status}
                      </span>
                    </div>
                    <div className="row-desc">{ck.detail}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Column 2: Portable Agent Graph & Peer Links */}
        <section className="card" aria-label="Portable Agent Topology Graph">
          <div>
            <div className="eyebrow">2 · Portable Multi-Agent Graph</div>
            <h2 className="card-h">Resolved Agent Nodes &amp; Peer Links</h2>
          </div>

          {report && report.nodes.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {report.nodes.map((node) => {
                const isFront = node.name === report.frontMan;
                return (
                  <div
                    key={node.name}
                    className="row-box"
                    style={isFront ? { borderColor: "var(--teal)", background: "var(--teal-bg)" } : undefined}
                  >
                    <div className="row-top">
                      <span className="mono">{node.name}</span>
                      <span className={`pill ${isFront ? "teal" : "neutral"}`} style={{ fontSize: 10.5, padding: "2px 7px" }}>
                        {isFront ? "FRONT-MAN" : "SPECIALIST"}
                      </span>
                    </div>
                    <div className="row-desc">
                      {node.function?.description ?? node.instructions?.slice(0, 140)}
                    </div>
                    {node.tools && node.tools.length > 0 && (
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 4 }}>
                        {node.tools.map((t) => (
                          <span key={t} className="pill neutral mono" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                            -&gt; {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="row-desc">Load a manifest to visualize its portable agent graph.</div>
          )}

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            <div className="eyebrow" style={{ marginBottom: 6 }}>
              Published Peer Federation Link (nsdeploy-link/v1)
            </div>
            <div className="row-box">
              <div className="row-top">
                <span className="mono">kyoto_transit_concierge</span>
                <span className="pill teal" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                  CONSENT REQUIRED
                </span>
              </div>
              <div className="row-desc">
                Allowlisted peer network providing step-free Kyoto rail routes &amp; IC card guidance.
                Credentials forwarded: <strong>0 bytes</strong>.
              </div>
            </div>
          </div>
        </section>

        {/* Column 3: Browser Agent Runtime + Consent Trust Boundary */}
        <section className="card" aria-label="Browser Agent Runtime">
          <div>
            <div className="eyebrow">3 · Browser-Native Agent Runtime</div>
            <h2 className="card-h">Test Consent-Gated Peer Federation</h2>
          </div>

          <form onSubmit={handleRunQuery} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input
              type="text"
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Agent prompt"
            />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="submit" className="btn primary" style={{ flex: 1 }}>
                <Play size={14} />
                Run in Browser Runtime
              </button>
            </div>
          </form>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn sm"
              onClick={() =>
                setQuery("Step-free wheelchair-accessible route from Kyoto Station to Arashiyama")
              }
            >
              Kyoto Step-Free Peer
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setQuery("Which IC cards work on JR Sagano Line in Kyoto?")}
            >
              Kyoto IC Card Peer
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setQuery("Audit current site conformance summary")}
            >
              Local Self-Audit
            </button>
          </div>

          {agentResponse && (
            <div className="row-box" style={{ borderColor: "var(--teal)" }} data-testid="agent-response">
              <div className="row-top">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--teal)" }}>
                  <CheckCircle2 size={14} />
                  Grounded Runtime Response
                </span>
                <span className="pill teal" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                  0 B Creds Leaked
                </span>
              </div>
              <div className="row-desc" style={{ color: "var(--ink)", fontSize: 12.5, marginTop: 4 }}>
                {agentResponse}
              </div>
            </div>
          )}

          {traceSteps.length > 0 && (
            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                Verifiable Tab-Scoped Execution Trace
              </div>
              <pre className="trace-code mono" data-testid="trace-output">
                {traceSteps
                  .map(
                    (s) =>
                      `[Step ${s.step}] ${s.agent} (${s.origin})\n  action: ${s.action}\n  detail: ${s.detail}\n  creds_forwarded: ${s.credentialBytesForwarded} B`
                  )
                  .join("\n\n")}
              </pre>
            </div>
          )}
        </section>
      </main>

      {/* Explicit Visitor Consent Modal (Trust Boundary Enforcement) */}
      {pendingConsent && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="consent-title">
          <div className="modal-card" data-testid="consent-modal">
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--amber)" }}>
              <ShieldAlert size={20} />
              <h2 id="consent-title" style={{ margin: 0, fontSize: 16 }}>
                Peer Agent Consent Required
              </h2>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--ink-sub)", lineHeight: 1.5 }}>
              <strong>mesh_orchestrator</strong> wants to load and execute a linked peer agent network
              inside your browser tab:
            </p>
            <div className="row-box">
              <div className="row-desc">
                <strong>Peer Network:</strong> {pendingConsent.peerName}
              </div>
              <div className="row-desc">
                <strong>Artifact URL:</strong>{" "}
                <code className="mono">{pendingConsent.peerNetworkUrl}</code>
              </div>
              <div className="row-desc">
                <strong>Execution Cap:</strong> max_steps = {pendingConsent.maxSteps} (tab-scoped)
              </div>
              <div className="row-desc">
                <strong>Credential Isolation:</strong> 0 bytes of BYOK router credentials forwarded
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={handleDenyPeer}>
                Deny (Fail-Closed)
              </button>
              <button type="button" className="btn primary" onClick={() => void handleApprovePeer()}>
                <ShieldCheck size={14} />
                Approve Peer Execution
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
