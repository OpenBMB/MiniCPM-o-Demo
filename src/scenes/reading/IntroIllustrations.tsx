export default function Reading({ index }: { index: number }) {
  return (
    <>
      {index === 0 && (
        <>
          <rect
            x="30"
            y="24"
            width="96"
            height="77"
            rx="8"
            fill="#c6adef"
            transform="rotate(-11 78 62)"
          />
          <rect x="27" y="32" width="106" height="75" rx="7" fill="white" />
          <circle cx="48" cy="48" r="7" fill="#ffcf6f" />
        </>
      )}
      {index === 1 && (
        <>
          <path d="M80 14v30m-11-12 11 12 11-12" stroke="#da7248" strokeWidth="5" />
          <path d="M113 41q9 7 0 14m8-22q18 15 0 30" />
        </>
      )}
      {index === 2 && (
        <>
          <path
            fill="white"
            d="M51 12h58q10 0 10 10v11q0 10-10 10H88l-10 9v-9H51q-10 0-10-10V22q0-10 10-10Z"
          />
          <path d="M60 26v4m10-9v13m10-18v23m10-18v13m10-8v4" stroke="#31968c" strokeWidth="4" />
        </>
      )}
      <rect x="46" y="57" width="68" height="31" rx="10" fill="#ffa783" />
      <path d="M80 58v20M51 93v6m58-6v6" />
      <path fill="#ffcb94" d="M39 77a7 7 0 0 1 14 0v3h54v-3a7 7 0 0 1 14 0v10q0 6-6 6H45q-6 0-6-6Z" />
    </>
  );
}
