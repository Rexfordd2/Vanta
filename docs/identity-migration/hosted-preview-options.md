# Hosted preview options

Checked 3 Nov 2026. Neither option was created. Vanta production `puwjpnmlfwaxtrjtxxsj` and Gamespeed.v1 are both active in the Velox Free organization. The Free plan allows two active projects for an owner, across all organizations where that person is an Owner or Admin.

## A. Supabase preview branch of Vanta

Supabase documents that branching is not included on the Free plan. A preview branch is a separate Auth, database, and Storage environment. Supabase states that a standard preview branch does not automatically copy production data. Branch compute starts at $0.01344 per hour and is not covered by the $10 compute credit or the spend cap. Enabling it requires the Velox organization to be on Pro, from $25 per month, and that plan applies to every project in Velox, including Gamespeed.v1.

Clerk Development third-party auth can be configured on a branch the same way as local `config.toml`: issuer `outgoing-mite-62.clerk.accounts.dev`. A Vercel preview can point at the branch URL and anon key. Nothing in this repository auto-deploys that branch to production.

This is not the lowest-cost isolated option because it changes the billing plan of the organization that holds production.

## B. New project in a separate Free organization

A new Free organization is $0 per month and is billed separately from Velox. A new project there has its own Auth, database, and Storage, starts empty, and can be seeded with the synthetic identities in `scripts/identity/run-local-clerk-acceptance.mjs`. It does not copy Vanta production rows. The same Clerk Development issuer can be registered as a third-party provider. A Vercel preview environment can use that project's URL and publishable key while production keeps its own environment.

The blocker is the owner's free-project quota. Two active free projects already exist. A third active free project is outside the documented allowance unless an existing free project is paused. Pausing Gamespeed.v1 or Vanta is not approved. Creating the organization or the project was not done.

## Preference

Option B is the lowest cost that can host genuine tests without real athlete data, but only after the owner confirms a free project slot that does not pause another application. Option A is the faster branch of the existing project, and it is the more expensive one because it puts the whole Velox organization on Pro. Neither is approved to create.
