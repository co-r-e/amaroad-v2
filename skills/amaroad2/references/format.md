# Writing deck.json

Use a 1600 × 900 canvas with the origin at the top left. The player scales slides to the display and preserves the 16:9 aspect ratio. The stacking order is background color, images with `behind: true`, the 3D `world`, then ordinary layers. Within a group, later layers appear in front. Unknown properties fail validation. See the [JSON Schema](deck.schema.json) for exact types.

## Animated diagram

Save this JSON as `decks/orbit/deck.json`. The circle and heading move between slides, and the second slide introduces one additional sentence.

```json
{
  "$schema": "../../skills/amaroad2/references/deck.schema.json",
  "version": 1,
  "title": "Perspective",
  "duration": 950,
  "background": "#f3f0e8",
  "foreground": "#151517",
  "slides": [
    {
      "id": "intro",
      "layers": [
        { "type": "shape", "id": "disc", "shape": "ellipse", "fill": "#eb4d23", "x": 820, "y": 65, "w": 770, "h": 770 },
        { "type": "text", "id": "title", "text": "{{title}}", "x": 90, "y": 347, "w": 700, "size": 100, "weight": 650 }
      ]
    },
    {
      "id": "point",
      "layers": [
        { "type": "shape", "id": "disc", "shape": "ellipse", "fill": "#eb4d23", "x": 82, "y": 105, "w": 48, "h": 48 },
        { "type": "text", "id": "title", "text": "{{title}}", "x": 160, "y": 98, "w": 730, "size": 44, "weight": 650 },
        { "type": "text", "id": "thought", "text": "A change in scale\nturns a circle into a dot.", "x": 88, "y": 342, "w": 1424, "size": 99, "weight": 650, "leading": 1.45 }
      ]
    }
  ]
}
```

## Slides and layers

- Set `version` to 1. Use a `title` of 1–120 characters and at least one entry in `slides`. Every slide requires `layers`. An empty array works for a 3D-only scene.
- Give each slide a unique, stable `id` to preserve the active slide through insertions. The optional `name` provides a short label in the overview.
- `duration` sets the transition into the slide in milliseconds. The default is 800 and 0 cuts immediately. Reverse navigation uses the same interval. Each slide may override `background` and `duration`.
- Colors accept `#RGB`, `#RRGGBB` and `#RRGGBBAA`. Use shapes for translucent overlays or masks.
- Provide `x`, `y` and `w` on every layer. Only text may omit `h`. Optional values include `opacity` from 0 to 1, `rotate` in degrees around the center and `radius` for rounded corners.
- Layer IDs are unique within each slide. Keep the ID and type stable to animate shapes, unchanged text and images with the same source. Matching videos keep their playback position. New or changed content enters separately. Set `enter` to `fade`, `rise`, `zoom`, `left`, `right` or `none`, and use `delay` in milliseconds.

### Text

Specify `text` and `size`. Options include `font` (sans, serif, display or mono), `weight` (100–1000), `italic`, `align` (left, center or right), `tracking` in em, `leading` as a line-height multiplier and `color`. Use `\n` for a line break. The player expands `{{title}}`, `{{page}}` and `{{total}}` to the deck title, one-based slide number and slide count. HTML stays plain text.

For Japanese, start with 72–116 for headings, 32–44 for body text and 1.45–1.8 for line height. Check intended breaks and leave room for wrapping. Use consistent type across the deck. The default is sans. Display uses Bodoni Moda for Latin text and serif supports Japanese Mincho type.

### Shapes

Choose `rect` (default) or `ellipse` for `shape`. Use `fill`, `stroke` and `strokeWidth` for color and outline. A rectangle with `h: 2` makes a horizontal rule. Give chart bars stable IDs and change both height and top position to grow them from the baseline.

### Images and video

`src` is a path relative to the deck’s `assets/` directory, such as `images/coast.webp`. Avoid absolute paths, external URLs, leading dots, parent references, symlinks and URL-reserved characters.

- Supported images include JPEG, PNG, WebP, AVIF, GIF and self-contained SVG. Use SVG for complex diagrams. Place a photo or gradient behind a 3D scene with `"behind": true`.
- Video supports MP4 and WebM. Supply a `poster` for PDF export. Playback is muted and automatic. The default for `loop` is true. Reduced motion uses the poster.
- Choose `cover` (default), `contain` or `fill` for `fit`. Set `focusX` and `focusY` between 0 and 100. Supply `alt` where appropriate.

## Speaker notes

