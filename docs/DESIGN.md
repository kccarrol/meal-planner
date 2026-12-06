# Meal Planner: Design

**Status:** v1.3 (blue theme and reference-UI refresh applied)
**Inputs:** [REQUIREMENTS.md](REQUIREMENTS.md) v3.2 · [PLAN.md](PLAN.md) v2.4
**Clickable mockups:** "Meal Planner – Screen Designs" canvas on claude.ai (private to the owner): https://claude.ai/artifact/KZQVUp25aFsuLjf89AoLtg
**Companion files:** [`src/data/schema.ts`](../src/data/schema.ts) (data schema, type-checked) · [`design/worked-examples.mjs`](design/worked-examples.mjs) (cost/health math, runnable)

---

## 1. Design principles
1. **Cash first, always visible.** Every plan, swap and recipe shows *new money spent*. True cost and health are shown beside it, never instead of it.
2. **Explain every choice in one line.** "Uses spinach expiring Wed · $1.18/serving · health 81."
3. **One-handed, one-tap.** Bottom navigation, 44 px+ touch targets, primary actions at the bottom of the screen.
4. **Safety is quiet but firm.** Nut-free and toddler-safety rules show as calm violet chips and orange prep notes. They are never optional toggles mid-flow.
5. **Rough input is fine.** Onboarding and pantry checks use tap-to-select chips and have/low/out states, not forms.

## 1a. Simplicity rules (from the ease-of-use review)
1. **One money number per screen.** "$78.40 groceries" is the headline. Everything else is a plain sentence ("Used $23.60 of food you had"). True cost appears only under "How is this worked out?".
2. **Health is a word, not a score:** Great (85+), Good (70–84), Fair (55–69), Needs work (< 55). Scores stay internal and appear only in tests.
3. **Zero taps on a normal day; one short check a week.** Meals are assumed made once their day passes, so the pantry stays roughly right. On Saturday morning, before the new plan, a "How did last week go?" screen lists the unticked meals, all pre-set to "Made"; change only the misses and tap "Looks right". Ticking a meal during the week confirms it early. "Didn't make it", "We ate out" and "Swap" also sit behind a ⋯ button.
4. **No icon-only actions in lists.** Tap a meal → three labeled choices: **Swap · Keep this · Recipe**.
5. **Everyday words:** "Keep this" (not lock), "Shuffle the rest" (not regenerate), "Tight week" (not cash-tight / carryover 0), "Saves $1.10" / "Costs $0.60 more" (not deltas), "Healthier / About the same / Less healthy" (not points), "Mark as made" (not cooked/deduct).
6. **The planner decides details** (batch size, package size, store split); the user sees the result in a sentence and can swap.
7. **Never interrupt shopping.** No price prompt on check-off; estimated prices can be corrected by tapping them, and are mentioned once after "Done shopping".
8. **Setup in 4 steps:** Who's eating · Allergies & foods to avoid · Shopping (one store to start, day) · What you have. Calorie levels default sensibly; the only diet question is "Is anyone breastfeeding?".

## 2. Visual system

