# Choosing a visual approach

Start with the source material and decide where the audience should look. Keep background, type and color roles consistent. Vary the framing, order and comparison method when the explanation benefits.

| Message | Technique | What to check |
| --- | --- | --- |
| Assumptions or caveats | Static text | Keep the heading, reason and conclusion together. Pause movement while the audience reads. |
| A key phrase or figure | Kinetic typography | Keep text selectable. Vary size and timing. Keep units, baseline and status visible beside the number. |
| Parts of an object | Assembly, disassembly or cutaway | Match parts to labels. Use a second angle to show the assembled result. |
| Whole and detail | Zoom | Establish the whole, identify the target by color or position, then move closer. Check that the audience can locate it on return. |
| Workload or staffing | A countable comparison or process simulation | Use the same number of symbols. Change their grouping or path. Label hypothetical comparisons. |
| Reach of a decision | 2D relationship diagram | Repeat the structure and change color from the origin outward. Compare bar lengths only for compatible units. |
| Actions and outputs | On-screen demo | Move toward the screen. Show input, processing and output in order. Label prototypes and fictional data. Keep the final screen visible as the view pulls back. |
| Change over time | Timeline or stepped reveal | Hold dates and stages steady. Highlight changes and keep the comparison visible at the end. |
| A bottleneck | Physical simulation | Show progress, delay and buildup. Explain the cause directly. Clarify when speed and quantity are illustrative. |
| Two alternatives | Side-by-side comparison | Use equal scales and then focus on one option. Preserve the shared assumptions. |

## Across slides

1. Record the claim, the change worth seeing and the information that must remain at rest. Use static text or a diagram when motion adds little.
2. Keep the subject’s shape and color. Reuse `layer.id` in 2D or `world.src` with different values of `time` in 3D. Check the units in the [format guide](format.md).
3. In a longer demo, establish the subject first and show the outcome later. Check that departing text clears the next diagram.
4. Review the overview for repetition in illustrations and copy. Leave time to read. Choose the mix of stills, diagrams and demos according to the story.

## Example sequence

Orbit an assembly to reveal its parts, then compare how two groups handle the same ten tasks. Pause on a short statement before showing the reach of a decision. Follow with an on-screen prototype, a bottleneck simulation and a side-by-side comparison. Move closer to show how one choice affects a single person.

Package 3D geometry, paths and animation in a self-contained GLB. Precompute physics with a fixed time step so the same timestamp produces the same pose in both directions. Use selectable layers for text and chart values.
