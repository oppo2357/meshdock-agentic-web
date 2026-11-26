import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { auditOpenAgenticSite, runDeterministicPeerTransit } from "../src/lib/conformance.ts";

test("MeshDock public agent-manifest.json & network graph score 100% MVP Profile 0.3 conformance", () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL("../public/agent-manifest.json", import.meta.url), "utf8")
  );
  const net = JSON.parse(
    fs.readFileSync(new URL("../public/meshdock_verifier.network.json", import.meta.url), "utf8")
  );
  const report = auditOpenAgenticSite("./agent-manifest.json", manifest, net);
  assert.equal(report.score, 100);
  assert.equal(report.passed, 10);
  assert.equal(report.frontMan, "mesh_orchestrator");
  assert.equal(report.nodes.length, 4);
  assert.equal(report.edges.length, 3);
});

test("auditOpenAgenticSite flags wildcard allowed_peers as FAIL (trust boundary)", () => {
  const report = auditOpenAgenticSite(
    "https://unsafe.example/agent-manifest.json",
    {
      brand: "Unsafe Site",
      networks: [{ name: "n", front_man: "f", hocon: "./n.json" }],
      allowed_peers: ["*"],
      peer_policy: { mode: "open" },
    },
    { max_steps: 99, tools: [{ name: "f" }] }
  );
  const peerCheck = report.checks.find((c) => c.id === "peer-policy-boundary");
  const stepsCheck = report.checks.find((c) => c.id === "bounded-max-steps");
  assert.equal(peerCheck?.status, "FAIL");
  assert.equal(stepsCheck?.status, "FAIL");
});

test("peer transit runner returns grounded route with 0 credential bytes forwarded", () => {
  const res = runDeterministicPeerTransit("Step-free route from Kyoto Station to Arashiyama");
  assert.match(res.summary, /JR Sagano Line/);
  assert.ok(res.steps.every((s) => s.credentialBytesForwarded === 0));
});
