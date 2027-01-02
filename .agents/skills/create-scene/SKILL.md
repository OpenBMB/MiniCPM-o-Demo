---
name: create-scene
description: Turn a plain-language idea into a new, playable real-time voice or vision scene in this MiniCPM-o 5.5 DuFlex examples repository, including its page, prompt, tools, intro, icon and checks. Use when the user wants to add a new scene, game, tutor or interactive demo here. Not for changing existing scenes, adding Daily Assistant tools, or configuring services.
---

# Create a scene

Read the repository [README](../../../README.md) first for setup and existing features. Check `git status` and leave other people's changes alone.

Talk to the user in their language and avoid technical jargon. They only need to describe what they want to do.

## Understand the idea

Restate the idea in one sentence: what the user does, how the AI responds, and what appears on screen. Give one concrete example, then start building. Stop after the plan only if the user asked for a plan.

You choose the name, icon, layout, technical approach and tests. Ask a question only when the answer would clearly change the experience, the cost, or where data is sent.

Keep promises honest. For example, "guess the animal by its sound" needs licensed recordings. Without them, have the AI describe the animal and say so.

## Build

1. Read [implementation](references/implementation.md) and [visual design](references/visual-design.md). Pick the closest scene and read its copy, prompt, page and tests.

   | Idea | Input | Start from |
   | --- | --- | --- |
   | Voice only, with a custom page | `audio` | the minimal example in the implementation guide |
   | The model watches something you draw | `canvas` | `src/scenes/play-fruit/` or `src/scenes/story/` |
   | The model looks at a live camera or screen and points at one thing | `camera` | `src/scenes/answer/` |

2. Create `src/scenes/<id>/`. The folder registers itself and appears on the home page after the built-in scenes. Do not edit the home page or a scene list.
3. Get one complete interaction working first. Then handle cancel, failure, hang-up and starting again.
4. Keep prompts, tools, state and styles inside the scene folder. Change shared code only when the scene cannot work without it, and then recheck every existing scene.

**Image generation is optional.** Without an icon the app shows a placeholder, and without drawings the intro shows step numbers. Never stop or ask the user for images. Mention any placeholder when you finish.

## Check

- Add tests for one successful interaction and one failure or interruption. Use simulated model events, not paid calls.
- Run `npm test`, `npm run test:ui` and a build as described in the implementation guide.
- Look at the page at 1024 × 720 and 1440 × 900, in Chinese and English. Check the home card, intro, a simulated call, hang-up, a second call, and another scene afterwards.
- Make a real call only if the user agrees, because it uses their quota. Otherwise say that real voice behavior is untested.
- Leave the README scene list alone unless the user wants the scene to ship with the repository.
- Review the diff for secrets, recordings, build output and assets without redistribution rights. Do not commit or push unless asked.

## Hand over

Tell the user, briefly:

- where to open it, such as `http://127.0.0.1:18805/#<id>`, and one thing to say
- what was tested and what still needs a real call
- any placeholders, extra services, costs or data sent elsewhere
