# MeshDock — Open Agentic Web MVP 0.3 Verifier & Consent-Gated Peer Runtime

Built for the **Open Agentic Web Challenge** (Cognizant AI Lab, MIT Media Lab NANDA, Mozilla, AWS, UT Austin) following the official **Worldwide Agentic Web MVP Profile 0.3** specification (`cognizant-ai-labs/agentic-web`).

## Live Open Agentic Website (CORS-Enabled)
- **Live Site:** https://oppo2357.github.io/meshdock-agentic-web/
- **Public Manifest:** https://oppo2357.github.io/meshdock-agentic-web/agent-manifest.json
- **Portable Network JSON (Primary):** https://oppo2357.github.io/meshdock-agentic-web/meshdock_verifier.network.json
- **Portable Peer Network JSON:** https://oppo2357.github.io/meshdock-agentic-web/kyoto_transit_concierge.network.json
- **Links / MCP Descriptors:** `links.json`, `agent-mcp.json`, `.well-known/agent-manifest.json`

## Core Capabilities
1. **10-Rule RFC-2119 MVP Profile 0.3 Conformance Auditor**: Paste any Open Agentic Website's `agent-manifest.json` URL (or click 1-click presets for MeshDock Self-Audit or Cognizant's official `Tidewhistle Guesthouse` example) to audit manifest schema, front-man resolution, `max_steps` bounds, BYOK `llm_router`, `peer_policy`, `nsdeploy-link/v1`, and visualize the portable multi-agent topology graph.
2. **Fail-Closed Trust Boundary & Peer Consent Modal**: Delegating a task to a linked peer network (`kyoto_transit_concierge`) physically intercepts execution with an explicit Visitor Consent dialog displaying the exact peer network URL, `max_steps` execution cap, and **0 bytes of visitor BYOK router credentials forwarded**.
3. **Pluggable BYOK Router (Mozilla Otari / OpenAI-Compatible)**: Supports visitor-supplied `https://api.otari.ai/api/v1` router credentials strictly scoped to the caller browser tab while remaining 100% functional out-of-the-box with deterministic local tool execution.

## Local Verification
```bash
npm install
npm test    # 3/3 unit tests verifying 100% MVP 0.3 conformance, wildcard-origin rejection, & 0-byte credential isolation
npm run build
```
