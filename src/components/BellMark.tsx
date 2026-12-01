/** The Clarion mark: a struck bell, drawn by hand. */

export function BellMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      role="img"
      aria-label="Clarion: a struck bell"
    >
      <path
        d="M20 5.2c-4.7 0-7.5 3.5-8 8.2-.4 3.4-.8 5.7-2.1 7.9-.5.9-1.6 1.8-2.6 2.5h25.4c-1-.7-2.1-1.6-2.6-2.5-1.3-2.2-1.7-4.5-2.1-7.9-.5-4.7-3.3-8.2-8-8.2Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M17.5 25.3c0 2 1.1 3.6 2.5 3.6s2.5-1.6 2.5-3.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M20 2.6v1.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M33.2 9.4 36.4 7.2M34.4 15.8l3.8-.4M33.4 22.2l3.4 1.6"
        stroke="var(--accent)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