Create `speaker-notes.json` beside `deck.json` only when explicitly requested. Keep notes out of the slide text and the assets folder.

```json
[
  { "slideId": "review", "title": "Discussion", "text": "Which conditions differ?" },
  { "slideId": "review", "step": 2, "text": "Wait for answers, then compare the **dates**." }
]
```

- Match `slideId` to a slide’s `id`. Assign a unique ID if needed. The optional `step` starts at 1 when the slide opens. Omit it for a slide-wide note. The `title` is optional and `text` is required. Text accepts line breaks, `**emphasis**` and `[link text](https://example.com/)`. Links must use HTTP or HTTPS without embedded credentials. HTML appears as plain text.
- Select the pencil to edit a note. Select text, choose **Link** (Cmd+K or Ctrl+K), enter a URL and select **Apply**. Save the note. Place the cursor inside an existing link to edit or remove it. The editor writes to the same file. Preserve manual edits when regenerating slides.
- Run `pnpm am check <id> --strict` to verify IDs and steps. Open **Speaker notes** to check the side panel. Notes stay out of projections, shared links, PDFs and preview images. New, duplicated and optimized decks start without notes.

## Steps

Add `steps` to advance one point per keypress. This example opens with a heading and a centered instruction. Pressing the right arrow moves that instruction to the left and reveals the next one on the right. Another press advances to the next slide.

```json
{
  "id": "review",
  "layers": [
    { "type": "text", "id": "title", "text": "Check the totals", "x": 100, "y": 90, "w": 1400, "size": 62 },
    { "type": "text", "id": "first", "text": "Compare with the source", "x": 100, "y": 400, "w": 660, "size": 54, "align": "center" },
    { "type": "text", "id": "next", "text": "Explain any differences", "x": 840, "y": 400, "w": 660, "size": 54, "align": "center" }
  ],
  "steps": [
    { "layers": ["first"], "view": { "x": 444, "y": 0, "scale": 1.2 } },
    { "layers": ["next"], "duration": 680 }
  ]
}
```

- Use at least two entries. The first sets the opening state. Use `{}` to start with just the persistent layers. Each later step identifies what to reveal. Motion assets also allow steps driven only by the 3D scene. Omit `steps` to display everything at once.
- `layers` lists IDs that appear from this step onward. `onlyLayers` lists IDs visible only at this step. `nodes` lists GLB nodes to reveal in a camera scene. Use each layer ID once across both lists per slide, and each node name once. Unlisted elements stay visible in their original positions.
- To advance videos manually, give each clip a poster and set `loop` to false. Use a step such as `{"onlyLayers":["clip-01"],"duration":0}` for each clip. It starts at the beginning and stops on its last frame. Revisiting a step restarts the clip. The PDF and overview use the final step’s poster.
- `view` temporarily frames the revealed targets. Scale around the center, then add `x` to the right and `y` downward. Each view is absolute. Omit `view` and `poster` on the final step to restore the original layout.
- Step `duration` controls the transition from the previous step in milliseconds. Defaults are 470 for a reveal and 660 for a framing change. Use 0 for an instant switch. Transitions between slides use slide `duration` and layer `delay`.
- Give each 3D part a uniquely named parent node with an origin near the part. Avoid targeting both a parent and its descendant. Exclude the camera. Extra GLB clips named `build:<node-name>` can animate child nodes independently of the main camera in both directions. End each clip at its original pose.
- Set a separate `poster` for each intermediate 3D pose so the loading and presenter views show only the elements already revealed. Generate it with `pnpm am poster ocean --slide 3 --step 2 --out decks/ocean/assets/step-3-2.png`. Use `world.poster` for the final state.
- Use ← and → for steps, Shift with either arrow to jump to the adjacent slide, and A to reveal the full slide. `#/ocean/3/2` opens slide 3 at step 2. Omit the step to start at 1.
- The overview, PDF and PNGs without an explicit step show the final state. `{{page}}` and `{{total}}` count slides. A build sequence needs only one slide.

## 3D objects

Set `world` on a slide. Keep the same kind and model across slides for continuous motion. Generate posters without text and place selectable text layers above them.

```json
{
  "kind": "object",
  "model": "knot",
  "x": 1120, "y": 450, "scale": 730,
  "rx": 32, "ry": -15, "rz": 20,
  "spin": 4, "color": "#b7bdce",
  "roughness": 0.21, "metalness": 0.97
}
```

