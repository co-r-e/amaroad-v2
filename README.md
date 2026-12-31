# Amaroad2

Amaroad2 is a local presentation app for 16:9 decks. Write slides in JSON with your coding agent, preview changes in the browser, present in a separate window and export a PDF. Files stay on your computer. Amaroad2 requires no account or AI API key.

## Quick start

Use Node.js 24 or later and pnpm. From the repository root, run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed in the terminal, usually [http://localhost:3851/](http://localhost:3851/). Select **New deck**, enter a title and choose a background. To start with a two-slide example, save the [animated diagram](skills/amaroad2/references/format.md#animated-diagram) as `decks/orbit/deck.json`. Stop the server with Ctrl+C.

After installation, playback, presentation and PDF export work offline. Your coding agent may have its own network requirements. Presentation, PDF export and visual checks look for Chrome, Playwright Chromium and Edge in that order. If needed, install Chromium once with `pnpm exec playwright install chromium`.

## Language and appearance

Select the **Language** icon beside **Appearance** in the library header or at the bottom left of the player. Choose English or Japanese. On first use, a Japanese browser starts in Japanese. Other browsers start in English. Your choice is saved in the browser and shared across tabs on the same origin. Guests can choose their own language in the shared viewer.

Changing the interface language preserves your slide, step, slide content and speaker notes. The CLI and repository documentation use English.

**Appearance** offers Light, Dark and System. System follows your operating system by default. This preference affects the workspace. Slide backgrounds, projected colors and PDF colors stay as authored.

## Work with a coding agent

Open the repository in Codex or Claude Code. Both can discover the [Amaroad2 skill](skills/amaroad2/SKILL.md). Give other agents the path directly. For an existing deck, choose **… → Copy AI instructions** to copy its ID, editing instructions and verification commands.

> Read skills/amaroad2/SKILL.md and create five slides about the urban water cycle. Reuse a circle for a raindrop as the view moves from the city to one house. Preview every slide and export a PDF.

Each deck has its own directory under `decks/`. Save slides in `deck.json` and local media in `assets/`. The server watches for edits. If a file is incomplete, the player keeps the last working version. While presenting, both windows use a snapshot of the deck and its referenced assets.

The [format guide](skills/amaroad2/references/format.md) and [JSON Schema](skills/amaroad2/references/deck.schema.json) cover the available fields. Reuse a layer ID across slides to animate position, size and rotation. Add [steps](skills/amaroad2/references/format.md#steps) to reveal parts of a slide. Set [camera stops](skills/amaroad2/references/format.md#camera-animation) in a shared GLB to move through a scene in either direction. [Motion assets](skills/amaroad2/references/format.md#motion-assets) run only when the app recognizes their exact contents. Posters provide a fallback. The player respects the system preference for reduced motion.

## Play and present

- **Thumbnails** appear below decks with at least two slides. Scroll or use the mouse wheel, then click a thumbnail to go to its first step. The strip follows the current slide. Drag its top edge to resize, double-click the handle to reset, or use the filmstrip icon to collapse it. The browser remembers the height and visibility.
- **All slides** opens near the current slide. Search by slide number or text. Clear the search to return to the current slide. The overview and thumbnails show the final step of each slide.
- **Present** opens a separate fullscreen window at the current slide and step. Navigate from either window. Select **End show** or press Esc in the presentation window to finish. The dedicated window uses a temporary browser profile. If fullscreen fails, use **Open presentation window** and enter fullscreen manually. Display dimensions and reserved screen areas may leave black margins.
- **PDF** downloads one 16:9 page per slide at its final step. Text stays selectable. Videos and 3D scenes use their posters. For a 3D object without a poster, the renderer captures the starting pose.

The filmstrip stays available in ordinary browser fullscreen. Press **F** for a slide-only view. Select text with the mouse and copy with Cmd+C or Ctrl+C. Clicking the slide leaves the page in place. Use the controls, keys or a horizontal swipe to navigate.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| ← / → or Page Up / Page Down | Move one step. Crossing a slide boundary lands on the previous final step or next first step. |
| Space or Enter | Advance one step |
| Shift + ← / → | Jump to the first step of the adjacent slide |
| A | Reveal the entire current slide |
| Home / End | Go to the first slide or the final step of the last slide |
| G, number, Enter | Go to a slide by number. Full-width digits also work. |
| O | Open all slides |
| Cmd+K / Ctrl+K | Search the library or open slide search |
| Cmd+O / Ctrl+O | Return to the library |
| ← / → or Home / End on a thumbnail | Move focus, then press Enter or Space to open |
| ↑ / ↓ on the resize handle | Resize the strip. Enter resets the height. |
| F | Toggle fullscreen |
| P | Start or end the presentation from the player |
| Esc | Close a dialog or panel, exit fullscreen, end a presentation or return to the library |
| ? | Show keyboard shortcuts |

A URL ending in `#/orbit/3/2` opens slide 3, step 2. Both numbers start at 1. Omitting the step opens the first step.

### Speaker notes

Choose **… → Add speaker note** beside the deck title to create the first note. **Speaker notes** appears once a deck has notes. The panel follows the current slide and step. Use **+** to add another note, the pencil to edit it, and the trash icon to delete it. Press Esc to close the panel.

Select text and choose **Link** (Cmd+K or Ctrl+K), or paste a URL over a selection. Place the cursor in a link to edit or remove it. Review the preview and select **Save** (Cmd+S or Ctrl+S). Saved links open in a new tab.

[Speaker notes](skills/amaroad2/references/format.md#speaker-notes) are optional and local to the presenter. They stay out of the projection, shared viewer, PDF, previews and copies.

### Share a snapshot

Sharing requires internet access and `cloudflared` on your PATH. On macOS you can install it with `brew install cloudflared`.

1. Select **Share** in the player or **… → Share** in the library. Select **Start sharing** to start a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) to a dedicated viewer.
2. The link may take a few minutes to become available. Leave the dialog open to copy it automatically, or return to **Sharing → Copy link** later.
3. Select **Sharing → Stop sharing** or stop the server to revoke the link. Closing the tab keeps sharing active. Guests may retain content they already loaded.

**Anyone with the link can view and retrieve the snapshot and its referenced assets.** Guests navigate independently. The viewer exposes only the selected deck and its required assets. Editing, projection, PDF export, unused files and other decks stay local. Share one deck at a time. To share later changes, stop sharing and send a new link.

## CLI

| Command | Purpose |
| --- | --- |
| `pnpm am list --json` | List deck IDs, titles, slide counts and paths |
| `pnpm am create demo --title "My deck"` | Create a title slide. Add `--from <id>` to copy an existing deck. |
| `pnpm am open demo --slide 1` | Open the running app in the default browser. Set `--port` if needed. |
| `pnpm am preview demo --all` | Write final slide images to `exports/demo/`. Use `--slide 1` for one slide. |
| `pnpm am preview demo --slide 3 --step 2` | Save `003-2.png`. The same step selection works with `open` and `poster`. |
| `pnpm am check demo --strict` | Check the schema, assets, intermediate posters, notes, text overflow and overlap. Fail on warnings. |
| `pnpm am check demo --live` | Render 3D scenes and check motion step counts |
| `pnpm am rehearse demo` | Play each step and measure frame intervals and video readiness |
| `pnpm am poster demo --slide 1` | Capture a 3D background without text |
| `pnpm am optimize demo --to demo-light` | Copy referenced assets, deduplicate files and generate missing 3D posters |
| `pnpm am export demo --pdf` | Save `exports/demo.pdf` or specify a file with `--out` |
| `pnpm am trash` / `pnpm am restore <key>` | List or restore archived decks |

Only `open` requires an already running server. `open --json` returns the URL without opening a browser. `pnpm am check --json` returns one report containing `decks` and `issues`. The exit code is 1 if a deck cannot be checked. With `--strict`, warnings also cause exit code 1.

Each completed output file replaces the previous file at its path. Set `AMAROAD_DECKS` to change the library location and `AMAROAD_CHROME` to choose a browser executable. The trash lives in `.trash/` inside the library. Back up the entire deck folder. Git ignores the default library, exports and local state.

## Development

- `pnpm build` runs type checking and a production build. `pnpm preview` serves the build with the local API. File operations and PDF export require that API.
- `pnpm test` runs unit tests. `pnpm test:e2e` uses temporary decks and headless browsers to check both languages, playback, notes, projection, PDFs and local sharing. Set `AMAROAD_TEST_DISPLAY=1` to exercise a real presentation window.
- Normal tests keep sharing on loopback. `AMAROAD_TEST_TUNNEL=1 pnpm exec node tests/share.ts` temporarily publishes a disposable two-slide fixture and checks that the link stops working.
- `pnpm test:scale` exercises 1,000 slides, random access, JavaScript heap usage, cancellation and PDF export. Heap figures exclude GPU, video and other browser memory. `pnpm test:mixed` checks 500 slides with a mix of 2D and 3D content.
- `pnpm format:check` checks code formatting. After a format change, regenerate the schema with `node cli/am.ts schema > skills/amaroad2/references/deck.schema.json` and update the format guide.

The renderer lives in `app/engine/`, the local API in `server/`, validation in `shared/schema.ts` and agent commands in `cli/`. Three.js loads on demand and uses WebGPU or WebGL 2. The Saturn scene uses a worker, WebAssembly and WebGL 2. The compiled module is included. To rebuild after changing `native/saturn.cpp`, install Clang with wasm32 support and `wasm-ld`, then run `pnpm native`. Override the tools with `CXX` and `WASM_LD`. The illustrative ring model uses [NASA’s Saturn facts](https://science.nasa.gov/saturn/facts/) for the ring structure and width of the Cassini Division.
