const previewUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

async function clerkFetch(path: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.clerk.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

export async function sessionToken(email: string): Promise<{ jwt: string; exp: number }> {
  const existing = await clerkFetch(`/v1/users?email_address=${encodeURIComponent(email)}&limit=1`);
  const user = Array.isArray(existing.body) ? existing.body[0] : existing.body?.data?.[0];
  if (!user?.id) throw new Error(`synthetic user lookup failed (${existing.status})`);
  const session = await clerkFetch("/v1/sessions", {
    method: "POST",
    body: JSON.stringify({ user_id: user.id }),
  });
  const minted = await clerkFetch(`/v1/sessions/${session.body?.id}/tokens`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  const jwt = minted.body?.jwt;
  if (!jwt) throw new Error(`session token was not minted (${minted.status})`);
  const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
  return { jwt, exp: Number(payload.exp) };
}

export async function rest(
  jwt: string,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${previewUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { unparsed: true };
  }
  return { status: response.status, body };
}

export async function storageStatus(path: string, jwt?: string): Promise<number> {
  const headers: Record<string, string> = { apikey: anonKey };
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  const response = await fetch(`${previewUrl}/storage/v1/object/authenticated/${path}`, { headers });
  return response.status;
}

export async function publicStorageStatus(bucket: string): Promise<number> {
  const response = await fetch(`${previewUrl}/storage/v1/object/public/${bucket}`);
  return response.status;
}

export async function shortLivedSignedUrl(objectPath: string): Promise<{ statusAfterExpiry: number }> {
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(previewUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const slash = objectPath.indexOf("/");
  const bucket = objectPath.slice(0, slash);
  const path = objectPath.slice(slash + 1);
  const signed = await client.storage.from(bucket).createSignedUrl(path, 2);
  if (!signed.data?.signedUrl) throw new Error("short-lived signed url was not minted");
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const response = await fetch(signed.data.signedUrl);
  return { statusAfterExpiry: response.status };
}
