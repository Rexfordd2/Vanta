export const VANTA_PRODUCTION_SUPABASE_PROJECT_REF: string;
export const DENIED_SUPABASE_PROJECT_REFS: readonly string[];
export const SIMULATED_CLERK_ISSUER_HOST: string;

export type NonproductionViolation = {
  code:
    | "production_supabase_project"
    | "production_database"
    | "production_clerk_key"
    | "live_billing_credential"
    | "live_credential"
    | "production_athlete_record"
    | "live_project_selected"
    | "preview_project_missing"
    | "preview_project_invalid"
    | "preview_url_mismatch"
    | "clerk_development_instance_missing"
    | "clerk_issuer_missing"
    | "clerk_issuer_not_development"
    | "copied_jwt_secret"
    | string;
  key: string;
};

export function collectNonproductionEnvironmentViolations(
  env?: Record<string, string | undefined | null>,
  options?: {
    athleteRecords?: Array<Record<string, unknown>>;
    containsProductionAthleteRecords?: boolean;
  }
): NonproductionViolation[];

export function collectClerkPreviewViolations(
  env?: Record<string, string | undefined | null>
): NonproductionViolation[];

export function assertClerkPreviewTarget(
  env?: Record<string, string | undefined | null>
): void;

export function clerkIssuerHost(value?: string | null): string;

export function isClerkDevelopmentHost(host: string): boolean;

export function assertNonproductionEnvironment(
  env?: Record<string, string | undefined | null>,
  options?: {
    athleteRecords?: Array<Record<string, unknown>>;
    containsProductionAthleteRecords?: boolean;
  }
): void;
