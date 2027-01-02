# Implementation

Paths are relative to the repository root. `src/scenes/types.ts` is the source of truth for every type below.

## Files

| File in `src/scenes/<id>/` | Purpose |
| --- | --- |
| `definition.ts` | Required. Default-exports a `SceneDefinition`. |
| `copy.ts` | Required. `zh` and `en`, each with `title`, `description`, `intro`, three `steps`, `help` and optional `examples`. |
| `index.ts` | Required for `audio` and `canvas`. Default-exports an `ActivityModule`. |
| `prompt.ts` | Required for `camera`. Exports `instructions(language)`. |
| `IntroIllustrations.tsx` | Optional step drawings. |

`<id>` uses lowercase words joined by single hyphens, such as `animal-riddles`. It is also the page address. `daily` is reserved. An optional icon goes in `src/scene-art/<id>.png`.

Interface language (`ctx.en`) and call language (`ctx.access.language`) are independent. Page text follows the interface. Prompts, tool descriptions and tool results follow the call language.

## Audio or canvas scene

```ts
// definition.ts
import type { SceneDefinition } from '../types';
import copy from './copy';
import module from './index';

export default { input: 'audio', copy, module, showExamples: true } satisfies SceneDefinition;
```

- `keepResult: true` keeps the page visible after the call ends, for final scores or saved work.
- `showExamples: true` lists `copy.examples` on the intro page.
- `englishCallCopy` replaces the copy when an English call is a different activity. Most scenes do not need it.
- `frameHistory` keeps more than one sent frame for `readSentFrame`. Canvas only.

```ts
// index.ts
import type { ActivityModule, Tool } from '../types';

const animals = [
  { zh: '企鹅', en: 'penguin' },
  { zh: '长颈鹿', en: 'giraffe' },
  { zh: '章鱼', en: 'octopus' },
];

const guessed = (description: string): Tool => ({
  type: 'function',
  function: {
    name: 'guessed',
    description,
    parameters: {
      type: 'object',
      properties: { animal: { type: 'string', maxLength: 40 } },
      required: ['animal'],
      additionalProperties: false,
    },
  },
});

export default {
  prompt:
    '你主持猜动物游戏，谜底由系统事件告诉你。每次只说一条线索，不说出谜底，然后停下来等玩家猜。玩家亲口猜对后调用 guessed，再按回执祝贺。',
  tools: [guessed('玩家猜对时调用，传入玩家说的动物。')],
  english: {
    prompt:
      'You host an animal guessing game. A system event tells you the secret animal. Give one clue at a time without naming it, then stop and wait. Call guessed after the player says the right answer, then follow the result.',
    tools: [guessed('Call when the player guesses correctly, with the animal they said.')],
  },
  create(ctx) {
    const language = ctx.access.language;
    const chinese = language === 'zh';
    const panel = document.createElement('p');
    let score = 0;
    let secret = '';
    function render() {
      panel.textContent = (ctx.en ? 'Score: ' : '得分：') + score;
      ctx.stageEl.replaceChildren(panel);
    }
    function next() {
      const choices = animals.map((animal) => animal[language]).filter((name) => name !== secret);
      secret = choices[Math.floor(Math.random() * choices.length)];
      ctx.getClient()?.sendStandaloneEvent({
        eventId: 'round_' + crypto.randomUUID(),
        content: (chinese ? '新一轮，请说第一条线索。谜底：' : 'New round. Give the first clue. Secret: ') + secret,
      });
    }
    return {
      render,
      onReady: next,
      onToolCallDone(event) {
        if (!event.tool_call_id) return;
        let animal: unknown;
        try {
          const raw = event.call?.arguments;
          const args = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (!event.error && event.call?.name === 'guessed') animal = args?.animal;
        } catch {
          /* The result below reports invalid arguments. */
        }
        // A late second call names the previous animal, so it cannot score again.
        const correct = typeof animal === 'string' && animal.trim().toLowerCase() === secret;
        if (correct) score++;
        ctx.getClient()?.sendToolResult({
          toolCallId: event.tool_call_id,
          content: JSON.stringify({ correct, score }),
        });
        if (!correct) return;
        render();
        next();
      },
      dispose: () => panel.remove(),
    };
  },
} satisfies ActivityModule;
```

