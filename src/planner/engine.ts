// Planner engine (PLAN §4): the public entry point. Pure and synchronous, so it runs unchanged in the Web Worker
// (worker.ts). Seeded: the same input gives the same plan.
//   types.ts     inputs and outputs
//   context.ts   the prepared week: slots, eligible recipes, constants
//   evaluate.ts  scoring a plan (cost, pantry, purchases, health)
//   variety.ts   variety, favorites and house rules
//   search.ts    finding the best plan
//   explain.ts   meals in words, fixed plans and swap choices
export type * from './types';
export { isYoung } from '../domain/portions';
export { evaluate } from './evaluate';
export { plan, rng } from './search';
export { planFixed, swapOptions, type HealthWord, type SwapOption } from './explain';
export { prepare as _prepareForTests } from './context';
