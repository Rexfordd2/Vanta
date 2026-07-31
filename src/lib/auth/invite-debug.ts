type InviteDebugValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | InviteDebugValue[]
  | { [key: string]: InviteDebugValue };

type InviteDebugPayload = Record<string, InviteDebugValue>;

const SENSITIVE_KEY =
  /(email|token|password|secret|cookie|rawToken|action_link)/i;

function redactPayload(payload: InviteDebugPayload): InviteDebugPayload {
  const out: InviteDebugPayload = {};
  for (const [key, value] of Object.entries(payload)) {
    if (SENSITIVE_KEY.test(key)) {
      out[key] =
        typeof value === "string" && value.length > 0 ? "[redacted]" : null;
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function logInviteDebug(
  stage: string,
  payload: InviteDebugPayload = {}
): void {
  try {
    console.info(
      "[invite-debug]",
      JSON.stringify({
        stage,
        ...redactPayload(payload),
      })
    );
  } catch {
    // Diagnostic logging must never break the invite flow.
  }
}
