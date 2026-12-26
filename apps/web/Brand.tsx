export function Brand() {
  return (
    <strong className="brand">
      <img width="34" src="/mark.svg" alt="" />
      Mailora
    </strong>
  );
}
export function Orbit() {
  return (
    <svg className="orbit" viewBox="0 0 580 410" aria-hidden>
      <defs>
        {[
          ["#e6e3ff", "#8975ff", "#3c299a"],
          ["#786ce3", "#453790", "#211b4b"],
          ["#eeeaff", "#c0b5ff", "#8172d2"],
          ["#bcb3ff", "#7564f9", "#5040b7"],
        ].map(([a, b, c], i) => (
          <linearGradient id={"g" + i} key={i} x2=".5" y2="1">
            <stop stopColor={a} />
            <stop offset=".52" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
        <radialGradient id="halo">
          <stop stopColor="#6352fa" stopOpacity=".52" />
          <stop offset="1" stopColor="#594ae4" stopOpacity="0" />
        </radialGradient>
        <path id="star" d="M0-20Q2-2 18 0Q2 2 0 20Q-2 2-18 0Q-2-2 0-20" />
      </defs>
      <ellipse cx="290" cy="205" rx="290" ry="202" fill="url(#halo)" />
      {[0, 1, 2].map((i) => (
        <ellipse
          key={i}
          cx="290"
          cy="210"
          rx={185 + i * 46}
          ry={76 + i * 36}
          transform="rotate(-21 290 210)"
          fill="none"
          stroke="#aca4ff"
          opacity={0.36 - i * 0.09}
          strokeDasharray={i === 1 ? "3 5" : undefined}
        />
      ))}
      {Array.from({ length: 62 }, (_, i) => (
        <circle
          key={i}
          cx={40 + ((i * 131) % 510)}
          cy={30 + ((i * i * 17) % 352)}
          r={i % 7 === 0 ? 1.7 : 0.8}
          fill="#cbc4ff"
          opacity=".65"
        />
      ))}
      <g
        transform="translate(287 224) rotate(-10)"
        stroke="#b4aaff"
        strokeLinejoin="round"
      >
        <path
          d="M-124-52L-12-133Q0-141 12-133L124-52V82Q124 98 108 98H-108Q-124 98-124 82Z"
          fill="url(#g1)"
        />
        <rect
          x="-93"
          y="-104"
          width="186"
          height="174"
          rx="15"
          fill="url(#g2)"
        />
        <use
          href="#star"
          transform="translate(0 -41) scale(1.75)"
          fill="#6551e2"
          stroke="none"
        />
        <use
          href="#star"
          transform="translate(33 -64) scale(.65)"
          fill="#6551e2"
          stroke="none"
        />
        <path
          d="M-124-52L0 32L124-52V81Q124 98 108 98H-108Q-124 98-124 81Z"
          fill="url(#g0)"
        />
        <path
          d="M-120 91L-13 14Q0 4 13 14L120 91Q117 98 108 98H-108Q-117 98-120 91Z"
          fill="url(#g3)"
        />
      </g>
      <use href="#star" x="420" y="100" fill="#e9e5ff" />
      <use href="#star" x="126" y="257" fill="#95e8ff" />
      <circle cx="100" cy="176" r="9" fill="url(#g0)" />
      <circle cx="495" cy="262" r="13" fill="url(#g2)" />
    </svg>
  );
}
