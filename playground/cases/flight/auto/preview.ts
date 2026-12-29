import { duration, lanes } from "./battle";
import { createGame, newBattle } from "./game";

const field = document.querySelector("canvas")!;
const clock = document.querySelector("#clock")!;
const kills = document.querySelector("#kills")!;
const escaped = document.querySelector("#escaped")!;

function play() {
  const battle = newBattle(new URLSearchParams(location.search));
  let previous = "";
  const game = createGame(field, battle, (ms) => {
    const seconds = Math.ceil((duration - ms) / 1000);
    const score = [seconds, battle.kills, battle.escaped].join("/");
    if (score === previous) return;
    previous = score;
    clock.textContent = seconds ? seconds + " s" : "本局结束";
    kills.textContent = String(battle.kills);
    escaped.textContent = String(battle.escaped);
  });
  game.start();
  return game;
}
let game = play();
field.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  const rect = field.getBoundingClientRect();
  game.fire(lanes[Math.floor((3 * (event.clientX - rect.left)) / rect.width)]);
});
window.addEventListener("keydown", (event) => {
  if (
    !event.repeat &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    /^[123]$/.test(event.key)
  )
    game.fire(lanes[Number(event.key) - 1]);
});
document.querySelector("button")!.onclick = () => {
  game.stop();
  game = play();
};
