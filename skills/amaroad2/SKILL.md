---
name: amaroad2
description: Create and edit local Amaroad2 presentations, preview and check animated 16:9 slides, and export PDFs. Use for deck.json changes, 2D and 3D motion, slide order, playback and projection.
---

# Amaroad2

Work from the project root where the package name is `amaroad2`. Keep slide content and motion in `decks/<id>/deck.json` and media in the adjacent `assets/` folder. All slides are landscape 16:9. Keep scripts and editing instructions off the slides. Write the presentation in the language the user requests.

## Speaker notes

- **Create notes only when explicitly requested.** Limit additions to the requested scope. Use the [speaker notes format](references/format.md#speaker-notes) in `decks/<id>/speaker-notes.json`. A request for training material or a detailed explanation does not imply a request for notes. Avoid unsolicited scripts, separate cue sheets and empty files.
- Preserve existing notes and corresponding slide IDs through edits and reordering. After editing notes, open the local side panel and verify the matching slides and steps in both directions. Keep notes out of projected content, shared decks, assets and PDFs.

## Select a deck

- Run `pnpm am list --json` to identify the target. Read the JSON and relevant assets before editing. Preserve unrelated slides and local changes.
- Create a deck with `pnpm am create ocean --title "Ocean currents"`. Use a short ID made of lowercase letters, digits, hyphens and underscores, starting with a letter or digit. To reuse an existing style, use `pnpm am create ocean --from <source-id> --title "Ocean currents"`. Adapt the cover, content and media.
- Consult the [format guide](references/format.md) and [schema](references/deck.schema.json). If installed locally, the grid, architecture, flux and saturn samples illustrate shape transitions, photo framing, object motion and continuous zoom.

## Plan the presentation

1. Define what the audience should understand on each slide. Use supplied sources and figures faithfully. Leave gaps visible when evidence is missing.
2. Reuse the same `layer.id` for the same subject across slides. Vary position, scale or rotation to interpolate in either direction. Fade changing text and avoid exposing gaps at the edges of moving photographs.
3. Keep ordinary copy in selectable text layers. Check contrast throughout the movement, especially for white text over a photo. Choose text, diagrams, video and 3D according to the subject.
4. Prepare assets before saving JSON. Keep external asset URLs and machine-specific paths out of decks. Upload, publish or send files only as requested.
5. For [camera animation](references/format.md#camera-animation), reference the same GLB on successive slides with `world.kind` set to `camera` and a different `time` for each stop. Check foreground occlusion and text readability at rest and in both directions.
6. Use [steps](references/format.md#steps) when the presenter should control the pace of a process or comparison. Make each step meaningful. Keep the heading and assumptions visible and reveal qualifications together with what they qualify. A section opener can stay on one step.

### Writing for work

- Compare each slide with its source. Preserve the claim, causal links, intended audience, assumptions and caveats. Supporting examples should reinforce the central point. Follow any clarification supplied by the user.
- Use short headings that identify the topic. State who does what and which criteria guide a decision. Keep details the speaker can supply concise.
- Use direct language about the work shown, including when explaining a camera move or a 3D scene. Avoid slogans, poetic language, inverted phrasing and stacked metaphors. Ask questions when participants need time to think.
- Label targets, estimates and actual results near the numbers. Include units and the basis for comparison. Align slide names and exported video chapter names with the headings.

### Backgrounds, typography and dividers

- Keep background brightness consistent across a deck. In a light deck, use scale, composition and accent colors for emphasis. Reserve a switch to dark for a pivotal moment. Avoid alternating light and dark just to mark sections.
- Keep both `id` and `src` stable when reusing a background image. Check that brightness stays steady during transitions and that text and diagram connectors remain legible.
- Prefer one typeface for headings, body and numbers. Use weight, size, color and space to establish hierarchy. Follow the dominant typeface of an existing deck.
- Start with the main heading. Omit secondary labels in the upper left and decorative bars beside headings or page numbers. Use rules to separate meaningful groups, such as table rows.
- Avoid accent strips or lines on a single edge of a card, label, note or quotation. Light the sides of 3D panels so that one edge does not read as a dark rule. Use surface color, type color, size and space for emphasis. Apply this when copying an existing style too.

### Diagrams and camera work

- Summarize each slide in a sentence. Use the [visual direction guide](references/direction.md) to prioritize reading, comparison, following steps or observing an operation. Review three adjacent slides for repetitive framing or motion.
- Identify the count, breakdown, relationship or procedure a diagram clarifies. Label each part next to its counterpart.
- Give the camera a specific task. For example, move closer to inspect one operation or pull back to show its place in the organization. Keep the subject recognizable by shape and color.
- Let type and space carry a statement or question when they suffice. Omit decorative movement. Clearly mark illustrative examples and hypothetical figures.

## Verify the result

- Run `pnpm am check ocean --strict`. For a whole library, inspect both `issues` and each deck’s `warnings` in `pnpm am check --json --strict`. Add `--live` for 3D. Regenerate posters after changes to models or camera stops.
- Run `pnpm am preview ocean --all` and inspect PNGs in `exports/ocean/`. For a large deck, inspect changed slides, their neighbors and representatives of each layout with `--slide 3` or similar. Look for collisions, awkward wraps, missing units, poor spacing and unwanted single-edge accents. Recheck after corrections.
- Watch meaningful transitions in progress, at rest and in reverse. Confirm that conclusions and comparison criteria survive direct navigation, reduced motion and PDF export. Keep important points visible at rest.
- Inspect intermediate states with `pnpm am preview ocean --slide 3 --step 2`. Run `pnpm am rehearse ocean --slide 3 --strict` for the transition and all steps on that slide. Check projection sync, stepping back to the previous completed slide and one final PDF page per slide.
- Reuse any running `pnpm dev` server. Open a URL such as `http://localhost:3851/#/ocean/1` on the actual port. Test arrow keys, reverse navigation and rapid input. An active presentation picks up file changes after it ends.
- When a PDF is requested, run `pnpm am export ocean --pdf`. Verify the page count and 16:9 dimensions of `exports/ocean.pdf`. Use `--out` to preserve an existing deliverable.
- Report the deck path, URL, checks performed and any conditions you could not verify on the target hardware.
