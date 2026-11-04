param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("preflight", "apply", "postcheck", "canary")]
  [string]$Step,

  [Parameter(Mandatory = $true)]
  [string]$ExpectedSha,

  [string]$ConfirmProject = "",

  [switch]$VerifyOnly
)

# Runs one release step against the linked Vanta production database.
# The database password is read as hidden input and passed to a postgres:17
# container through the environment, never on a command line.

$ErrorActionPreference = "Stop"
$projectRef = "puwjpnmlfwaxtrjtxxsj"
$releaseFiles = [ordered]@{
  "supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql" = "f0221941502f90c1c565a8664b65d49edb1ab54b"
  "supabase/migrations/20261104173739_revoke_browser_consume_enrollment_invitation.sql" = "eeed0cdd8b930d35da9fdfba057c6985f5dacb6f"
  "supabase/migrations/20261104173740_protect_team_owner_coach_id.sql" = "8735bc1b96fb9de0d844c53d4e57032d68fb923c"
}

$repo = (git rev-parse --show-toplevel).Trim()
Set-Location $repo

$head = (git rev-parse HEAD).Trim()
if ($head -ne $ExpectedSha) { throw "STOP: HEAD $head is not the frozen release SHA $ExpectedSha" }
$dirty = git status --porcelain --untracked-files=no
if ($dirty) { throw "STOP: tracked files are modified" }

foreach ($path in $releaseFiles.Keys) {
  $blob = (git hash-object $path).Trim()
  if ($blob -ne $releaseFiles[$path]) { throw "STOP: $path does not match the approved blob" }
}

$linkedRef = (Get-Content -Raw "supabase/.temp/project-ref").Trim()
if ($linkedRef -ne $projectRef) { throw "STOP: linked project is not $projectRef" }

$poolerUrl = (Get-Content -Raw "supabase/.temp/pooler-url").Trim()
$match = [regex]::Match($poolerUrl, '^postgres(ql)?://(?<user>[^:@/]+)@(?<host>[^:/]+):(?<port>\d+)/(?<db>[A-Za-z0-9_]+)$')
if (-not $match.Success) { throw "STOP: pooler URL is not in the expected password-free form" }
if ($match.Groups["user"].Value -ne "postgres.$projectRef") { throw "STOP: pooler user is not scoped to $projectRef" }
if ($match.Groups["host"].Value -notlike "*.pooler.supabase.com") { throw "STOP: pooler host is not a Supabase pooler" }
if ($match.Groups["port"].Value -ne "5432") { throw "STOP: use the session pooler on port 5432" }

if ($Step -eq "apply" -and $ConfirmProject -ne $projectRef) {
  throw "STOP: apply requires -ConfirmProject $projectRef"
}

"RELEASE_SHA=$head PROJECT=$projectRef STEP=$Step FILES_VERIFIED=3"
if ($VerifyOnly) { return }

$secure = Read-Host -AsSecureString "Database password for $projectRef"
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  $env:PGHOST = $match.Groups["host"].Value
  $env:PGPORT = $match.Groups["port"].Value
  $env:PGUSER = $match.Groups["user"].Value
  $env:PGDATABASE = $match.Groups["db"].Value
  $env:PGSSLMODE = "require"
  $env:PGAPPNAME = "vanta-role-lock-$Step"

  docker run --rm -i `
    -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE -e PGSSLMODE -e PGAPPNAME `
    -v "${repo}:/release:ro" -w /release/scripts/security `
    postgres:17 psql -X -v ON_ERROR_STOP=1 -f "production-$Step.sql"
  $code = $LASTEXITCODE
}
finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  foreach ($name in "PGPASSWORD", "PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGSSLMODE", "PGAPPNAME") {
    Remove-Item "Env:$name" -ErrorAction SilentlyContinue
  }
}

if ($code -ne 0) { throw "STOP: $Step exited $code. Do not retry until the output is reviewed." }
"STEP_COMPLETE=$Step"
