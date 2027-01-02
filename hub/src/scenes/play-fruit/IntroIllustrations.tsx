/** 按步骤绘制切水果、语音指挥和计分插图。 */
export default function IntroIllustrations({ index }: { index: number }) {
  const melon = (
    <g transform="rotate(-18 78 70)">
      <path fill="#78d398" d="M28 54a50 50 0 0 0 100 0Z" />
      <path fill="#ff827e" d="M36 54a42 42 0 0 0 84 0Z" />
      <path d="M55 65l2 4m21-1v5m21-8-2 4M67 82l1 2m20-2-1 2" />
    </g>
  );
  if (index === 2)
    return (
      <g>
        <path fill="#fff" d="M32 41H16q0 36 35 36m77-36h16q0 36-35 36" />
        <path fill="#ffce61" d="M37 28h86q-2 54-36 60v12h18v10H55v-10h18V88Q39 82 37 28Z" />
        <path fill="white" d="m80 39 6 12 14 2-10 10 2 13-12-7-12 7 2-13-10-10 14-2Z" />
      </g>
    );
  if (index === 1)
    return (
      <g>
        <rect x="65" y="22" width="30" height="56" rx="15" fill="#bfafff" />
        <path d="M53 59v4a27 27 0 0 0 54 0v-4M80 90v16m-16 0h32" />
        <path d="M34 51v12m9-21v29m74-29v29m9-20v12" />
        <path d="M76 35h8m-8 9h8" stroke="white" />
      </g>
    );
  return (
    <g>
      {melon}
      <path fill="white" d="M15 106Q72 47 148 22Q71 67 15 106Z" />
    </g>
  );
}
