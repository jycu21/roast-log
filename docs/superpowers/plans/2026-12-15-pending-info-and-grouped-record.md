# Pending info list and grouped record page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pending roasts show as "Pending info" cards that open the record page. A blank roasted weight is a valid finished state, shown as "Not weighed". The record page groups weights together and each roast moment's time + BT together.

**Architecture:** UI only. There are no server, contract or data changes. The pending list drops its inline weight saving. The record page regroups its existing `field()` and `milestone()` inputs into two labelled cards. A display helper supplies the "Not weighed" text.

**Tech Stack:** React 19 + TanStack Router, Vitest + Testing Library, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-15-pending-info-and-grouped-record-design.md`

## Global Constraints

- No change under `api/`, `worker/`, `migrations/` or `src/shared/api/contracts.ts`.
- Copy: the tag reads "Pending info"; a blank weight on a finished roast reads "Not weighed"; a draft with a blank weight still reads "—".
- Keep every existing input's accessible label: "Green weight · g", "Roasted weight · g", "Actual charge BT · °C", "Turning point time", "Turning point BT · °C", "Dry end", "Dry end BT · °C", "First crack", "First crack BT · °C", "Drop", "Drop BT · °C", "Whole bean", "Ground".
- Before pushing, run `pnpm typecheck`, `pnpm test`, `pnpm deps:check` and `pnpm test:worker`. Push to `origin main` ships the 5 unpushed local commits too (approved).

## Review Focus

- A visitor who can't edit taps a pending card → opens `/roasts/$id` (read-only), as today. Test in Task 1.
- A roasted weight ≥ the green weight, typed on the record page → the save shows "Roasted weight must be less than 1000 g." (the server error), now that the pending page's client-side check is gone. Test in Task 2.
- Finishing with a blank roasted weight → the roast leaves the pending list with `roastedGrams: null`, and the log shows "Not weighed". Test in Task 3.
- A draft opened on the roast page with a blank weight → "—", not "Not weighed". Test in Task 3 (helper).
- The turning-point inputs, previously inside `<details>`, must still save `turningPointSeconds` / `turningPointTempC`. Test in Task 2.

---

### Task 1: Pending list becomes "Pending info" cards

**Files:**
- Modify: `src/features/pending/lib/pending.ts` (remove `PendingStatus`, `pendingStatus`; rewrite `pendingLine`)
- Modify: `src/features/pending/components/pending-page.tsx` (cards become links; remove `weighed`, `typed`, `saved`, `attempts`, `store`, weight input, loss and hint)
- Test: `src/features/pending/lib/pending.test.ts`, `src/features/plans/components/plan-record.test.tsx`

**Interfaces:**
- Produces: `pendingLine(roasts: readonly unknown[], day: string | null): string`, e.g. `"12 Dec · 3 roasts pending"` and `"1 roast pending"`.

- [ ] **Step 1: Update the unit tests.** In `pending.test.ts`, delete the "needs a weight, then details" test and replace the label-line test with:

```ts
it("writes the label line", () => {
  expect(pendingLine([{}, {}, {}], "2026-12-12")).toBe("12 Dec · 3 roasts pending");
  expect(pendingLine([{}], null)).toBe("1 roast pending");
});
```

- [ ] **Step 2: Update the flow test** "plans, quick-records the roast, weighs it and finishes the details" in `plan-record.test.tsx`. After landing on `/pending`: expect `screen.getByText("Pending info")`; expect `screen.queryByLabelText("Roasted weight · g")` to be null; expect `screen.getByText("1 roast pending")`; then click `screen.getByRole("link", { name: /R-001/ })` and expect the heading "R-001". Move the weighing onto the record page: type `1000` in "Roasted weight · g", click "Save & finish later", expect the alert "Roasted weight must be less than 1000 g.", clear it, type `862`, and continue the existing assertions (`13.80%` and the final `roastedGrams: 862`). Replace the old `Finish details · 1` entry point with the card click (keep one assertion that the `Finish details · 1` link exists).

- [ ] **Step 3: Add the visitor test** to `plan-record.test.tsx`: with edits off (use whatever the file's existing can't-edit setup is; if there is none, mock `useCanEdit` to return false the way other tests in `src/test/` do), the R-001 card link's `href` is `/roasts/<id>`, not `/roasts/<id>/record`.

- [ ] **Step 4: Run and see them fail**

Run: `pnpm vitest run src/features/pending src/features/plans/components/plan-record.test.tsx`
Expected: FAIL on "Pending info", "1 roast pending" and the label line.

- [ ] **Step 5: Implement.** `pendingLine` joins `shortDay(day)` (when not null) and `` `${n} ${n === 1 ? "roast" : "roasts"} pending` `` with " · ". In `PendingPage`, each roast is one `<Link>` card (to `/roasts/$roastId/record` with `search={{ pending: true }}` when `canEdit`, else `/roasts/$roastId`). Inside it: the number (20px, 600), the line `{lotTitle} · {green} g green · {localTime}`, and the tag `Pending info` (keep the existing tag style). The card background is `var(--card)` with border `var(--line)`; drop the lime "needs weight" colouring. Remove the now-unused imports (`useRef`, `useState`, `parseGrams`, `lossText`, `lossWorking`, `api.saveRoastedWeight` usage). Keep `parseGrams` exported from `pending.ts`, since quick record uses it.

- [ ] **Step 6: Run the tests**

Run: `pnpm vitest run src/features/pending src/features/plans/components/plan-record.test.tsx && pnpm typecheck`
Expected: PASS (Task 2's grouping assertions are not written yet).

- [ ] **Step 7: Commit**

```bash
git add src/features/pending src/features/plans/components/plan-record.test.tsx
git commit -m "Show pending roasts as Pending info cards that open the record"
```

### Task 2: Record page groups Weights and Roast moments

**Files:**
- Modify: `src/features/plans/components/record-page.tsx:316-417` (layout only; `save`, `values`, `labels` and `keys` are unchanged)
- Test: `src/features/plans/components/plan-record.test.tsx`

**Interfaces:**
- Consumes: the existing `field(name, label, style?)` and `milestone(name, label, note)` helpers in the same component.
- Produces: two `<section>`s with accessible names "Weights" and "Roast moments" (`aria-labelledby` pointing to their `<h2>`), for tests and Task 3.

- [ ] **Step 1: Write the failing test** `it("groups weights together and each roast moment's time with its BT")`. It quick-records a roast (reuse the setup pattern of the "deletes a draft…" test), opens its record page, and asserts:

```ts
const weights = screen.getByRole("region", { name: "Weights" });
for (const label of ["Green weight · g", "Roasted weight · g"]) expect(within(weights).getByLabelText(label)).toBeInTheDocument();
expect(within(weights).getByText("Not weighed")).toBeInTheDocument();
const moments = screen.getByRole("region", { name: "Roast moments" });
for (const label of ["Actual charge BT · °C", "Turning point time", "Turning point BT · °C", "Dry end", "Dry end BT · °C",
  "First crack", "First crack BT · °C", "Drop", "Drop BT · °C"]) expect(within(moments).getByLabelText(label)).toBeInTheDocument();
