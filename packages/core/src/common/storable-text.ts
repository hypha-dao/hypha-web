/** Postgres refuses the NUL character, and jsonb also half of a surrogate pair (a cut emoji). */
export const storableText = (value: string) =>
  value.replace(/\0|\p{Surrogate}/gu, '');
