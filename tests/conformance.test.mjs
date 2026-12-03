import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  auditOpenAgenticSite,
  isOriginAllowedByManifest,
  runDeterministicPeerTransit,
} from "../src/lib/conformance.ts";

test("MeshDock public agent-manifest.json & network graph are strictly conformant (100% MVP Profile 0.3)", () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL("../public/agent-manifest.json", import.meta.url), "utf8")
  );
  const net = JSON.parse(
    fs.readFileSync(new URL("../public/meshdock_verifier.network.json", import.meta.url), "utf8")
  );
  const report = auditOpenAgenticSite("./agent-manifest.json", manifest, net);
  assert.equal(report.conformant, true);
  assert.equal(report.score, 100);
  assert.equal(report.passed, 12);
  assert.equal(report.frontMan, "mesh_orchestrator");
  assert.equal(report.nodes.length, 4);
  assert.equal(report.edges.length, 3);
});

test("adversarial inputs: null manifest, shared hosts, string max_steps, missing consent, and dangling edges all FAIL", () => {
  const nullReport = auditOpenAgenticSite("https://bad.example/agent-manifest.json", null, null);
  assert.equal(nullReport.conformant, false);

  const report = auditOpenAgenticSite(
    "https://unsafe.example/agent-manifest.json",
    {
      spec_profile: "wrong/0.1",
      brand: "Unsafe Site",
      networks: [{ name: "n", front_man: "f", hocon: "./n.json" }],
      allowed_peers: ["https://raw.githubusercontent.com"],
      peer_policy: { mode: "allowlist", require_explicit_consent: false, forward_credentials: true },
    },
    {
      max_steps: "10",
      tools: [{ name: "f", instructions: "ok", function: { description: "ok" }, tools: ["ghost_node"] }],
    }
  );
  assert.equal(report.conformant, false);
  assert.equal(report.checks.find((c) => c.id === "spec-profile")?.status, "FAIL");
  assert.equal(report.checks.find((c) => c.id === "peer-policy-boundary")?.status, "FAIL");
  assert.equal(report.checks.find((c) => c.id === "bounded-max-steps")?.status, "FAIL");
  assert.equal(report.checks.find((c) => c.id === "graph-integrity")?.status, "FAIL");
});

test("runtime allowlist enforces origin isolation and transit router uses word boundaries (policy != IC)", () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL("../public/agent-manifest.json", import.meta.url), "utf8")
  );
  assert.equal(
    isOriginAllowedByManifest("https://oppo2357.github.io/peer.json", "https://oppo2357.github.io/agent-manifest.json", manifest).allowed,
    true
  );
  assert.equal(
    isOriginAllowedByManifest("https://evil.example/peer.json", "https://oppo2357.github.io/agent-manifest.json", manifest).allowed,
    false
  );

  // "policy" contains "ic" substring — must NOT falsely trigger IC card branch!
  const res = runDeterministicPeerTransit("Check public transit policy from Kyoto Station to Arashiyama");
  assert.match(res.summary, /JR Sagano Line/);
  assert.ok(res.steps.every((s) => s.credentialBytesForwarded === 0));
});
