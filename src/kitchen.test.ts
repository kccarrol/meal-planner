import { describe, expect, it } from 'vitest';
import { cheapestBuy, findFood, friendly, toBase } from './foods';
import { cook, estimateExpiry, makePrices, recipeParts, shoppingList, stockOf } from './kitchen';
import type { PantryItem } from './types';

const item = (name: string, x: Partial<PantryItem> = {}): PantryItem => ({ id: name, name, ...x });

describe('foods', () => {
  it('finds the built-in food for an ingredient name', () => {
    expect(findFood('boneless skinless chicken breasts')?.id).toBe('chickenBreast');
    expect(findFood('diced tomatoes')?.id).toBe('dicedTomatoes');
    expect(findFood('shredded cheddar')?.id).toBe('cheddar');
    expect(findFood('dragonfruit jam glaze')?.id).toBe('jam');
    expect(findFood('unobtainium')).toBeUndefined();
  });
  it('converts units', () => {
    const milk = findFood('whole milk')!;
    expect(toBase(1, 'cup', milk)).toBeCloseTo(236.6);
    expect(toBase(1, 'lb', milk)).toBeUndefined(); // weight of a liquid: can't tell
    expect(toBase(1, 'dozen', findFood('eggs')!)).toBe(12);
    expect(friendly(680, 'g')).toEqual({ qty: 1.5, unit: 'lb' });
    expect(friendly(3785, 'ml')).toEqual({ qty: 1, unit: 'gallon' });
  });
  it('buys the cheapest packs that cover the need', () => {
    const beef = findFood('ground beef')!; // 1 lb $5.49, 3 lb $14.99
    expect(cheapestBuy(beef, 400)).toMatchObject({ count: 1, cents: 549 });
    expect(cheapestBuy(beef, 1200)).toMatchObject({ count: 1, cents: 1499 });
  });
});

describe('shoppingList', () => {
  const prices = makePrices([]);
  it('adds up, subtracts what the pantry has, and prices whole packs', () => {
    const list = shoppingList([
      { title: 'Oats', ingredients: ['2 cups rolled oats', '2 cups whole milk', '2 bananas'], scale: 2 },
      { title: 'Smoothie', ingredients: ['1 banana', '1 cup whole milk', '1 tbsp honey (optional)', '1 cup water'], scale: 1 }
    ], [item('milk', { qty: 1, unit: 'cup' }), item('oats')], prices);
    expect(list.map((l) => l.name)).toEqual(['bananas', 'whole milk']);
    const milk = list[1]!;
    expect(milk.amount).toBe('4 cups');       // 5 cups needed, 1 at home
    expect(milk.buy).toBe('1 × half gallon');
    expect(milk.cents).toBe(269);
    expect(milk.recipes).toEqual(['Oats', 'Smoothie']);
    expect(list[0]).toMatchObject({ buy: '5 × 1 loose', cents: 125 });  // cheaper than a bunch of 6 at $1.49
  });
  it('lets a general pantry name cover a specific food', () => {
    const list = shoppingList([{ title: 'T', ingredients: ['2 lb chicken thighs', '1 cup oat milk'], scale: 1 }], [item('chicken'), item('milk')], prices);
    expect(list).toEqual([]);
  });
  it('counts an item with no amount, or a staple, as enough', () => {
    const list = shoppingList([{ title: 'T', ingredients: ['3 cups rice', '2 tsp salt', '1 tsp ground cumin'], scale: 1 }],
      [item('rice'), item('salt', { qty: 1, unit: 'tsp' })], prices);
    expect(list.map((l) => l.name)).toEqual(['ground cumin']);
  });
  it('uses your prices, and leaves unknown items unpriced', () => {
    const beef = findFood('ground beef')!;
    const mine = makePrices([{ key: `${beef.id}:${beef.packs[0]!.qty}`, cents: 400 }, { key: 'item:kombucha', cents: 799 }]);
    const list = shoppingList([{ title: 'T', ingredients: ['1 lb ground beef', '1 bottle kombucha', '1 unobtainium'], scale: 1 }], [], mine);
    expect(list.map((l) => [l.name, l.cents])).toEqual([['ground beef', 400], ['kombucha', 799], ['unobtainium', undefined]]);
  });
  it('says what goes into the pantry once bought', () => {
    const [beef] = shoppingList([{ title: 'T', ingredients: ['1 lb ground beef'], scale: 1 }], [], prices);
    expect(beef!.stocked).toEqual({ qty: 1, unit: 'lb' });
  });
});

describe('stock', () => {
  it('keeps the soonest use-by date', () => {
    const s = stockOf([item('spinach', { qty: 5, unit: 'oz', expires: '2026-12-10' }), { ...item('baby spinach', { qty: 5, unit: 'oz', expires: '2026-12-08' }), id: 'b' }]);
    expect(s.get('spinach')).toMatchObject({ expires: '2026-12-08', names: ['spinach', 'baby spinach'] });
  });
  it('estimates use-by dates from how long food keeps', () => {
    expect(estimateExpiry('ground beef', new Date(2026, 11, 6))).toBe('2026-12-08');
    expect(estimateExpiry('canned black beans', new Date(2026, 11, 6))).toBe('2028-12-05'); // unopened
    expect(estimateExpiry('unobtainium')).toBeUndefined();
  });
});

describe('cook', () => {
  it('takes ingredients out of the pantry, oldest first, in each item\'s own unit', () => {
    const pantry = [
      item('ground beef', { qty: 1, unit: 'lb', expires: '2026-12-09' }),
      { ...item('ground beef', { qty: 1, unit: 'lb', expires: '2026-12-07' }), id: 'old' },
      item('whole milk', { qty: 1, unit: 'gallon' }),
      item('rice'),
      item('salt', { qty: 10, unit: 'tbsp' })
    ];
    const { update, remove } = cook(recipeParts(['1.5 lb ground beef', '2 cups whole milk', '1 cup rice', '1 tsp salt']), 1, pantry);
    expect(remove).toEqual(['old']);
    expect(update.map((i) => [i.id, i.unit])).toEqual([['ground beef', 'lb'], ['whole milk', 'gallon']]);
    expect(update[0]!.qty).toBeCloseTo(0.5);
    expect(update[1]!.qty).toBeCloseTo(0.875, 1); // 2 cups out of a gallon
  });
  it('uses up a pantry item with a general name', () => {
    expect(cook(recipeParts(['2 cups shredded chicken']), 1, [item('chicken', { qty: 3, unit: 'cup' })]).update[0]!.qty).toBe(1);
  });
  it('scales with the household', () => {
    const { update } = cook(recipeParts(['8 eggs']), 0.5, [item('eggs', { qty: 12 })]);
    expect(update[0]!.qty).toBe(8);
  });
});
