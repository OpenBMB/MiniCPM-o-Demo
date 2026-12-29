// Weather artwork for production cards; no remote assets or preview controls are used.
const CLOUD_SOURCE = new URL('./assets/weather/cloud.png', import.meta.url).href;
function fallStyle(isSnow, i, x, heavy = false) {
  const duration = (isSnow ? 4900 + i % 4 * 700 : (heavy ? 1150 : 1800) + i % 3 * 200) / 2;
  const phase = (i * .61803398875 + (isSnow ? .61 : .47)) % 1;
  const travel = x < 58 ? (isSnow ? 15 : 14) : (isSnow ? 21 : 19);
  const far = i % 3 === 0 && (!isSnow || i % 7 !== 1);
  return `--fall-duration:${duration}ms;--fall-delay:${-phase * duration}ms;--fall-x:${isSnow ? .8 : -1.8}cqw;--fall-y:${travel}cqw;--fall-opacity:${far ? .3 : .85};`;
}
function cloud(layer, extra = '') { return `<img class="cloud cloud-${layer}" src="${CLOUD_SOURCE}" alt="" draggable="false" ${extra}>`; }
function clouds(layers = ['far', 'back', 'main', 'front']) { return layers.map(layer => cloud(layer)).join(''); }
function sun() { return '<div class="sun-halo"></div><div class="sun"></div>'; }
function svg(content, className = '') { return `<svg class="scene-art ${className}" viewBox="0 0 100 100" fill="none" aria-hidden="true">${content}</svg>`; }
function sunny() {
  const rays = Array.from({length: 24}, (_, i) => {
    const angle = i * 15, long = i % 2 === 0;
    return `<path d="M66 ${long ? 11 : 13}Q${long ? 65.6 : 66.2} ${long ? 8 : 11} 66 ${long ? 5.5 : 9}" transform="rotate(${angle} 66 34)" stroke="url(#solar-ray)" stroke-width="${long ? 1.3 : .6}" stroke-linecap="round" opacity="${long ? .65 : .4}"/>`;
  }).join('');
  return '<div class="solar-bloom"></div><div class="solar-airlight"></div>' + svg(`<defs>
    <radialGradient id="solar-disc" cx=".32" cy=".24" r=".85"><stop stop-color="#fffde7"/><stop offset=".34" stop-color="#fff2bf"/><stop offset=".72" stop-color="#ffda83"/><stop offset="1" stop-color="#f6b957"/></radialGradient>
    <linearGradient id="solar-rim" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fffde4"/><stop offset=".48" stop-color="#ffe6a4"/><stop offset="1" stop-color="#f1af4a"/></linearGradient>
    <radialGradient id="solar-crown"><stop offset=".48" stop-color="#ffe8a4" stop-opacity=".46"/><stop offset=".66" stop-color="#ffe6a2" stop-opacity=".16"/><stop offset="1" stop-color="#ffe6a2" stop-opacity="0"/></radialGradient>
    <linearGradient id="solar-ray" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff5d1" stop-opacity=".12"/><stop offset=".55" stop-color="#fff0bd" stop-opacity=".72"/><stop offset="1" stop-color="#ffdf8d" stop-opacity=".25"/></linearGradient>
    <linearGradient id="cirrus-fill" x1="0" y1="0" x2="1" y2=".25"><stop stop-color="#ebfaff" stop-opacity="0"/><stop offset=".36" stop-color="#f4fcff" stop-opacity=".72"/><stop offset=".68" stop-color="#f4fcff" stop-opacity=".45"/><stop offset="1" stop-color="#f4fcff" stop-opacity="0"/></linearGradient>
    <linearGradient id="solar-highlight" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fffef0" stop-opacity=".8"/><stop offset="1" stop-color="#fffef0" stop-opacity="0"/></linearGradient>
  </defs>
  <circle class="solar-corona" cx="66" cy="34" r="31" fill="url(#solar-crown)"/>
  <g class="solar-rays">${rays}</g>
  <circle cx="66" cy="34" r="17.5" stroke="#fff0bf" stroke-width=".25" opacity=".25"/>
  <circle cx="66" cy="34" r="16.2" fill="url(#solar-rim)"/>
  <circle cx="66" cy="33.8" r="15.6" fill="url(#solar-disc)"/>
  <path d="M52.2 33.5A14 14 0 0 1 68 20" stroke="url(#solar-highlight)" stroke-width=".65" stroke-linecap="round"/>
  <path d="M62 48.3A14.8 14.8 0 0 0 80.4 35" stroke="#f4b85a" stroke-opacity=".3" stroke-width=".4" stroke-linecap="round"/>
  <g class="cirrus cirrus-back" opacity=".48"><path d="M-8 41Q8 34 23 38T48 35Q34 42 20 39T-8 41Z" fill="url(#cirrus-fill)"/><path d="M68 52Q89 44 108 48Q91 47 80 52Z" fill="url(#cirrus-fill)"/></g>
  <g class="cirrus cirrus-front"><path d="M4 56Q22 45 40 49Q51 51 63 46Q54 52 43 52Q25 48 4 56Z" fill="url(#cirrus-fill)"/><path d="M19 57Q34 51 46 54T70 51Q58 57 46 56T19 57Z" fill="url(#cirrus-fill)" opacity=".45"/></g>`);
}
function rain(count, lengthScale = 1) {
  return `<div class="precipitation">${Array.from({length: count}, (_, i) => {
    const far = i % 3 === 0;
    // Emit inside the opaque central cloud, including at either end of its drift.
    const x = 32 + (i * 17.7 % 40), y = 43;
    const length = x < 58 ? 1.8 + lengthScale * .5 + i % 3 * .3 : 2.5 + lengthScale * .9 + i % 3 * .6;
    return `<i class="raindrop ${far ? 'far' : ''}" data-fall="rain" data-origin-x="${x}" data-phase="${(i * .61803398875 + .47) % 1}" style="${fallStyle(false, i, x, count === 41)}left:${x}%;top:${y}%;height:${length}%;opacity:${far ? .25 : .65 + i % 3 * .1};--angle:${lengthScale === 3 ? 23 : 17}deg;transform:rotate(var(--angle))"></i>`;
  }).join('')}</div>`;
}
function snow(count) {
  return `<div class="precipitation">${Array.from({length: count}, (_, i) => {
    const x = 30 + i * 19.3 % 42, y = 43;
    const origin = `data-origin-x="${x}" data-phase="${(i * .61803398875 + .61) % 1}"`;
    return i % 7 === 1
      ? `<svg class="snow-crystal" data-fall="snow" ${origin} style="${fallStyle(true, i, x)}left:${x}%;top:${y}%;transform:rotate(${i * 13}deg)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"><path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M3.57 10.6l4.1-1.1-1.1-4.1M17.43 18.6l-1.1-4.1 4.1-1.1M6.57 18.6l1.1-4.1-4.1-1.1M20.43 10.6l-4.1-1.1 1.1-4.1"/></svg>`
      : `<i class="snow-dot ${i % 3 === 0 ? 'far' : ''}" data-fall="snow" ${origin} style="${fallStyle(true, i, x)}left:${x}%;top:${y}%;${i % 4 === 0 ? 'width:1.35%;' : ''}"></i>`;
  }).join('')}</div>`;
}
function moon() {
  const stars = [[47,18,.22],[55,11,.3],[86,16,.21],[91,27,.28],[83,40,.22],[45,37,.3],[34,28,.2],[92,48,.19],[65,56,.24],[28,48,.18],[79,8,.15],[59,48,.15],[40,56,.14],[91,58,.18]];
  return svg(`<defs><linearGradient id="moon-fill" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff6d7"/><stop offset=".55" stop-color="#eef0e3"/><stop offset="1" stop-color="#bbd2eb"/></linearGradient><radialGradient id="moon-aura"><stop stop-color="#cfdfff" stop-opacity=".2"/><stop offset="1" stop-color="#cfdfff" stop-opacity="0"/></radialGradient></defs><circle cx="69" cy="34" r="29" fill="url(#moon-aura)"/><g class="stars">${stars.map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r}" fill="#e7eeff" opacity="${r * 2.5}"/>`).join('')}<path d="m83 25 .35 1.65L85 27l-1.65.35L83 29l-.35-1.65L81 27l1.65-.35Z" fill="#f3eddf" opacity=".8"/><path d="m45 44 .25 1.25L46.5 45.5l-1.25.25L45 47l-.25-1.25-1.25-.25 1.25-.25Z" fill="#d7e2ff" opacity=".65"/></g><path d="M75 20C65 18 57 25 57 35C57 45 66 51 75 48C68 46 64 41 64 35C64 28 68 23 75 20Z" fill="url(#moon-fill)" stroke="#fff6d7" stroke-opacity=".35" stroke-width=".2"/>`) + cloud('back', 'style="width:65%;left:48%;top:42%;opacity:.13;filter:saturate(.3) brightness(.8)"') + '<div class="sky-wisp second"></div>';
}
function lightning() {
  return svg('<defs><linearGradient id="bolt-fill" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="#fff4c9"/><stop offset="1" stop-color="#eebc75"/></linearGradient></defs><path class="bolt" d="M63 43h8l-7 10h5L56 66l5-13h-5Z" fill="url(#bolt-fill)" stroke="#fff4d0" stroke-width=".2"/>', 'lightning-layer');
}
function mist() { return '<div class="mist"></div><div class="mist m2"></div><div class="mist m3"></div>'; }
function wind() {
  return svg('<defs><linearGradient id="wind-fill"><stop stop-color="#e7faff" stop-opacity="0"/><stop offset=".38" stop-color="#effcff" stop-opacity=".65"/><stop offset="1" stop-color="#e7faff" stop-opacity=".15"/></linearGradient><linearGradient id="leaf-fill"><stop stop-color="#d4e6c3"/><stop offset="1" stop-color="#96bfaa"/></linearGradient></defs><g class="wind-ribbons"><path d="M7 44C23 32 39 45 57 37C66 33 69 29 72 29C78 28 79 34 75 36C72 38 70 36 72 34C72 37 77 35 76 32C74 26 64 36 58 40C40 49 23 36 7 44Z" fill="url(#wind-fill)"/><path d="M18 52C34 42 48 52 64 46C77 41 87 42 95 45C81 41 74 46 65 49C48 55 35 46 18 52Z" fill="url(#wind-fill)"/><path d="M37 61C47 53 61 58 75 54C84 51 88 53 88 57C88 61 82 61 83 57C84 60 88 58 86 55C84 52 76 57 71 58C57 60 47 56 37 61Z" fill="url(#wind-fill)"/></g><g class="leaves"><path d="M40 36Q47 30 50 32Q48 38 40 36Z" fill="url(#leaf-fill)"/><path d="m41 35 7-2" stroke="#729f91" stroke-width=".3"/><path d="M79 51Q83 45 87 46Q86 52 79 51Z" fill="url(#leaf-fill)" opacity=".75"/><path d="m80 50 5-3" stroke="#729f91" stroke-width=".3"/></g>');
}
function sand() {
  return '<div class="dust-glow"></div><div class="dust-band"></div><div class="dust-band back"></div>' + svg('<defs><linearGradient id="sand-line"><stop stop-color="#f9dbab" stop-opacity="0"/><stop offset=".5" stop-color="#f9dbab" stop-opacity=".38"/><stop offset="1" stop-color="#f9dbab" stop-opacity="0"/></linearGradient></defs><g class="wind-ribbons"><path d="M-5 46Q23 28 53 39T109 34M15 53Q43 38 71 48T105 44M30 59Q58 48 90 55" stroke="url(#sand-line)" stroke-width=".7" stroke-linecap="round"/></g>') + Array.from({length: 32}, (_, i) => `<i class="particle" style="left:${12 + i * 23.7 % 83}%;top:${27 + i * 12.7 % 31}%;width:${.25 + i % 4 * .16}%;opacity:${.15 + i % 5 * .09}"></i>`).join('');
}
function artwork(kind) {
  let art = '';
  if (kind === 'sunny') art = sunny();
  if (kind === 'clear') art = moon();
  if (kind === 'cloudy') art = sun() + clouds();
  if (kind === 'overcast') art = clouds();
  if (kind === 'light-rain') art = rain(12, .3) + clouds();
  if (kind === 'rain') art = rain(23, 1.2) + clouds();
  if (kind === 'heavy-rain') art = rain(41, 3) + clouds();
  if (kind === 'showers') art = sun() + rain(15, .7) + clouds();
  if (kind === 'thunder') art = '<div class="storm-light"></div>' + rain(23, 1.5) + clouds() + lightning();
  if (kind === 'snow') art = snow(18) + clouds();
  if (kind === 'heavy-snow') art = snow(42) + clouds();
  if (kind === 'sleet') art = rain(13, .5) + snow(15) + clouds();
  if (kind === 'fog') art = clouds(['back', 'main']) + mist();
  if (kind === 'haze') art = sun() + mist();
  if (kind === 'wind') art = clouds(['main', 'front']) + wind();
  if (kind === 'sand') art = sand();
  return `<div class="scene" aria-hidden="true"><div class="atmosphere"></div>${art}<div class="horizon"></div></div>`;
}

let artworkId = 0;
export function weatherArtwork(kind) {
  const prefix = `uc-weather-${++artworkId}-`;
  return artwork(kind).replace(/id="([^"]+)"/g, (_, id) => `id="${prefix}${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}${id})`);
}
