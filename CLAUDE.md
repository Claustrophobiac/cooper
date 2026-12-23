# Cooper

Electron browser that organizes pages into paths. See `docs/using-cooper.md` for behavior and `docs/development.md` for architecture and build steps.

## Scope

- Do what was asked. If you notice other work worth doing, however small, list it at the end and leave it alone.

## Testing

- After a change, run `npm run typecheck` and the tests for what you changed, once: `npx vitest run src/main/peek.test.ts`.
- Run the full suite (`npm test`) only before a release.
- Don't re-run passing tests, benchmark, or compare old and new unless asked or the task is performance work.
- For a risky change, such as a database migration or password storage, or a bug that's hard to reproduce, check as much as you need to.

## Visual work

- Before adding or changing app UI, read `DESIGN.md`. Use its text size and corner tokens instead of raw pixel values.
- For UI, motion and site changes, look at the rendered result, critique it and refine it before presenting it. Two rounds at most.

## Dev build

- Leave a running `npm run dev` alone. Ask before stopping or restarting it, even if a change needs a restart to show up.

## Git

- Leave finished changes uncommitted until the user has seen them and says to commit.
- Once approved, small changes go straight to `main`. Bigger or riskier work gets a short-lived branch, deleted after merging.
- For releases, use the skill in `.agents/skills/cooper-release/SKILL.md`. Pushing a `v*` tag triggers publishing, so only push one when asked to release.
