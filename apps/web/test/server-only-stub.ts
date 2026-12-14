// Vitest loads shared client code whose graph reaches `server-only` (each
// package resolves its own copy). The Next.js runtime still uses the real package.
export {};
