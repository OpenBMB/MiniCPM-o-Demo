export default function Answer({ index }: { index: number }) {
  return (
    <>
      {index === 0 && <path d="M22 50V33h17m82 0h17v17M22 92v15h17m82 0h17V92" stroke="#9876d7" />}
      {index === 1 && (
        <>
          <path
            fill="white"
            d="M62 12h37a13 13 0 0 1 13 13v9a13 13 0 0 1-13 13H83L70 57V47h-8a13 13 0 0 1-13-13v-9a13 13 0 0 1 13-13Z"
          />
          <path d="M74 25a6 6 0 1 1 9 5l-3 2v1m0 7v.3" strokeWidth="4" />
        </>
      )}
      {index === 2 && (
        <g stroke="#309b91">
          <circle cx="118" cy="83" r="19" fill="#c2f2df" />
          <path d="m107 37 8 8 16-18M93 53l6 7m41-6-5 7m7 23h6" strokeWidth="4" />
        </g>
      )}
      <path d="M28 95h104" />
      {['#a4cef9', '#c3adf3', '#ffc577'].map((color, i) => {
        const r = 22 - i * 6;
        const x = [48, 88, 118][i];
        return (
          <g key={color}>
            <circle cx={x} cy={94 - r} r={r} fill={color} />
            <circle cx={x - r * 0.32} cy={94 - r * 1.34} r={r * 0.21} fill="white" stroke="none" />
          </g>
        );
      })}
    </>
  );
}
