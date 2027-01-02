import type { Face } from "./speech";

const features = {
  得意: {
    eyes: "M60 76l16-2m25 0q9 10 18-3",
    brow: "M58 60l19 6m23-8q10-9 20-3",
    mouth: "M74 94q26 23 36-5q-12 10-36 5Z",
    fill: "#ffcc55",
  },
  心虚: {
    eyes: "M61 76v5m42-6v5",
    brow: "M58 62q8 2 16-7m34 2q5 5 14 4",
    mouth: "M80 103l6-3 6 4 6-4 4 3",
    fill: "#b9dcd8",
  },
  微笑: {
    eyes: "M70 73v7m40-7v7",
    mouth: "M77 96q13 17 26 0",
    brow: "M61 62q7-5 15-3m28 0q7-2 15 3",
    fill: "#ffda64",
  },
  疑惑: {
    eyes: "M70 78v3m39-10v9",
    mouth: "M80 102q7-5 17-2",
    brow: "M61 64l15 3m23-9q12-12 22-1",
    fill: "#ffe184",
  },
  震惊: {
    eyes: "M69 76v1m42-1v1",
    mouth: "M84 103a6 9 0 1 0 12 0a6 9 0 1 0-12 0",
    brow: "M60 57q10-9 19-5m22 0q10-4 19 5",
    fill: "#ffc26c",
  },
  无语: {
    eyes: "M61 78h17m24 0h17",
    mouth: "M79 101h22",
    brow: "M62 65h14m28-2 15-3",
    fill: "#e0cbf6",
  },
  憋笑: {
    eyes: "M59 80q10-14 20 0m22 0q10-14 20 0",
    mouth: "M71 98q6 9 13 2q6-5 12 0q7 7 13-2",
    brow: "M60 62q9-2 14-7m32 0q5 5 14 7",
    fill: "#ffd350",
  },
  强撑: {
    eyes: "M62 74l15 4-14 5m54-9-15 4 14 5",
    mouth: "M75 99q6 6 11 0t8 0 11 0",
    brow: "M58 62q8 2 15-4m34 0q7 6 15 4",
    fill: "#ffab67",
  },
  破防: {
    eyes: "M60 69l17 12-17 4m60-16-17 12 17 4",
    mouth: "M73 110q17-38 34 0Z",
    brow: "M59 57l17 9m28 0 17-9",
    fill: "#ff8270",
  },
  下班: {
    eyes: "M63 68l15 15m0-15L63 83m39-15 15 15m0-15-15 15",
    mouth: "M79 106q11-12 22 0",
    brow: "M60 57l13 3m34 0 13-3",
    fill: "#ffa184",
  },
};
export function Operator({ face, talking }: { face: Face; talking: boolean }) {
  const { eyes, mouth, brow, fill } = features[face];
  return (
    <svg
      aria-hidden="true"
      className="sc-operator"
      viewBox="0 0 180 154"
      fill="none"
      stroke="#252135"
      strokeWidth="4.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse
        cx="90"
        cy="143"
        rx="46"
        ry="5"
        fill="#36271e"
        opacity=".09"
        stroke="none"
      />
      <g className="sc-bob">
        <path d="M31 84V69a59 59 0 0 1 118 0v15" strokeWidth="10" />
        <circle cx="90" cy="82" r="54" fill={fill} />
        <path d="M51 68q5-20 27-26" stroke="#fff9d7" strokeWidth="7" />
        <path
          d="M40 104q40 44 99-3a53 53 0 0 1-99 3"
          stroke="none"
          fill="#f17935"
          opacity=".25"
        />
        <rect x="19" y="68" width="24" height="40" rx="11" fill="#695eff" />
        <rect x="137" y="68" width="24" height="40" rx="11" fill="#695eff" />
        <path d="M27 78v15m118-15v15" stroke="#c8c4ff" />
        <path d="M149 109q-1 20-32 20" />
        <rect x="101" y="123" width="20" height="10" rx="5" fill="#342f44" />
        <path d="M56 91h8m52 0h8" stroke="#f57b68" strokeWidth="7" />
        <g key={face} className="sc-change">
          <path d={brow} strokeWidth="4" />
          <g className="sc-eyes">
            {(face === "震惊" || face === "心虚") && (
              <g fill="white" strokeWidth="3">
                <circle cx="69" cy="76" r="11" />
                <circle cx="111" cy="76" r="11" />
              </g>
            )}
            <path d={eyes} strokeWidth="6" />
          </g>
          {talking && face !== "破防" ? (
            <ellipse
              cx="90"
              cy="101"
              rx="8"
              ry="7"
              fill="#442c3d"
              className="sc-talk"
            />
          ) : (
            <path
              d={mouth}
              fill={face === "破防" || face === "震惊" ? "#622943" : "none"}
            />
          )}
          {face === "得意" && (
            <path
              d="M144 29l4-10 4 10 9 4-9 4-4 10-4-10-9-4Z"
              fill="#ffd650"
              strokeWidth="3"
            />
          )}
          {(face === "强撑" || face === "心虚") && (
            <path d="M133 34q-15 17-4 21t4-21" strokeWidth="3" fill="#83ddfa" />
          )}
          {face === "疑惑" && (
            <path
              d="M140 26c-1-16 24-13 18 1-2 5-10 5-10 13m-1 9h0"
              strokeWidth="6"
              stroke="#614ccc"
            />
          )}
          {face === "震惊" && (
            <path
              d="M145 15l7 19m4 9v1m4-15 10-10"
              strokeWidth="6"
              stroke="#fc7047"
            />
          )}
          {face === "无语" && (
            <path d="M139 46h0m11 0h0m11 0h0" strokeWidth="7" />
          )}
          {face === "憋笑" && (
            <path
              d="M14 40l9 4m-2-18 8 10m137 4-9 4m2-18-8 10"
              stroke="#f18e1d"
            />
          )}
          {face === "破防" && (
            <path
              d="M9 60l9-9-14-4 5-11m162 24-9-9 14-4-5-11"
              stroke="#ff4729"
            />
          )}
        </g>
      </g>
    </svg>
  );
}
