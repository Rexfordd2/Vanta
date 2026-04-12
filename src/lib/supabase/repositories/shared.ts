export function assertSupabaseResult<T>(
  data: T,
  error: Error | null,
  context: string
): T {
  if (error) {
    throw new Error(`${context}: ${error.message}`);
  }

  return data;
}

export function assertSupabaseSingleResult<T>(
  data: T | null,
  error: Error | null,
  context: string
): T {
  if (error) {
    throw new Error(`${context}: ${error.message}`);
  }

  if (data === null) {
    throw new Error(`${context}: no row returned`);
  }

  return data;
}
