# Amaroad2

- Use the [Amaroad2 skill](skills/amaroad2/SKILL.md) to create, edit or export presentations. Keep each deck and its assets in `decks/<id>/`. Deck authoring does not require application changes.
- Add speaker notes only when explicitly requested and only for the requested scope. Do not add scripts or presenter cues during routine authoring, expansion, duplication or PDF export. Preserve existing notes during unrelated edits.
- Run commands with pnpm from the repository root. Reuse a running `pnpm dev` server to avoid duplicate instances.
- Verify app changes with `pnpm build` and `pnpm test`. Run `pnpm test:e2e` for display or projection changes and `pnpm test:scale` for changes affecting rendering load.
- When changing the deck format, run `node cli/am.ts schema > skills/amaroad2/references/deck.schema.json` and update the format guide. Maintain compatibility with existing local decks.