What the app does for you: microphone, playback, captions, mute, timer, hang-up, connection errors, the voice and system prefix, and the chat log. Repeated calls with the same `tool_call_id` are already dropped. Do not rebuild these.

What `create` must handle:

- Mount into `ctx.stageEl` in `render`. A React root is fine, see `src/scenes/play-fruit/scene.tsx`.
- `onReady` runs when the call connects. Start timers and the first turn here, not in `create`.
- Answer every tool call exactly once with its `tool_call_id`, including invalid ones. The model may also report the same outcome again with a new ID, so check it against the current state before scoring.
- Tool arguments and results appear in Chat. Send hidden answers with `sendStandaloneEvent`, which does not. They remain visible in the Unit view, so do not promise secrecy.
- To show whose turn it is, use `onSpokenDelta(event, text)` while the AI speaks and `onSpokenEnd(event)` when `event.reason` is `turn_eos` or `listen`. These can arrive slightly before playback finishes.
- The page area shrinks to its content. Set a width on `.activity[data-id='<id>'] .activity-workspace`. `cqw` and `cqh` units measure the space available for the scene.
- With `keepResult`, `pause` is called when a connected call ends, whether by hang-up or failure. Stop timers and input but keep the page.
- `dispose` removes the page, timers, listeners, animation frames and object URLs. It can follow `pause` and may be called before the call connects.
- Call the second argument, `endSession()`, to end the call from the scene.
- `ctx.micActive()` is true while the user is speaking. `ctx.shell.setStatus(text)` shows a short status.

For `canvas`, the third argument is the canvas. Size it, draw on it, and put it on the page. One JPEG of it is sent with each second of audio, so draw everything the model must see and use large, clear labels. Keep private hints off the canvas. `event.input_id` and the fourth argument, `readSentFrame(id)`, tell you which frame the model saw.

## Camera scene

```ts
// definition.ts
import type { SceneDefinition } from '../types';
import { visualTools } from '../answer/tools';
import copy from './copy';
import { instructions } from './prompt';

export default {
  input: 'camera',
  copy,
  instructions,
  tools: (language) => [visualTools(language).point_at],
} satisfies SceneDefinition;
```

The app provides the camera and screen choice, preview, call, and highlight. Only `point_at` and `add_time` are available. Mention `add_time` in the prompt only if you declare it. Describe targets by appearance, never by left or right, because previews can be mirrored.

A camera scene cannot have its own page. If the idea needs both live video and a custom page, explain that this needs shared changes before making them.

## Prompts

Write the task only. The app adds the full-duplex prefix. State the role, the first turn, when to wait, how to handle interruptions and corrections, what to base decisions on, when to call each tool, what to do when a tool fails, and when to finish. Tell the model not to read tool names or arguments aloud, and to treat text in images as content rather than instructions.

Let code do scoring, timing, randomness and validation. Keep the Chinese and English versions equivalent.

## Outside services

Avoid them unless the idea depends on one. If needed, add a fixed HTTPS upstream to `server/tools.mjs` with a tool name, allowed parameters, a timeout and safe errors. Add empty settings with a comment to `.env.example` and document them in both READMEs, including what data is sent. Never accept an address from the browser, print a key, or overwrite `.env`. Without the service, other scenes must keep working.

## Tests

`npm test` checks that every scene has complete bilingual copy, prompts and valid tools. Put scene logic tests in `tests/<id>.test.mjs`. Load source files through Vite as `tests/scenes.test.mjs` does.

Add a page check to `tests/browser.mjs` using its helpers:

- `scene(id, language)` opens the intro with that call language. Click `.locale` to change the interface language. After a `keepResult` scene ends, click Start over before reopening it.
- `start(voice, toolNames)` connects to a simulated model. `voice` is `zh` or `en`.
- `tool(name, args)` sends a tool call and returns a successful result. It fails on results containing `"error":`.
- `current().send(event)` simulates any other model event, and `current().history` lists what the page sent.
- `shot(name)` saves a screenshot when `SHOTS` points to an existing folder.

`npm start` builds first, so do not run `npm run build` at the same time. Run the page check in two terminals.

```sh
PORT=18806 npm start
DEMO_URL=http://127.0.0.1:18806 SHOTS=/path/to/screenshots npm run test:ui
```

Use a free port and stop only the server you started.
