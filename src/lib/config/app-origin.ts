export type AppOriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; message: string };

const LABEL_PREFIX_PATTERN = /^(site url|app url)\s*:/i;

export function validateAppOrigin(rawValue: string | null | undefined): AppOriginValidationResult {
  if (rawValue == null || rawValue.length === 0) {
    return { ok: false, message: "is missing" };
  }

  if (rawValue !== rawValue.trim()) {
    return {
      ok: false,
      message: "must not include leading or trailing whitespace",
    };
  }

  if (rawValue.includes("\n") || rawValue.includes("\r")) {
    return {
      ok: false,
      message: "must be a single-line URL",
    };
  }

  if (LABEL_PREFIX_PATTERN.test(rawValue)) {
    return {
      ok: false,
      message: 'must be a bare URL and must not include labels like "Site URL:"',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawValue);
  } catch {
    return {
      ok: false,
      message: "must be a valid URL",
    };
  }

  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return {
      ok: false,
      message: "must be an origin only (scheme + host, no path/query/hash)",
    };
  }

  return {
    ok: true,
    origin: `${parsed.protocol}//${parsed.host}`,
  };
}

export function getConfiguredAppOrigin(rawValue: string | null | undefined): string | null {
  const validated = validateAppOrigin(rawValue);
  return validated.ok ? validated.origin : null;
}