- Built-in models are `knot`, `torus`, `sphere` and `icosahedron`. For a custom model, use `src` with a self-contained GLB. Avoid external textures and compression that requires extra decoders.
- `x` and `y` locate the center. `scale` sets the longest side before rotation. Angles use degrees. `spin` sets Y-axis rotation in degrees per second. Color and material settings apply to built-in models. Check clearance from text throughout the rotation.
- Capture the starting pose with `pnpm am poster ocean --slide 2 --out decks/ocean/assets/pose-2.png` and add `"poster": "pose-2.png"` to the corresponding `world`. The library and overview prefer posters. Missing thumbnails render sequentially, so posters help with expensive scenes. Printing uses the poster or renders the starting pose.
- `{ "kind": "saturn", "position": 1, "poster": "saturn-1.webp" }` selects the built-in C++ scene. Position 0 shows the planet, 1 the rings and 2 the ice particles. Supply a matching poster. The compiled WebAssembly module is included.

### Camera animation

Package the camera and subject animation in one GLB. On consecutive slides, reuse `src` and change `time` to play each segment and stop. Here the camera travels from second 4 to second 5 of the clip in 1.57 seconds.

```json
[
  {
    "world": { "kind": "camera", "src": "journey.glb", "time": 4, "poster": "stop-05.webp" },
    "layers": []
  },
  {
    "duration": 1570,
    "world": { "kind": "camera", "src": "journey.glb", "time": 5, "poster": "stop-06.webp" },
    "layers": []
  }
]
```

- The renderer uses the first perspective camera in the default GLB scene and the first animation clip. The vertical field of view is framed at 16:9. Parent nodes and subjects share the camera’s timeline.
- `time` is in clip seconds. `duration` is in transition milliseconds. Reverse navigation retraces the path. A direct jump seeks to the requested time.
- For gentle motion at rest, set `idleTo` near `time`. For example, `"time": 1, "idleTo": 1.046` cycles through the interval and back in 12 seconds. Reduced motion and poster generation use the pose at `time`. Keep both values within the clip.
- New text and shapes appear in the latter half of a camera move. Adjust their entrance with `delay`. Reverse playback preserves timing relative to the interval.
- For lens changes, put pairs of seconds and vertical degrees in the camera **node’s** `extras.amaroadFov`, for example `[[0, 34], [1, 46], [2, 26]]`. Times must increase. Angles must be greater than 0 and less than 180. The engine interpolates focal length linearly and holds the endpoint angles outside the keyed interval. Omitting the field uses the GLB camera’s field of view.
- Run `pnpm am check ocean --live --strict` to render every stop. Rehearse with `pnpm am rehearse ocean` and test forward and reverse with arrow keys. Regenerate affected posters after changing the GLB or stop times.

### Motion assets

Existing decks with custom 3D programs can use `world.kind` set to `motion`. The app passes the scene number and step to a reviewed renderer. Prefer text, shapes and camera GLBs for new decks.

```json
{
  "world": { "kind": "motion", "src": "seminar.motion", "scene": 1, "poster": "pages/001.webp" },
  "steps": [
    { "poster": "steps/001-01.webp" },
    { "duration": 1526 }
  ],
  "layers": []
}
```

- `src` refers to a local `.motion` file. The app executes only registered bytes. Arbitrary HTML and scripts are unsupported. Review the rendering code and local dependencies before registering a trusted revision in the app. Decks cannot change the registry.
- `scene` starts at 1. The program controls timing and forward and reverse movement. Match the order of `steps` to its stops. Use `world.poster` for the final step and a required `step.poster` for each earlier step. Omit `steps` for a single pose. Reserve `nodes` for camera GLBs.
- The presenter view and fallback renderer use the current step’s poster. PDFs and thumbnails use the final state. For outlined lettering, overlay matching selectable text. Update posters and text layers when copy or placement changes.
- Check rendering with `pnpm am check seminar --live --strict` and intermediate states with `pnpm am preview seminar --slide 3 --step 2`.

## Validation and optimization

`pnpm am check ocean --live --strict` checks intermediate text placement, overflow, overlap and 3D node names. `pnpm am rehearse ocean` advances through all steps and records load errors and frame intervals. With `--slide 3`, it starts at the end of slide 2 and plays every step of slide 3. Treat these as headless measurements.

`pnpm am optimize ocean --to ocean-light` creates a separate deck, copies referenced assets, deduplicates identical files of the same format and generates missing 3D posters. Original resolutions stay intact. Added posters can increase the total size. Verify playback and PDF export before using the copy.