### 2.1 Color tokens (all text pairs measured ≥ 4.5:1)
v1.3 (Dec 2026) moved the brand from green to a light **baby blue**, taking ideas from four reference UIs: a light smart-home app (pale blue page, white cards with soft shadows, a blue gradient summary card, a floating nav with a filled pill for the current tab), a dark dashboard (donut progress, big numbers), a dark travel app (pill buttons) and a to-do list (each item its own rounded row). Blue used to mean "information", so information moved to **violet**.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `ink` | #13202E | Primary text | 15.5:1 on `bg` |
| `muted` | #5A6472 | Secondary text, labels | 6.0:1 on white, 5.4:1 on `bg` |
| `bg` | #EAF4FD | App background (pale baby blue) | |
| `surface` | #FFFFFF | Cards, sheets, nav | |
| `line` / `line-soft` | #D5E7F8 / #E4F0FB | Card borders, dividers (decorative only) | |
| `control` | #7C8798 | Outlines of things you tap: empty check circles, switch tracks when off, inputs | 3.6:1 on white, 3.3:1 on `bg` (non-text ≥ 3:1) |
| `brand` | #62B3F4 | Baby-blue fills: primary buttons, selected chips and segments, current tab, switch on, checked circles | Too light for white text, so text on it is `on-brand` |
| `on-brand` | #082440 | Navy text and ticks on `brand` fills and the summary card | 6.9:1 on `brand` |
| `brand-edge` | #3389D8 | Outline of `brand` fills (switch track, ticked circles, selected option card) and the progress ring | 3.7:1 on white, 3.3:1 on `bg` |
| `brand-text` | #1769C0 | Blue words, links, focus ring | 5.5:1 on white, 4.9:1 on `bg` |
| `hero-from` → `hero-to` | #A8D8FB → #5AAEF2 | The summary card's gradient (same in both themes) | `on-brand` 10.4:1 → 6.6:1 |
| `on-brand-muted` | #123D68 | Secondary text on the summary card | 7.3:1 on `hero-from`, 4.6:1 on `hero-to` |
| `brand-wash` | #EEF7FF | Background of a selected option card (with a 2 px `brand-edge` border), a ticked shopping row | |
| `brand-ink` / `brand-tint` | #0E4C8C / #D6ECFD | "Made", "Kept", "In pantry", "Saves $x", success banners | 7.0:1 |
| `orange-ink` / `orange-tint` | #8A3D0A / #FCEBDD | Needs attention: use soon, costs more, not bought, didn't make it | 6.6:1 |
| `orange` | #A3480B | Solid warning state (e.g. "Low") | White on orange 6.0:1 |
| `info-ink` / `info-tint` | #5B3FA6 / #EFEAFB | Information and tips: toddler notes, leftovers, "Nut-free", "Freeze some", "Before you shop", backup reminder | 6.6:1 |

Status colors always pair with a text label (never color alone). Orange stays the only warning color, so it stands apart from both blue and violet.

**One meaning per color.** Blue = yours, saved, done, or the main action. Orange = needs attention soon. Violet = good to know, no action needed. Grey chips = plain facts (time, allergens, spice level). A tip must never be orange, or real warnings stop standing out.

**Elevation.** Light theme: cards, chips and secondary buttons sit on the page with a soft blue-grey shadow (`shadow-card`) and a faint `line` border; primary buttons and the summary card cast a soft baby-blue shadow (`shadow-hero`); the nav floats (`shadow-nav`). The shadows are CSS variables, so the dark theme turns them off.

### 2.1a Dark theme (follows the phone's setting)
Same roles, values tuned for a dark screen. Text pairs ≥ 4.5:1; control outlines ≥ 3:1.

| Token | Dark hex | Contrast |
|---|---|---|
| `bg` / `surface` / `line` / `line-soft` | #11161D / #1A212B / #2C3541 / #232B36 | |
| `ink` / `muted` | #E8EDF3 / #A3AEBD | 13.8:1 / 7.2:1 on `surface` |
| `control` | #6B7684 | 3.5:1 on `surface` |
| `brand` / `brand-edge` (fills, buttons) | #6CB8F5 | `on-brand` navy on it 7.3:1; 7.6:1 against `surface` |
| `brand-text` (blue words, links) / `brand-ink` / `brand-tint` | #8CC8F8 / #9CCFF9 / #15304A | 9.1:1 on `surface` |
| `orange-ink` / `orange-tint` | #F4B183 / #3A2414 | 8.0:1 |
| `info-ink` / `info-tint` | #C5B5F2 / #241D3A | 8.6:1 |

In code, blue words use the `brand-text` token and blue fills use `brand`, so one class works in both themes.

Dark theme rules: no pure black (it smears on OLED when scrolling); cards are lighter than the background instead of using shadows; the baby-blue summary card keeps its gradient, and text on baby-blue fills stays navy.