```

It then types `0:58` / `94` into the turning-point inputs and `210` into "Drop BT · °C", clicks "Save & finish later", and checks `GET /api/roast-records/<id>` has `turningPointSeconds: 58, turningPointTempC: 94, dropTempC: 210`.

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm vitest run src/features/plans/components/plan-record.test.tsx -t "groups weights"`
Expected: FAIL: no region "Weights".

- [ ] **Step 3: Implement the layout.**
  - The aside card under the photos keeps `PhotoStrip`, the photo-check `<details>` and the "Save & finish later" button. Remove its "At the drop" heading and its two fields.
  - The "Milestones" card becomes `<section aria-labelledby="moments-title">` with `<h2 id="moments-title">Roast moments</h2>`. Keep its conflict notice and plan target line. It has one row per moment, in this order: Charge (`field("chargeC", "Actual charge BT · °C")` only), Turning point (`milestone("tp", "Turning point time", null)` + `field("tpBT", "Turning point BT · °C")`), Dry end (`milestone("dryEnd", "Dry end", offset(...))` + `field("dryBT", "Dry end BT · °C")`), First crack (`milestone("firstCrack", …)` + `field("fcBT", "First crack BT · °C")`), Drop (`milestone("drop", …, dropLine(...))` + `field("dropTemp", "Drop BT · °C")`). Each row is a 2-column grid (time | BT) using `pairGrid`, with the BT input on the right; the Charge row leaves the time column empty. The Development/DTR line stays last. The turning-point `<details>` and its helper text go; keep the helper sentence as a `<small>` under the Turning point row.
  - The "Weigh" card becomes `<section aria-labelledby="weights-title" className="card">` with `<h2 id="weights-title">Weights</h2>` and a 3-column grid: `field("charge", "Green weight · g")`, `field("roasted", "Roasted weight · g")`, then Weight loss. The loss value is `weightLossText(number_("charge"), number_("roasted"), false)` from Task 3, keeping the "≈ " prefix rule. On a phone it is 2 columns, with loss wrapping under them.
  - The Agtron card is unchanged, next to Weights.

