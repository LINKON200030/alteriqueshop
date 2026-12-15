// Authentication for the shop's print agent.
//
// The agent is a machine, not a member of staff, so it does not use the staff
// password or a session cookie. It presents a bearer token instead, which can be
// rotated independently — revoking the agent must never sign the tills out.

const enc = new TextEncoder();

function sameString(a, b) {
  const ab = enc.encode(String(a));
  const bb = enc.encode(String(b));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export function agentTokenConfigured() {
  return Boolean(process.env.PRINT_AGENT_TOKEN);
}

// Returns null when authorised, or a Response to return to the caller.
export function checkAgent(req, NextResponse) {
  const expected = process.env.PRINT_AGENT_TOKEN;
  if (!expected) {
    return NextResponse.json({ error: "PRINT_AGENT_TOKEN is not set on the server" }, { status: 503 });
  }
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !sameString(token, expected)) {
    return NextResponse.json({ error: "Bad agent token" }, { status: 401 });
  }
  return null;
}
