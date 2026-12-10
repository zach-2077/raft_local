import type { ComponentPropsWithoutRef } from "react";

const R_OUTER =
  "M190.396 17.32c8.719 0 17.39 3.747 14.897 15.642-.715 3.399-2.271 6.289-4.701 8.703q-3.645 3.597-9.767 6.336c5.495 1.906 8.258 6.528 7.845 13.849-.444 7.734-1.064 17.93-1.064 17.93h-22.503c.54-7.036 1.747-17.168-.27-20.328-1.858-2.922-9.179-1.35-9.179-1.35l-4.574 21.677L139.323 79.78l13.134-62.444h37.939z";

const R_HOLE =
  "M176.119 29.5h-4.51l-3.192 15.389c8.338-.19 14.785-3.383 16.278-8.989 1.699-6.4-5.129-6.4-8.576-6.4z";

const R_FULL = `${R_OUTER}${R_HOLE}`;

const EXTRUDE_OFFSETS = [6.6, 5.5, 4.4, 3.3, 2.2, 1.1, 0];

export function RaftLocalIcon(props: ComponentPropsWithoutRef<"svg">) {
  return (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect width="128" height="128" rx="30" fill="#FFD440" />
      <g transform="translate(61 61.5) rotate(-7.5) scale(1.02) translate(-172.8 -48.6)">
        {EXTRUDE_OFFSETS.map((d) => (
          <path
            key={d}
            d={R_FULL}
            transform={`translate(${String(d)} ${String(d)})`}
            fill="#000000"
            stroke="#000000"
            strokeWidth="15.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            fillRule="evenodd"
          />
        ))}
        <path
          d={R_OUTER}
          fill="#FFFAEF"
          stroke="#FFFAEF"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d={R_HOLE}
          fill="#000000"
          stroke="#000000"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
