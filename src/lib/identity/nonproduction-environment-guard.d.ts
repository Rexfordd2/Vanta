export const VANTA_PRODUCTION_SUPABASE_PROJECT_REF: string;

export type NonproductionViolation = {
  code:
    | "production_supabase_project"
    | "production_database"
    | "production_clerk_key"
    | "live_billing_credential"
    | "live_credential"
    | "production_athlete_record"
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

export function assertNonproductionEnvironment(
  env?: Record<string, string | undefined | null>,
  options?: {
    athleteRecords?: Array<Record<string, unknown>>;
    containsProductionAthleteRecords?: boolean;
  }
): void;
