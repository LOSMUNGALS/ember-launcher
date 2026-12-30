import React from "react";

// One stroke icon set, drawn on a 24px grid, so every glyph in the launcher
// has the same weight and optical size.
const paths = {
  home: <><path d="M4 10.5 12 4l8 6.5" /><path d="M6 9v10h4.5v-5h3v5H18V9" /></>,
  library: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>,
  steam: <><circle cx="12" cy="12" r="8" /><circle cx="14.5" cy="9.5" r="2.5" /><path d="m4.5 14.5 5.2 2.1" /><circle cx="10.5" cy="16.8" r="1.6" /></>,
  compass: <><circle cx="12" cy="12" r="8" /><path d="m14.8 9.2-1.8 4.6-4.6 1.8 1.8-4.6z" /></>,
  ticket: <><path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v2.3a2.3 2.3 0 0 0 0 4.4v2.3a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5v-2.3a2.3 2.3 0 0 0 0-4.4z" /><path d="M14.5 6v2M14.5 11v2M14.5 16v2" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  trending: <><path d="m4 16 5.5-5.5 3.5 3.5L20 7" /><path d="M15 7h5v5" /></>,
  download: <><path d="M12 4v11" /><path d="m7.5 10.5 4.5 4.5 4.5-4.5" /><path d="M5 19.5h14" /></>,
  message: <><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6" /></>,
  bell: <><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" /><path d="M10 20.5h4" /></>,
  logout: <><path d="M14 5.5H6.5v13H14" /><path d="M11 12h9.5M17 8.5l3.5 3.5-3.5 3.5" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m15.5 15.5 4 4" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  play: <><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" /></>,
  back: <><path d="M14.5 6 8.5 12l6 6" /></>,
  forward: <><path d="m9.5 6 6 6-6 6" /></>,
  sidebar: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M9.5 5v14" /></>,
  refresh: <><path d="M19 8.5A7.5 7.5 0 0 0 5.6 7.6M5 15.5a7.5 7.5 0 0 0 13.4.9" /><path d="M19 4v4.5h-4.5M5 20v-4.5h4.5" /></>,
  list: <><path d="M9 7h11M9 12h11M9 17h11" /><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01" strokeWidth="2.4" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
  filter: <><path d="M4 7h16M7 12h10M10 17h4" /></>,
  heart: <><path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z" /></>,
  heartFilled: <><path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z" fill="currentColor" /></>,
  external: <><path d="M13.5 5H19v5.5M19 5l-8 8" /><path d="M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10" /></>,
  folder: <><path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" /></>,
  wrench: <><path d="M14.5 5.5a4 4 0 0 0 4.8 5.3L12 18.1a2 2 0 0 1-2.8 0l-.3-.3a2 2 0 0 1 0-2.8l7.3-7.3a4 4 0 0 1-1.7-2.2z" /></>,
  pencil: <><path d="m5 19 1-4.5L15.5 5a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L9.5 18z" /><path d="m13.5 7 3.5 3.5" /></>,
  trash: <><path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7" /></>,
  star: <><path d="m12 4.5 2.3 4.7 5.2.7-3.8 3.6.9 5.1L12 16.2l-4.6 2.4.9-5.1-3.8-3.6 5.2-.7z" fill="currentColor" stroke="none" /></>,
  x: <><path d="m6 6 12 12M18 6 6 18" /></>,
  pause: <><path d="M9 6v12M15 6v12" /></>,
  sliders: <><path d="M4 8h9M17 8h3M4 16h3M11 16h9" /><circle cx="15" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></>,
  controller: <><path d="M8 7.5h8a5 5 0 0 1 4.9 4l.9 4.2a2.3 2.3 0 0 1-4 2L16 16H8l-1.8 1.7a2.3 2.3 0 0 1-4-2l.9-4.2A5 5 0 0 1 8 7.5z" /><path d="M8 10v3.5M6.2 11.8h3.6M15.5 10.8h.01M17.5 12.8h.01" strokeWidth="2" /></>,
  power: <><path d="M12 4v8" /><path d="M7.5 6.8a7 7 0 1 0 9 0" /></>,
  moon: <><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z" /></>,
  minimize: <><path d="M5 18.5h14" /><path d="M12 5v8.5M8.5 10l3.5 3.5 3.5-3.5" /></>,
  exit: <><path d="M9.5 4.5v5h-5M14.5 4.5v5h5M9.5 19.5v-5h-5M14.5 19.5v-5h5" /></>,
  check: <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
  trophy: <><path d="M8 4.5h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H4.5v1.5A3 3 0 0 0 8 10.4M16 6h3.5v1.5A3 3 0 0 1 16 10.4M12 13.5V17M8.5 19.5h7M10 17h4" /></>,
  flame: <><path d="M12.8 3.5c.6 3.6 5.2 5.4 5.2 10.4a6 6 0 0 1-12 .3c0-2.7 1.5-4.2 2.2-6.4 1.2.8 1.7 2 1.7 3.2 1.6-1.8 2.7-4.4 2.9-7.5z" /><path d="M12.2 13.4c.3 1.7 2 2.2 2 4a2.2 2.2 0 0 1-4.4 0c0-1.7 1.9-2.3 2.4-4z" /></>,
  lock: <><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14v2.5" /></>,
  eye: <><path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z" /><circle cx="12" cy="12" r="2.6" /></>,
  box: <><path d="m12 3.5 8 4.5v8L12 20.5 4 16V8z" /><path d="m4 8 8 4.5L20 8M12 12.5v8" /></>,
  cloud: <><path d="M7.5 18.5a4 4 0 0 1-.6-7.95 5.5 5.5 0 0 1 10.6 1.2A3.4 3.4 0 0 1 17 18.5z" /></>,
  disk: <><rect x="4" y="5" width="16" height="6" rx="1.5" /><rect x="4" y="13" width="16" height="6" rx="1.5" /><path d="M7.5 8h.01M7.5 16h.01" strokeWidth="2.4" /></>,
  info: <><circle cx="12" cy="12" r="8" /><path d="M12 11.5v4.5M12 8h.01" strokeWidth="2" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  thumb: <><path d="M8 11v8.5H4.5V11zM8 11l3.6-6.5a2 2 0 0 1 2 2.2L13.2 10h4.6a1.7 1.7 0 0 1 1.7 2l-1 5.8a2 2 0 0 1-2 1.7H8" /></>,
  more: <><path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.8" /></>,
  down: <><path d="m6 9.5 6 6 6-6" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 19.5c.8-3.6 3.7-5.5 7.5-5.5s6.7 1.9 7.5 5.5" /></>,
  users: <><circle cx="9" cy="9" r="3.3" /><path d="M2.8 18.5c.6-3 3-4.7 6.2-4.7s5.6 1.7 6.2 4.7" /><path d="M15.5 5.9a3.3 3.3 0 0 1 0 6.2M17.8 14.3c1.9.7 3.1 2.2 3.5 4.2" /></>,
  friends: <><circle cx="10" cy="8.5" r="3.6" /><path d="M3 19c.7-3.4 3.4-5.2 7-5.2 1.6 0 3 .3 4.2 1" /><path d="m15.5 17.8 2.2 2.2 4-4.3" /></>,
  smile: <><circle cx="12" cy="12" r="8" /><path d="M8.7 14c.8 1.4 1.9 2.1 3.3 2.1s2.5-.7 3.3-2.1" /><path d="M9.3 9.8h.01M14.7 9.8h.01" strokeWidth="2.4" /></>,
  clip: <><path d="m19 11.5-7.2 7.2a4.3 4.3 0 0 1-6.1-6.1l7.5-7.5a2.9 2.9 0 0 1 4.1 4.1l-7.4 7.4a1.4 1.4 0 0 1-2-2l6.7-6.7" /></>,
  mic: <><rect x="9.2" y="3.8" width="5.6" height="10.4" rx="2.8" /><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3M9 20.5h6" /></>,
  send: <><path d="M4.5 5.5 20 12 4.5 18.5l2-6.5z" /><path d="M6.5 12H13" /></>,
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={"icon" + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