- [ ] **Step 4: Run the tests**

Run: `pnpm vitest run src/features/plans && pnpm typecheck`
Expected: PASS, including the existing Finish details flow ("13.80%" now comes from the Weights card).

- [ ] **Step 5: Commit**

```bash
git add src/features/plans/components/record-page.tsx src/features/plans/components/plan-record.test.tsx
git commit -m "Group weights and each roast moment's time and BT on the record page"
```

Note: Step 3 uses `weightLossText` from Task 3. Do Task 3's Steps 1–4 first, or temporarily use `lossText(weightLossFraction(...))` and switch the call in Task 3.

### Task 3: "Not weighed" for finished roasts

**Files:**
- Modify: `src/entities/roast-log/display.ts` (add helper)
- Modify: `src/features/roast/components/roast-page.tsx:199-200`, `src/features/log/components/roast-log-page.tsx:285`
- Test: `src/entities/roast-log/display.test.ts`, `src/features/plans/components/plan-record.test.tsx`

**Interfaces:**
- Produces: `weightLossText(chargeGrams: number | null, roastedGrams: number | null, draft: boolean): string` in `display.ts`. It returns `"Not weighed"` when `roastedGrams === null && !draft`; otherwise `lossText(weightLossFraction(chargeGrams, roastedGrams))`. (Import `weightLossFraction` from wherever `roast-page.tsx` imports it. If that breaks `pnpm deps:check` layering, put the helper next to `weightLossFraction` instead.)

- [ ] **Step 1: Write the failing unit test** in `display.test.ts`:

```ts
it("says Not weighed only for a finished roast with no roasted weight", () => {
  expect(weightLossText(1000, null, false)).toBe("Not weighed");
  expect(weightLossText(1000, null, true)).toBe("—");
  expect(weightLossText(1000, 862, false)).toBe("13.80%");
});
```

- [ ] **Step 2: Write the failing flow test** `it("finishes a roast with no roasted weight and shows it as Not weighed")`. Quick-record, open the record page, leave the roasted weight blank, click "Save roast", expect `/pending` to show "No batches pending.", and expect the API record to have `draft: false, roastedGrams: null`. Then open the roast log (`/`, or wherever the log route is) and expect "Not weighed" next to "Weight loss".

- [ ] **Step 3: Run them and see them fail**

Run: `pnpm vitest run src/entities/roast-log src/features/plans/components/plan-record.test.tsx -t "Not weighed"`
Expected: FAIL: `weightLossText` is not exported, and "Not weighed" is not found.

- [ ] **Step 4: Implement.** Add `weightLossText`. In `roast-page.tsx`, the Weight loss `Result` value becomes `weightLossText(roast.chargeGrams, roast.roastedGrams, roast.draft)`. In `roast-log-page.tsx`, the Weight loss `Fact` becomes `weightLossText(roast.chargeGrams, roast.roastedGrams, false)` (the log lists finished roasts only).

- [ ] **Step 5: Run the full checks**

Run: `pnpm typecheck && pnpm test && pnpm deps:check && pnpm test:worker`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/entities/roast-log src/features/roast/components/roast-page.tsx src/features/log/components/roast-log-page.tsx src/features/plans/components/plan-record.test.tsx
git commit -m "Show Not weighed for finished roasts without a roasted weight"
```

### Task 4: Ship

- [ ] **Step 1:** Commit the spec and this plan: `git add docs/superpowers/specs/2026-12-15-pending-info-and-grouped-record-design.md docs/superpowers/plans/2026-12-15-pending-info-and-grouped-record.md && git commit -m "Add pending info and grouped record design and plan"`. Leave the untracked `ROAST_LOG_BUILD_PROMPT.md`, `ROAST_LOG_ML_ARCHITECTURE_REVIEW.txt`, `docs/ui-wording-proposal.md` and `roast-log-handoff/` out.
- [ ] **Step 2:** `git push origin main`.
- [ ] **Step 3:** Watch the run until it completes: `curl -s "https://api.github.com/repos/jycu21/roast-log/actions/runs?branch=main&per_page=1"`. Expected: `conclusion: success` with `head_sha` = local HEAD. Then `curl -s 'https://roastlog.junyuchoo.com/api/roast-records?drafts=1'` still lists 10 pending roasts.
