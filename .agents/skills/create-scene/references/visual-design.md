# Visual design

Look at the home page, one existing intro and one existing call before designing. Match their spacing, colors, corner radius and wording.

## Home card and intro

- Title: 4 to 6 Chinese characters or 2 to 3 English words, unique among scenes.
- Description: one sentence that lets someone picture the interaction, such as "The AI gives clues, you guess the animal." Write each language naturally instead of translating word for word.
- Intro: one line on the idea, then three steps covering how to start, how to interact, and where the result appears. Each step has a short title and a concrete action.
- Help and examples: phrases the user can say as written. Mention when work must be saved before leaving.

## During the call

The app owns the top bar, captions and bottom controls. Design only the area in between.

- Show the current state at a glance: whose turn it is, progress, and the result.
- Put the main content in one clear place. Do not repeat captions on the page.
- Import a stylesheet from the scene folder and start every selector with `.activity[data-id='<id>']`. Never restyle global buttons, video or fonts.
- Use relative sizes. The app supports desktop windows from 1024 × 720. Check long English text as well as Chinese.
- Buttons need visible focus and an accessible name. Do not rely on hover or color alone.
- Respect `prefers-reduced-motion` for large or repeated motion.
- Bundle fonts, scripts and images with the app. The page blocks external ones.

## Step drawings (optional)

`IntroIllustrations.tsx` default-exports a component that takes `{ index }` and returns an SVG `<g>` for 0, 1 and 2. The app already draws the circle and sets a 160 × 128 view and a dark purple outline. Use flat, light fills, tell one story across all three, and leave out text. See `src/scenes/answer/IntroIllustrations.tsx`.

## Icon (optional)

Save a 512 × 512 transparent PNG as `src/scene-art/<id>.png`. Look at the existing icons first and pass two or three as references if you can generate images. Prompt template:

> A single 3D icon for "[scene]": [main object] with [supporting object], clearly showing [action]. Rounded edges, frosted glass or soft resin, gentle highlights and contact shadow. A few colors from light blue, lavender, mint, cream and peach. Centered, generous margins, readable when small. Transparent square background, no frame, text or watermark.

Check that the background is really transparent. Use only assets that may be redistributed with the repository.