### 2.2 Type
- **Headings:** Space Grotesk 600–700: screen title 30 px, section 18 px, numbers 20–24 px.
- **Body/UI:** Inter 400–700: body 14–15 px, meta 12–13 px, labels 11–12 px uppercase, tracking 0.04–0.06em.
- Both from Google Fonts; bundled into the app for offline use (no runtime font fetch).

### 2.3 Shape and spacing
Radii: cards 20 (`rounded-card`), summary card 24 (`rounded-hero`), inputs 16, buttons, chips and segmented controls 999 (pills), sheets 28 (top). Spacing on a 4 px grid; screen padding 20; gap between cards 8–16. The bottom nav is a floating rounded bar (26 radius, 60 px tabs) inset 12 px from the sides and 8 px plus the phone's bottom safe area (`env(safe-area-inset-bottom)`) from the bottom; the current tab is a filled baby-blue tile with navy text. Primary buttons 48–52 px tall. One large blue block per screen at most (the summary card or the main button), so the eye knows where to go.

### 2.4 Components (built once in M0/M3)
`ScreenHeader` · `SummaryCard` (cash · pantry used · health) · `MealCard` (slot, title, meta, tag, toddler note, outcome buttons) · `PlanSlotRow` (lock + swap) · `DayTabs` · `Chip` / `StatusChip` · `SegmentedControl` (have/low/out, batch size, stores; a pill track whose selected option is a filled `brand` pill with navy `on-brand` text; a warning choice such as Low, Out or Didn't fills `orange` with white text instead) · `ProgressRing` (donut beside the shopping total; decorative, the text says the same) · `Switch` (48 × 28 track, `role="switch"`, used for every on/off setting instead of a checkbox) · `ChecklistRow` · `BottomSheet` · `BottomNav` · `Banner` (pantry check, backup reminder) · `EmptyState`.

## 3. Information architecture
```
Bottom nav:  Today │ Plan │ Shop │ Pantry │ Recipes        Settings: header icon on Today
Today ──► Recipe detail ──► Mark cooked
Plan  ──► Plan a week: This week → Dishes you want → Your plan → Shopping list ──► Shop
      ──► Day ──► Meal: Swap │ Keep this │ Recipe ; Shuffle the rest ; Looks good ──► Shop
Shop  ──► Store tabs ──► Check off ──► Done shopping ──► (Replan affected meals)
Pantry──► Add item sheet │ Pantry check mode │ Item detail
Recipes─► List/filter ──► Recipe detail ──► Edit │ Import (URL / paste) ──► Import review
First run (4 steps): Who's eating → Allergies & foods to avoid → Shopping (store, day) → What you have → first plan
```

## 4. Screens

Drawn on the canvas (all clickable; nav and buttons work):

| Screen | Key content | Interactions shown | States still to draw |
|---|---|---|---|
| **Today** | The week's meals still to eat, by kind, eat-soon first ("Eat in the next 2 days: spinach"); Done today; "Use soon" | Round check to mark one made; ⋯ → Didn't make it / We ate out / Swap | No plan yet ("Plan my first week"); shopping-day card ("1. Check the plan 2. Shop") |
| **Week Plan** | Same headline; "How is this worked out?"; **Tight week** switch; the week's meals as a list by kind (not tied to days), eat-soon notes first; Prep day list | Tap a dish → Swap / Keep this / Recipe; Shuffle the rest; "Looks good · make my list" | Generating; can't-plan message naming the blocking rule |
| **Swap sheet** | 4 best alternatives with "Saves $x / Costs $x more", a health word, time and a one-line reason | Select, Use this meal, close | No alternatives |
| **Recipe detail** | One summary line; allergen chips; toddler note; ingredients marked In pantry / Use by / On list (already sized by the planner); steps | Mark as made | Unverified recipe ("Not checked for nuts") |
| **Shopping** | Store tabs; aisles; in-cart total | Check off; switch store; Done shopping → one message (not bought / prices still estimated) | Empty list |
| **Pantry** | Count and value; weekly check banner; search; location filter; badges; have/low/out for spices | Filter; set have/low/out | Add-item sheet; pantry-check mode |
| **Setup (last step)** | "What do you already have?" chips | Toggle; "Plan my first week" | Steps 1–3 |
| **Settings** | Household toggles; **Cheaper ↔ Healthier** slider (word + "$x extra a day"); routine; backup; disclaimer | Toggles, slider, Export | Edit sheets |

**Screens specified but not yet drawn** (to draw before or during the milestone that builds them):
- **Recipes list** (M4, built): search; meal-type control; a scrolling row of filter chips (favorites, 15/45 min, packable, nut-free, cuisine) with the active ones repeated under the count; rows show meal · hands-on time · calories, cost per serving on the right, and tags for Favorite / Not planned / Not checked for nuts / Yours.
- **Import review** (M7): parsed lines, each with a matched ingredient or **"Unmatched: tap to map"**. While any line is unmatched, a banner says "Not checked for nuts: can't be used for daycare lunch".
- **Pantry check mode** (M3): one item per card; Keep / Adjust / Gone; progress "4 of 6".
- **Shopping-day card** on Today (M6): "It's shopping day: 1. Check the plan 2. Shop".
- **Setup steps 1–3** (M3): who's eating, allergies & foods to avoid, shopping.
- **Add item sheet** (M3): ingredient autocomplete → amount + unit → location → expiry (prefilled, marked "estimated").

## 4a. Design review: meal-prep additions (Dec 2026)

The canvas gained screens and settings taken from the household's existing meal-prep habits (tuna once a week, no egg salad, a vegetable with every dinner, a Sunday prep session, smoothies, a monthly warehouse-club trip). Each was checked against the goals in REQUIREMENTS §1 (hard rules → cost → health → variety) and the v1 scope.

| Addition | Fits the goals? | Decision |
|---|---|---|
| **House rules** (Settings) | Yes: hard rules and variety preferences the household already follows | **Built.** `Settings.houseRules`: weekly cap per ingredient (canned tuna 1), at most 2 different lunch/dinner recipes per protein, a frozen-veg side for dinners with under 1 produce serving per serving, and a soft $1 nudge toward one weeknight dinner with ≤ 20 hands-on minutes. Meals the user keeps don't count ("unless you pick it yourself"). Caps and the protein limit are hard rules, like the weekly dinner cap |
| "Reuse ingredients before buying new ones" switch | No: this *is* the true-cost model (priority 2); switching it off would mean ignoring cost | **Dropped** from the design |
| "Never plan" list | Duplicates the existing "Don't plan this" rating (PLAN-8) | **Built as a view of disliked recipes** with "Allow again", not a second list |
| **Freeze cooked meals** (off) | Yes, with a change: PLAN §4.5 let the planner freeze leftovers (already deferred to v1.1). The household doesn't freeze cooked food | **Built** as `Settings.freezeCookedMeals` (default off). The v1.1 leftover-freezing move only runs when it is on. Raw food in the freezer is unaffected. Canvas screens no longer freeze the chili |
| **Sunday prep** screen | Yes: PLAN-18 already encourages weekend batch cooking, and Sunday is day 2 of the Sat→Fri week | **Built in M5b** as a section of the Week Plan (a full prep-session screen with timings can follow in M6): it is a view of the plan (batch dinners, assembled-ahead bakes, packed lunches, make-ahead breakfasts), so it needs the plan screens. Every item must respect `leftoverShelfLifeDays` (review found a Friday daycare lunch packed on Sunday, 5 days ahead; fixed on the canvas) |
| **Daily smoothie** slot | Partly: PLAN-1 and the calorie shares (PLAN §4.3) assume 4 slots | **Built**, off by default (`Settings.dailySmoothie`). When on, a smoothie slot follows breakfast each day and takes only smoothie recipes (meal type `smoothie`; 3 nut-free starter smoothies). Smoothies are their own meal and are never planned as a snack. Fixed portion: 10% of an adult's day, 6% of a toddler's (milk already covers much of it); the gap-closing snack may then shrink to ¼ of its usual size so the toddler stays inside the calorie band |
| **Monthly bulk trip** | No, for v1: the plan horizon is one week, mid-week trips are out of scope, and the cost model already buys a bigger pack when the extra keeps and saves money (example E5) | **v2 candidate** (PLAN §11). The canvas artboard is marked as a proposal |

## 5. Planner model: final definitions (corrects PLAN v2.3)

Working through the examples found a **double count** in PLAN §4.1: purchased surplus that spoils was charged once through the package price and again as waste. The final model separates *money* from *preferences*:

```
trueCost   = cashSpent
           + Σ drawdown(owned food used that keeps ≥ 4 days past plan end) × carryover (0.8)
           − Σ credit(purchased surplus that keeps ≥ 4 days past plan end) × carryover (0.8)
                                                     ← real money; shown to the user

score      = trueCost
           + wasteAversion (0.5) × value of OWNED food that spoils unused   ← preference, not cash
           + Σ_day healthWeight ($1.50) × (100 − calorie-weighted day score) / 100
           + variety penalties − favorite bonuses          ← all in dollars; lower is better
```
- Purchased surplus that spoils gets **no credit**. That alone prices the waste, so there is no extra term (example E3).
- Owned food about to spoil costs **$0** to use. Leaving it to spoil costs a **$0.90 penalty per $1.80** of food: a nudge, not money (E2).
- **Cash-tight week:** setting the carryover factor to 0 makes the planner minimize cash at the till only (E5).

### 5.2 Health score partial credit (M1, `src/domain/health.ts`)
Full marks per PLAN §4.2; below full marks the score falls in a straight line:

| Component | Full | Zero |
|---|---|---|
| Macro balance (each of carbs, fat, protein; averaged) | inside the age range | 10 percentage points outside it |
| Produce | ≥ 5 servings (80 g adult, 40 g ages 1–3; juice ≤ 1) | none |
| Sodium | ≤ age limit | 2 × the limit |
| Added sugar | ≤ 10% of calories | 25% |
| Processing | ≤ 20% of calories from NOVA 4 | 60% |

Ages 4–18 use carbs 45–65%, fat 25–35%, protein 10–30%. The word shown is Great ≥ 85, Good ≥ 70, Fair ≥ 55, else Needs work.

### 5.1 Worked examples (from `design/worked-examples.mjs`, all assertions pass)
| # | Situation | Result |
|---|---|---|
| E1 | 1 lb owned dried beans vs 4 cans | Owned: $1.20 drawdown · Canned: $3.60 cash → use owned (weekend batch, since it takes hours) |
| E2 | Owned spinach ($1.80) expiring Wed, plan ends Fri | Use it: $0.00 · Let it spoil: $0.90 waste penalty |
| E3 | Buy a 10 oz bag ($1.80), need 7 oz, rest spoils | True cost $1.80 (no credit, no double count) |
| E4 | Buy 5 lb rice ($4.50), need 2 lb | Credit $2.16 → true cost $2.34 |
| E5 | Need 3 lb chicken: 3 × 1 lb ($6.87) vs 5 lb family pack ($7.45, extra frozen) | Family pack true cost $5.07 wins, but is **$0.58 more at the till**. In a cash-tight week, the small packs win |
| E6 | Day scores 80 / 76 / 70 for 2,800 / 2,400 / 1,000 kcal people | Household score 76.84 → penalty $0.35 |
| E7 | Stir-fry swap: +$3.20, day health +6 | Health worth $0.09 → net +$3.11 → not chosen automatically (shown in Swap with a reason) |
| E8 | Pasta bake dinner (420 kcal/serving) | 980 + 840 + 250 = 2,070 kcal → 4.93 servings → scale 0.82 of a 6-serving recipe |

All eight also run against the real code in `src/domain/worked-examples.test.ts`.

## 6. Data schema
The full schema is in [`src/data/schema.ts`](../src/data/schema.ts) (passes `tsc --strict`). Highlights:
- **Money in cents, quantities in base units, dates as local ISO strings.**
- `RecipeFacts` (allergens, `verified`, `nutFree`, hazards, nutrition) is **computed, never stored**, so allergen safety can't go stale.
- Dexie v1 indexes: `DEXIE_SCHEMA_V1` (compound `[ingredientId+storeId]` for price lookups, `[planId+date]` for the plan grid).
- **Planner worker API:** `PlanRequest` → `PlanResponse`. It returns either a plan with totals and warnings, or `{ ok: false, blockingRule, closest }`, so the UI can show which rule blocked the plan.

## 7. Accessibility and content rules
- Real `<button>`, `<a>`, `<input>` + `<label>`. Day tabs use `role="tab"`; have/low/out and batch size use `role="radio"`; the swap sheet uses `role="dialog"`.
- Icon-only buttons have `aria-label` (Mark as made / More options / Settings / Add item).
- Touch targets ≥ 44 px. Text ≥ 11 px, and only for labels.
- Outlines of controls use `control` (≥ 3:1). Keyboard focus shows a 3 px `brand-text` ring with a 2 px gap (`brand-ink` in dark theme).
- Respect "reduce motion": no slide-in animations when it is on.
- Copy: plain words, dollar amounts with cents, days as "Wed" rather than dates where possible; no jargon such as "drawdown" in the UI ("pantry used" instead).
- Disclaimer in Settings and the first-run summary: general guidance, not medical advice; check product labels.

## 8. Decisions and open questions
| Item | Status |
|---|---|
| Visual system (§2) and mockups | **Approved** |
| Bottom-nav IA with Settings in the header (§3) | **Approved** |
| Final cost model with no double count (§5) | **Fix applied**; PLAN updated to v2.4 |
| Bulk buys | **Save long-term by default** (carryover 0.8); a **Cash-tight week** switch on the Plan screen sets carryover to 0 for that plan only |
| Color review (v1.2): one meaning per color, `control` token, switches, dark theme | **Applied** to tokens, mockups and `src/styles.css` |
| Text on baby blue (v1.3) | **Decided: navy, not white.** White on #62B3F4 is 2.3:1 and fails §7; navy is 6.9:1. The pale page, gradient and tints carry the light look |
| Blue theme (v1.3): brand green → baby blue (navy text on blue fills, as white text on baby blue would be unreadable), information blue → violet, soft-shadow cards, pill controls, floating nav, gradient summary card, shopping progress ring and row cards | **Applied** to `src/styles.css` and components; the canvas mockups are recolored to match (baby-blue fills with navy text, violet tips) |
| Remaining screens (§4 list) | Drawn just before their milestone |
| Meal-prep additions (§4a) | House rules, Never plan, Freezer, Daily smoothie and Sunday prep (as a Week Plan section) **built**; monthly bulk trip **v2** |
| Week Plan (M5b) | **Built**: Shuffle the rest and Looks good sit side by side in a bar above the tabs; Swap cards show the price change, a health word and the meal's one-line reason; generating and can't-plan states as drawn |
| Shop, Today (M6) | **Built**: round check-off circles, prices tap to correct and are only talked about after Done shopping; Today's round Mark as made tick with a ⋯ sheet for the other outcomes; the shopping-day card; How did last week go? as a sheet of four-way choices pre-set to Made |
| Barcode scan (M8) | **Built**: Scan a barcode at the top of the Pantry's Add sheet; camera view with a guide line, or type the number; then a product card (name · brand · size · source), label warnings, the guessed ingredient with Change, Each package × How many; unknown products go to name search and are remembered |
| Import (M7) | **Built**: Import next to + New on Recipes; Paste text / From a website switch; the review is the recipe editor with a "Check it over" note and Pick buttons on unrecognized lines; website import without a helper explains it and links to Settings |
