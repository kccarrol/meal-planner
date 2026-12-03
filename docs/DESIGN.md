# Meal Planner: Design

**Status:** v1 (approved)
**Inputs:** [REQUIREMENTS.md](REQUIREMENTS.md) v3.2 · [PLAN.md](PLAN.md) v2.4
**Clickable mockups:** "Meal Planner – Screen Designs" canvas on claude.ai (private to the owner): https://claude.ai/artifact/KZQVUp25aFsuLjf89AoLtg
**Companion files:** [`src/data/schema.ts`](../src/data/schema.ts) (data schema, type-checked) · [`design/worked-examples.mjs`](design/worked-examples.mjs) (cost/health math, runnable)

---

## 1. Design principles
1. **Cash first, always visible.** Every plan, swap and recipe shows *new money spent*. True cost and health are shown beside it, never instead of it.
2. **Explain every choice in one line.** "Uses spinach expiring Wed · $1.18/serving · health 81."
3. **One-handed, one-tap.** Bottom navigation, 44 px+ touch targets, primary actions at the bottom of the screen.
4. **Safety is quiet but firm.** Nut-free and toddler-safety rules show as calm green chips and orange prep notes. They are never optional toggles mid-flow.
5. **Rough input is fine.** Onboarding and pantry checks use tap-to-select chips and have/low/out states, not forms.

## 2. Visual system

### 2.1 Color tokens (all text pairs measured ≥ 4.5:1)
| Token | Hex | Use | Contrast |
|---|---|---|---|
| `ink` | #1B1F1C | Primary text | 15.4:1 on `bg` |
| `muted` | #59615B | Secondary text, labels | 6.4:1 on white, 5.9:1 on `bg` |
| `bg` | #F6F6F2 | App background | |
| `surface` | #FFFFFF | Cards, sheets, nav | |
| `line` | #E2E4DE | Borders, dividers | |
| `green` | #1E6B45 | Brand, primary buttons, money, selected | White on green 6.5:1 |
| `green-ink` / `green-tint` | #14502F / #E6F2EA | "Nut-free", "From pantry", success | 8.2:1 |
| `orange-ink` / `orange-tint` | #8A3D0A / #FCEBDD | Expiring soon, toddler prep notes, "not bought" | 6.6:1 |
| `orange` | #A3480B | Solid warning state (e.g. "Low") | White on orange 6.0:1 |
| `blue-ink` / `blue-tint` | #1F4A73 / #E5EEF7 | Leftovers, batch cooking, "on list" | 7.8:1 |

Status colors always pair with a text label (never color alone). Orange and blue are used instead of red and green so they can be told apart with color blindness.

### 2.2 Type
- **Headings:** Space Grotesk 600–700: screen title 30 px, section 18 px, numbers 20–24 px.
- **Body/UI:** Inter 400–700: body 14–15 px, meta 12–13 px, labels 11–12 px uppercase, tracking 0.04–0.06em.
- Both from Google Fonts; bundled into the app for offline use (no runtime font fetch).

### 2.3 Shape and spacing
Radii: cards 14, buttons 10–12, chips 999, sheets 22 (top). Spacing on a 4 px grid; screen padding 20; gap between cards 10–16. Bottom nav 72 px; primary buttons 48–52 px tall.

### 2.4 Components (built once in M0/M3)
`ScreenHeader` · `SummaryCard` (cash · pantry used · health) · `MealCard` (slot, title, meta, tag, toddler note, outcome buttons) · `PlanSlotRow` (lock + swap) · `DayTabs` · `Chip` / `StatusChip` · `SegmentedControl` (have/low/out, batch size, stores) · `ChecklistRow` · `BottomSheet` · `BottomNav` · `Banner` (pantry check, backup reminder) · `EmptyState`.

## 3. Information architecture
```
Bottom nav:  Today │ Plan │ Shop │ Pantry │ Recipes        Settings: header icon on Today
Today ──► Recipe detail ──► Mark cooked
Plan  ──► Swap sheet │ Lock │ Regenerate │ Approve ──► Shop
Shop  ──► Store tabs ──► Check off ──► Done shopping ──► (Replan affected meals)
Pantry──► Add item sheet │ Pantry check mode │ Item detail
Recipes─► List/filter ──► Recipe detail ──► Edit │ Import (URL / paste) ──► Import review
First run: Welcome → Household → Allergies → Stores → Shopping day → Pantry checklist → Fridge/freezer → First plan
```

## 4. Screens

Drawn on the canvas (all clickable; nav and buttons work):

