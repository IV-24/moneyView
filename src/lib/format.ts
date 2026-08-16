// src/lib/format.ts
//
// Shared display formatters used across pages — extracted so Dashboard,
// Explorer, and anything added later stay in sync instead of each keeping
// their own copy.

export const currency = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export const titleCase = (s: string) =>
  s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
