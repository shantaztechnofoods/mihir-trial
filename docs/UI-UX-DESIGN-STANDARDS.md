# UI / UX design standards (permanent, owner 2026-12-21)
Users include employees with limited education. Every screen must make the next step obvious without training.

## Ease of use
- Use the fewest possible taps, typing and decisions. Prefill everything the system already knows, and offer
  quick search and smart selection.
- Buttons, icons and labels must be clear and in simple English (screens are English only, rule 11 in CLAUDE.md).
- Show clear feedback for success, failure and progress. Error messages say how to recover and never blame
  the user.
- Prevent wrong or accidental actions: confirm inside the page (never `window.confirm`), lock buttons while
  busy, and always reset them afterwards.

## Premium look
- One design system everywhere: typography, colour, spacing, cards, tables, forms, buttons, icons, pop-ups,
  alerts, loading states and empty states. It must work on mobile (360–430 px), tablet and desktop, and in light
  and dark mode.
- Motion only when it explains something or gives feedback. It must be short, respect `prefers-reduced-motion`,
  and never make the ERP slower.
- No decoration, clutter or excess information.

## Hard rules (already enforced by tests and CI)
- Text 12 px or larger. Tap targets on phones 44 px or larger.
- No horizontal overflow and no overlapping cards.
- Role visibility snapshot: nothing may disappear for any role without the owner's yes
  (tests/e2e/role-visibility.mjs).
- Size and speed budgets may never be raised without the owner's yes (docs/perf/*.json).

## The owner has rejected these — never build them
Source: owner chat decisions 2026-12 (recorded here). They are not rows of `OWNER-RULES.md`; changing this list needs the owner's yes in chat.
- QR stickers
- a "⋯ More" menu on cards
- a "Next:" label
- Done/Sent stamps
- TV mode
- an ETA
- Trial Certificate auto-fill of results
- search on staff phones
- Ctrl+K
- auto-reorder on hold or late
- compact laptop cards
- rack folding
- confetti or emoji UI

## Process
- Follow the approved designs. A redesign needs the owner's approval.
- Show before and after screenshots at 390 px and 1366 px.
