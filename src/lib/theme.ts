// src/lib/theme.ts
//
// JS-side mirror of the CSS tokens in globals.css, for the handful of places
// (recharts props, SVG fills) that need a literal color value rather than a
// Tailwind class. Keep these two files in sync.

export const theme = {
  base: '#0b1310',
  surface: '#131e19',
  surfaceRaised: '#1a2822',
  border: '#263831',
  borderSoft: '#1d2a24',

  text: '#eaf3ec',
  neutral: '#a9bfb3',
  faint: '#6f8478',
  sage: '#92a89e',

  accent: '#89e92a',
  accentDim: '#5ca31e',
  accentInk: '#0e1a0b',
  teal: '#188199',
  tealBright: '#23a8c4',
  gold: '#e9b32a',
  loss: '#f2545b',
} as const;
