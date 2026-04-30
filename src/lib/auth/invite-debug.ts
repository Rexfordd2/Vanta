type InviteDebugValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | InviteDebugValue[]
  | { [key: string]: InviteDebugValue };

type InviteDebugPayload = Record<string, InviteDebugValue>;

export function logInviteDebug(
  stage: string,
  payload: InviteDebugPayload = {}
): void {
  try {
    console.info(
      "[invite-debug]",
      JSON.stringify({
        stage,
        ...payload,
      })
    );
  } catch {
    // Diagnostic logging must never break the invite flow.
  }
}

