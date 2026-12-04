import type { CSSProperties, ReactNode } from "react";

type Shape = {
  viewBox: string;
  /** 设计稿(1071px 宽)里的像素宽度 */
  width: number;
  body: ReactNode;
  /** 两只眼睛的中心点 */
  eyes: [number, number][];
};

// 坐标直接取自设计稿的放大图
export const SHAPES = {
  pill: {
    viewBox: "38 58 270 200",
    width: 37,
    body: <rect x="37" y="70" width="272" height="176" rx="88" transform="rotate(-12 173 158)" />,
    eyes: [[196, 142], [250, 129]],
  },
  circle: {
    viewBox: "35 18 276 276",
    width: 37.5,
    body: <circle cx="173" cy="156" r="137" />,
    eyes: [[192, 123], [249, 110]],
  },
  drop: {
    viewBox: "43 13 254 274",
    width: 34.5,
    body: (
      <path d="M112 15C140 11 160 28 190 54L262 116C288 138 297 159 297 184C297 244 244 286 178 286C99 286 43 234 43 158C43 118 54 80 70 48C80 28 94 18 112 15Z" />
    ),
    eyes: [[158, 153], [213, 141]],
  },
  cloud: {
    viewBox: "70 92 262 230",
    width: 33,
    body: (
      <>
        <circle cx="145" cy="168" r="64" />
        <circle cx="240" cy="148" r="55" />
        <circle cx="117" cy="232" r="46" />
        <circle cx="172" cy="260" r="60" />
        <circle cx="279" cy="230" r="51" />
        <circle cx="205" cy="200" r="80" />
      </>
    ),
    eyes: [[222, 175], [279, 162]],
  },
  hexagon: {
    viewBox: "462 30 280 260",
    width: 35,
    body: (
      <path
        d="M558 50L708 81L723 183L640 269L498 235L481 130Z"
        stroke="currentColor"
        strokeWidth="38"
        strokeLinejoin="round"
      />
    ),
    eyes: [[623, 133], [676, 121]],
  },
  dot: {
    viewBox: "861 144 226 226",
    width: 28,
    body: <circle cx="974" cy="257" r="113" />,
    eyes: [[993, 230], [1039, 219]],
  },
} satisfies Record<string, Shape>;

export type ShapeName = keyof typeof SHAPES;

export function Mascot({
  shape,
  color,
  blinkDelay,
}: {
  shape: ShapeName;
  color: string;
  /** 秒，错开各个吉祥物的眨眼时间 */
  blinkDelay: number;
}) {
  const { viewBox, width, body, eyes }: Shape = SHAPES[shape];

  return (
    <svg
      className="stoc__mascot"
      viewBox={viewBox}
      aria-hidden="true"
      style={{ "--w": width, "--blink": `${blinkDelay}s`, color } as CSSProperties}
    >
      <g fill="currentColor">{body}</g>
      <g className="stoc__eyes" fill="#fff">
        {eyes.map(([cx, cy]) => (
          <rect
            key={cx}
            x={cx - 15}
            y={cy - 36}
            width="30"
            height="72"
            rx="15"
            transform={`rotate(-23 ${cx} ${cy})`}
          />
        ))}
      </g>
    </svg>
  );
}
