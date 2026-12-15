// Pick the rendering path once so rotating a phone never rebuilds the town.
export const mobile=typeof window!=='undefined' && (
  matchMedia('(pointer: coarse)').matches || Math.min(innerWidth,innerHeight)<600
)