| Screen | Key content | Interactions shown | States still to draw |
|---|---|---|---|
| **Today** | Week summary (cash $78.40 · pantry used $23.60 · health 78); 5 meal cards; "Use soon" list | Cooked / Skipped / Ate out → confirmation + Undo | Empty (no plan yet → "Make my first plan"), end-of-week reconciliation prompt |
| **Week Plan** | Cash / true cost / health; 7 day tabs Sat→Fri; slot rows with tags | Pick day, lock/unlock, open swap, regenerate (shows lock count), approve → Shop | Generating (progress), infeasible (blocking rule banner) |
| **Swap sheet** | Current meal + 4 ranked alternatives showing change in cost/week, health and time, with a one-line why | Select, "Use this meal", close | No alternatives |
| **Recipe detail** | New spend / per serving / health; allergen chips (Nut-free ✓ verified); toddler note; ingredients marked In pantry / Use by / On list; steps | Batch size "Tonight" vs "+ Thu lunch" changes quantities and spend; Mark as cooked | Unverified recipe (unmatched lines → "Not checked for nuts") |
| **Shopping** | Store tabs with item count and total; second-store note; aisle groups; in-cart total | Check off (strike-through, running total), switch store, Done shopping → not-bought summary | Price-entry sheet on check-off; empty list |
| **Pantry** | Item count and value; pantry-check banner; search; location filter; expiry/leftover badges; have/low/out for spices | Filter, set have/low/out ("Low" → added to next list) | Add-item sheet, pantry-check swipe mode, item detail/edit |
| **Onboarding (step 5)** | Progress; "What do you already have?"; grouped chips | Toggle chips, count updates, Continue | Steps 1–4, 6–7 |
| **Settings** | Household (breastfeeding toggle → 2,800 kcal; baby "eats planned meals" toggle); health-weight slider; routine; backup; disclaimer | Toggles, slider, Export | Edit person sheet, stores editor, schedule editor |

**Screens specified but not yet drawn** (to draw before or during the milestone that builds them):
- **Recipes list** (M4): search; filters for meal type, cuisine, packable, nut-free, ≤ 15/45 min, favorites; rating chips.
- **Import review** (M7): parsed lines, each with a matched ingredient or **"Unmatched: tap to map"**. While any line is unmatched, a banner says "Not checked for nuts: can't be used for daycare lunch".
- **Pantry check mode** (M3): one item per card; Keep / Adjust / Gone; progress "4 of 6".
- **End-of-week reconciliation** (M6): list of meals still "planned" with Cooked (default) / Skipped.
- **Add item sheet** (M3): ingredient autocomplete → amount + unit → location → expiry (prefilled, marked "estimated").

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

## 6. Data schema
The full schema is in [`src/data/schema.ts`](../src/data/schema.ts) (passes `tsc --strict`). Highlights:
- **Money in cents, quantities in base units, dates as local ISO strings.**
- `RecipeFacts` (allergens, `verified`, `nutFree`, hazards, nutrition) is **computed, never stored**, so allergen safety can't go stale.
- Dexie v1 indexes: `DEXIE_SCHEMA_V1` (compound `[ingredientId+storeId]` for price lookups, `[planId+date]` for the plan grid).
- **Planner worker API:** `PlanRequest` → `PlanResponse`. It returns either a plan with totals and warnings, or `{ ok: false, blockingRule, closest }`, so the UI can show which rule blocked the plan.

## 7. Accessibility and content rules
- Real `<button>`, `<a>`, `<input>` + `<label>`. Day tabs use `role="tab"`; have/low/out and batch size use `role="radio"`; the swap sheet uses `role="dialog"`.
- Icon-only buttons have `aria-label` (Lock this meal / Swap this meal / Add item).
- Touch targets ≥ 44 px. Text ≥ 11 px, and only for labels.
- Copy: plain words, dollar amounts with cents, days as "Wed" rather than dates where possible; no jargon such as "drawdown" in the UI ("pantry used" instead).
- Disclaimer in Settings and the first-run summary: general guidance, not medical advice; check product labels.

## 8. Decisions and open questions
| Item | Status |
|---|---|
| Visual system (§2) and mockups | **Approved** |
| Bottom-nav IA with Settings in the header (§3) | **Approved** |
| Final cost model with no double count (§5) | **Fix applied**; PLAN updated to v2.4 |
| Bulk buys | **Save long-term by default** (carryover 0.8); a **Cash-tight week** switch on the Plan screen sets carryover to 0 for that plan only |
| Remaining screens (§4 list) | Drawn just before their milestone |
