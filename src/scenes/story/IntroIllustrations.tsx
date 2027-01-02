function House({ wheels = false }: { wheels?: boolean }) {
  return (
    <g transform={wheels ? 'translate(4 -4) rotate(-5 80 66)' : 'rotate(3 80 66)'}>
      <path fill="#fff2ce" d="M45 61 80 33l35 28v36H45Z" />
      <path fill="#f9a685" d="M96 45V30h11v25M37 61l43-36 43 36-6 7-37-30-37 30Z" />
      <path fill="#a5def1" d="M55 65h19v18H55Z" />
      <path d="M64.5 65v18M55 74h19" strokeWidth="2" />
      <path fill="#bca4ee" d="M85 97V74a10 10 0 0 1 20 0v23Z" />
      <path d="M91 82h1" />
      {wheels &&
        [58, 103].map((x) => (
          <g key={x}>
            <circle cx={x} cy="97" r="11" fill="#766199" />
            <circle cx={x} cy="97" r="4.5" fill="white" strokeWidth="2" />
          </g>
        ))}
    </g>
  );
}

export default function Story({ index }: { index: number }) {
  return (
    <>
      {' '}
      {index === 0 && (
        <>
          <path d="M26 97q30-4 106 2" stroke="#9f87cd" />
          <House />
          <path d="M24 41v12m-6-6h12m100-14v8m-4-4h8" stroke="#9971da" />
          <g transform="translate(132 66) rotate(34)">
            <path fill="#ffd475" d="M-5 0h10v29l-5 10-5-10Z" />
            <path fill="#ffb999" d="M-5 5v-7q5-5 10 0v7Z" />
            <path d="M-5 29H5" />
          </g>
        </>
      )}
      {index === 1 && (
        <>
          <path d="M35 109h90m-11 6h22" stroke="#e3aa73" />
          <path d="M10 73h24m-11 10h10m-18 9h23M126 48l8-8m-4 18 12-3" stroke="#e68a59" />
          <House wheels />
        </>
      )}
      {index === 2 && (
        <>
          <path fill="#bca4ee" d="M20 52q36-5 60 8 24-13 60-8v52q-28-4-60 5-32-9-60-5Z" />
          <path fill="white" d="M80 104q-19-13-53-9V43q31-3 53 10 22-13 53-10v52q-34-4-53 9Z" />
          <path d="M80 53v51M94 62l25-5m-25 16 25-5m-25 16 15-3" />
          <g transform="translate(30 44) scale(.44)" strokeWidth="5">
            <House wheels />
          </g>
          <path d="M60 27v4m10-12v17m10-24v29m10-22v17m10-9v4" stroke="#349d98" strokeWidth="4" />
        </>
      )}
    </>
  );
}
