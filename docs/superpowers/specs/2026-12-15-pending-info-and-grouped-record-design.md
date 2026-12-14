# Pending info list and grouped record page

Date: 2026-12-15 · Size: small change · Status: approved by the owner

## Why

The owner forgot to weigh some 12 Dec roasts. The pending list nags for a roasted weight on every
card ("Needs weight", a weight box, a loss hint), and nothing says a blank weight is acceptable.
On the record page, related fields are scattered: roasted weight and drop BT sit under the photos,
while green weight and loss sit in a separate "Weigh" card lower down. The BTs for charge, dry end and
first crack sit in one row, and their times in another.

## Goals

- Pending list: one card per roast with a "Pending info" tag; tapping it opens the record page.
  No weight input on the list.
- A blank roasted weight is a valid finished state, shown as "Not weighed".
- Record page groups fields by what they belong to: weights together, and each roast moment's time
  and BT together.

## Non-goals and anti-goals

- No saved "didn't weigh" flag and no data or server change. A blank weight is enough
  (owner, 15 Dec). The analysis already skips roasts with no weight (`weightLossFraction` returns null),
  and the empirical/trial code does not read roasted weight.
- Must not lose any field, review control or save behaviour the record page has today.

## Approaches

1. **Rework the two existing pages (picked).** The pending cards become links. The record page
   regroups its existing fields into a Weights card and a Roast moments card.
2. A new pending-detail page: rejected, because it would duplicate the record page that Finish details
   already opens.
3. An explicit "Didn't weigh" flag on the roast: offered, and the owner declined it as unneeded.

## Design

- **Pending list** (`src/features/pending`): each card shows the roast number, lot, green g and local
  time, plus a "Pending info" tag, and the whole card links to `/roasts/$id/record?pending` (the
  read-only view for visitors who can't edit). The weight input, loss, hint and save-weight logic are
  removed. Header line: "12 Dec · 10 roasts pending". `pendingStatus` and the weight count go.
  "+ Record next roast" and "Finish details · n" stay.
- **Record page** (`src/features/plans/components/record-page.tsx`):
  - The "At the drop" block under the photos loses its two fields. "Save & finish later" stays there.
  - **Weights** card: Green weight · g, Roasted weight · g, Weight loss. With a blank roasted weight,
    loss reads "Not weighed".
  - **Roast moments** card (the current Milestones card): one row per moment, in roast order.
    Charge has BT only; Turning point, Dry end, First crack and Drop each have time + BT. Plan
    offsets and drop notes keep their current text. Development and DTR stay at the bottom. Turning
    point is no longer collapsed (my call: it belongs in order with the others).
  - The Agtron card, steps, readings, review controls and notes are unchanged.
- **"Not weighed"** on finished roasts with a null roasted weight: the roast page's weight-loss result
  and the log's weight-loss fact. Drafts keep "—", since they may still be weighed.

## Left to the builder

Exact spacing and grid on phone vs desktop, following the page's existing `pairGrid` and `phone`
patterns. Test updates for the changed wording.

## Shipping

The owner approved committing to main and pushing, together with the 5 unpushed commits already on
local main, which deploys everything.
