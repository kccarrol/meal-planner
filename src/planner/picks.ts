// Dishes the household asks for in the "Plan a week" walkthrough (PLAN-25): each is put in a slot where it's allowed
// and kept there, and the planner fills in the rest of the week around them.
import type { ISODate, RecipeMeal } from '../data/schema';
import { dayName } from '../domain/dates';
import { ineligibleReason, prepare, type Ctx } from './context';
import type { Option, PlannerInput, SlotDef } from './types';

export interface Pick {
  recipeId: string;
  /** The meal it's for: a smoothie goes in a daily-smoothie slot, a snack in a snack slot. */
  mealType: RecipeMeal;
  /** The day asked for; missing = any day that suits it. */
  date?: ISODate;
}

export interface Placement {
  /** Slot key → the picked recipe, to keep in the plan. */
  locked: Record<string, Option>;
  placed: { recipeId: string; slotKey: string; date: ISODate }[];
  /** Picks that went on another day than asked, or nowhere at all, in plain words. */
  notes: string[];
}

const GROUP_RANK = { all: 0, adults: 1, kids: 2 } as const;

/** Why a recipe can't go in a slot, in words that follow "it …". */
function reasonText(ctx: Ctx, why: string, slot: SlotDef, recipeId: string): string {
  const r = ctx.recipes.get(recipeId)!;
  switch (why) {
    case 'allergy': return 'has one of the household’s allergies';
    case 'excluded': return 'uses a food you avoid';
    case 'child': return 'isn’t safe for a young child at the table';
    case 'unchecked': return 'isn’t checked for nuts yet, so it can’t go to daycare';
    case 'nuts': return 'isn’t nut-free, so it can’t go to daycare';
    case 'packable': return 'doesn’t pack well';
    case 'time': return `takes ${r.activeMin} minutes hands-on, and a weekday ${slot.mealType} allows ${slot.capMin}`;
    default: return 'doesn’t fit';
  }
}

/**
 * Puts each pick in a slot of its meal type. A pick with a day goes on that day if it's allowed there, otherwise on the
 * best other day (with a note). A pick without a day goes on the allowed day furthest from the other picks of that meal,
 * so three dinners land spread across the week. Shared meals come before one group's lunch, home lunches before daycare.
 */
export function placePicks(input: PlannerInput, picks: Pick[], ctx: Ctx = prepare(input)): Placement {
  const taken = new Set(Object.keys(input.locked ?? {}));
  const out: Placement = { locked: {}, placed: [], notes: [] };
  // picks with a day first, so "any day" ones don't take their place
  const ordered = [...picks].sort((a, b) => Number(!a.date) - Number(!b.date));
  for (const p of ordered) {
    const title = ctx.recipes.get(p.recipeId)?.title;
    if (!title) continue;
    const ofType = ctx.slots.filter((s) => (p.mealType === 'smoothie' ? !!s.smoothie : s.mealType === p.mealType && !s.smoothie));
    const allowed = ofType.filter((s) => !taken.has(s.key) && !ineligibleReason(ctx, ctx.recipes.get(p.recipeId)!, s, false));
    const rank = (s: SlotDef) => GROUP_RANK[s.group] + (s.daycare ? 3 : 0);
    let slot: SlotDef | undefined;
    if (p.date) {
      slot = allowed.filter((s) => s.date === p.date).sort((a, b) => rank(a) - rank(b))[0];
      if (!slot) {
        const there = ofType.filter((s) => s.date === p.date);
        const why = there.length === 0 ? `there’s no ${p.mealType} planned on ${dayName(p.date)}`
          : there.every((s) => taken.has(s.key)) ? `${dayName(p.date)}’s ${p.mealType} is already taken`
          : `it ${reasonText(ctx, ineligibleReason(ctx, ctx.recipes.get(p.recipeId)!, there[0]!, false) ?? '', there[0]!, p.recipeId)}`;
        slot = spread(allowed, out, p, rank);
        out.notes.push(slot
          ? `${title} is on ${dayName(slot.date)} instead of ${dayName(p.date)}: ${why}.`
          : `${title} couldn’t be planned: ${why}, and no other day fits.`);
      }
    } else {
      slot = spread(allowed, out, p, rank);
      if (!slot) {
        const first = ofType.find((s) => !taken.has(s.key));
        const why = !ofType.length ? `there are no ${p.mealType}s in this week’s plan`
          : !first ? `every ${p.mealType} is already taken`
          : `it ${reasonText(ctx, ineligibleReason(ctx, ctx.recipes.get(p.recipeId)!, first, false) ?? '', first, p.recipeId)}`;
        out.notes.push(`${title} couldn’t be planned: ${why}.`);
      }
    }
    if (!slot) continue;
    taken.add(slot.key);
    out.locked[slot.key] = { type: 'recipe', recipeId: p.recipeId };
    out.placed.push({ recipeId: p.recipeId, slotKey: slot.key, date: slot.date });
  }
  return out;
}

/** The allowed slot furthest (in days) from the picks of the same meal already placed; ties go to the best-ranked, then earliest. */
function spread(allowed: SlotDef[], out: Placement, p: Pick, rank: (s: SlotDef) => number): SlotDef | undefined {
  const sameMeal = out.placed.filter((x) => x.slotKey.split(':')[1] === p.mealType).map((x) => Number(x.slotKey.split(':')[0]));
  const gap = (s: SlotDef) => (sameMeal.length ? Math.min(...sameMeal.map((d) => Math.abs(d - s.day))) : 0);
  return [...allowed].sort((a, b) => gap(b) - gap(a) || rank(a) - rank(b) || a.order - b.order)[0];
}
