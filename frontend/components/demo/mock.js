// Mock mode (NEXT_PUBLIC_DEMO_MOCK=1) lets you review the UI without AWS or Atlas.
export const MOCK = process.env.NEXT_PUBLIC_DEMO_MOCK === "1";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DESCRIPTION =
  "A white delivery van has hit the rear of a stopped sedan on a wet road. The sedan's rear bumper is crushed and the boot lid is misaligned. There is debris on the carriageway and no visible injuries.";

export async function mockDescribe(onChunk) {
  for (const w of DESCRIPTION.split(" ")) {
    await sleep(45);
    onChunk(w + " ");
  }
}

export async function mockAgent() {
  await sleep(2600);
  return {
    date: new Date().toISOString(),
    description:
      "Rear-end collision on a wet road: a delivery van struck a stationary sedan. Rear bumper and boot lid damaged; no injuries visible.",
    recommendation: [
      "Confirm the policy includes collision cover and check the excess.",
      "Request the driver statement and any dash-cam footage.",
      "Arrange a repair estimate for the rear bumper and boot assembly.",
      "Flag adverse weather as a contributing factor in the file notes.",
    ],
    claim_handler: "Mark Scout",
    trace: {
      mock: true,
      total_ms: 2580,
      retrieval: {
        score: 0.8312,
        k: 1,
        text: "Collision claims: where a third party is at fault, verify cover, record the excess and request supporting evidence before authorising repairs. Adverse weather should be noted but does not by itself void cover.",
      },
      steps: [
        { kind: "tool_call", name: "get_policy", args: { policy_id: "POL-2001" }, at_ms: 420 },
        { kind: "tool_result", name: "get_policy", content: "ACTIVE · PAP-2024-PLUS · CO · policyActive=true", at_ms: 700 },
        { kind: "tool_call", name: "fetch_guidelines", args: { product_code: "PAP-2024-PLUS", state: "CO" }, at_ms: 910 },
        { kind: "tool_result", name: "fetch_guidelines", content: "Best matches: PAP-2024-COLL-02 (0.83)", at_ms: 1210 },
        { kind: "tool_call", name: "create_claim", args: { loss_type: "REAR_END_COLLISION", coverage_type: "COLLISION", handler_id: "H-014" }, at_ms: 1980 },
        { kind: "tool_result", name: "create_claim", content: "CLM-2026-0001 / ASM-0001 · UNDER_REVIEW", at_ms: 2580 },
      ],
    },
  };
}
