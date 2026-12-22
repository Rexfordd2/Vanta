# Claude Code skills for this repo

Claude Code loads these project skills automatically when it works in this repo. They help it design better-looking pages and check them in a real browser. They add no packages, no hooks and no background network calls.

**The repo's own rules come first.** Vanta's design system is written up in `docs/VANTA_UI_2_SYSTEM.md`, and its primitives live in `src/components/ui/`. Read those before design work, and treat what a skill suggests as advice within them. When you decide to restyle Vanta, update that document first so the skills and the code follow the new direction.

## What is here

| Skill | Source | What it does |
| --- | --- | --- |
| `design-taste-frontend` | Taste Skill 2.6.0, compact release ZIP from github.com/Leonxlnx/taste-skill (SHA-256 `9b7262eb51a2d6c08e924ccf037743f3dc72870dd9405ddf4d73c56a29e67c02`), MIT | Art direction and anti-generic design rules for pages and dashboards, plus local Node scripts for style picks and a responsive browser check |
| `emil-design-eng`, `animate`, `animation-performance`, `animation-vocabulary`, `apple-design`, `break-ui`, `choreograph`, `find-animation-opportunities`, `fix-layout-shift`, `gestures`, `improve-animations`, `interrupt-ui`, `learn-taste`, `mobile-native`, `pick-ui-library`, `prototype`, `remove-animations`, `review-animations`, `ui-research` | github.com/emilkowalski/skills at `82d613b`, MIT | Design-engineering guidance: motion, interaction, layout shift, worst-case data, mobile feel. Markdown only |
| `playwright-cli` | The skill that ships inside `playwright-core` 1.60.0 (the version this repo already pins), Apache-2.0 | Lets Claude open the running site, take snapshots and screenshots, and fix what looks off |

Each folder keeps its upstream `LICENSE`.

## Local changes to upstream files

- `playwright-cli/SKILL.md`: `allowed-tools` narrowed from any `npx`/`npm` command to Playwright commands only, and the Installation section rewritten to use the repo's pinned Playwright (`npx playwright cli ...`) in place of a global install.

## Left out on purpose

- **Full Taste Skill kit** (122 MB, 3,500 files): its Claude Stop hook runs a browser check automatically for up to 10 minutes, and some scripts fetch from outside hosts. The compact release above has neither.
- **Emil's `write-swift`, `animate-expo`, `ask-sonner`, `ask-emil`**: Swift, React Native and a toast library this repo doesn't use, and a router over skills that aren't installed.
- **Impeccable** (pbakaus/impeccable): its installer adds an edit hook that runs outside approval, the skill downloads an engine binary into `~/.impeccable/bin`, runs a daily update check and, unless turned off, sends anonymous design-choice telemetry. Install it per machine if you want it: `/plugin marketplace add pbakaus/impeccable` in Claude Code, and set `IMPECCABLE_OFFLINE=1` to block its network calls.
- **Figma MCP**: needs your own Figma sign-in, so it isn't stored in the repo. Connect it per machine (see below).

## Using them

- Ask for design work as usual ("polish the results screen"). Claude picks the matching skill, or name one: `/emil-design-eng`, `/design-taste-frontend`, `/playwright-cli`.
- To look at a page: `npm run dev`, then have Claude run `npx playwright cli open http://localhost:3000`, `snapshot` and `screenshot`.
- Taste Skill's scripts need Node 22+ and Chrome or Edge for the browser check. Their output goes in `.taste-skill/` (git-ignored).

## Figma MCP (per machine)

Figma's hosted MCP server is `https://mcp.figma.com/mcp`. In Claude Code run:

```bash
claude mcp add --transport http figma https://mcp.figma.com/mcp
```

Then start a new Claude Code session, run `/mcp`, pick `figma`, choose **Authenticate** and allow access in the browser page that opens. Add `--scope user` to the command to have it in every project. Figma also offers a plugin that bundles the server with its own skills: `claude plugin install figma@claude-plugins-official`.

Once connected, paste a Figma frame link in a prompt and Claude can read that design. Nothing about Figma is stored in this repo.
