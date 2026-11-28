// Nutrition strings. English only for now, and deliberately not upstream's t(): its
// check-source-strings --strict wants every t() literal in all of upstream's locale packs,
// which would put a merge conflict in every upstream release (docs/nutrition/ARCHITECTURE.md).
// nt('{0} of {1} kcal', a, b) fills the numbered slots, like t() does.
export const nt = (s, ...args) => String(s).replace(/\{(\d)\}/g, (_, i) => (args[+i] ?? ''))
