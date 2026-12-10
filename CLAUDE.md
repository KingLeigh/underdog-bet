# Underdogs

A gambling party game: phones in hands, one TV on the wall, a Host running
the show live. The app is the stage manager, not the entertainment — the
entertainment is the people. Screens exist to be read across a room in two
seconds by someone holding a drink.

## Design language: Center Stage

The look is loud arcade: one thing at a time, stacked down the middle, big
enough to read from the sofa. When adding or restyling UI, the test is
"would this survive on a game show set?"

- **One star of the screen.** Every screen has a single headline moment in
  display type (Lilita One). Everything else supports it. If two things
  compete for attention, one of them is wrong.
- **Money is a headline, never a badge.** Anything about Points — a Bounty,
  a payout, a balance that matters right now — is big, gold (`#fde047`),
  and glowing. Small bordered pills, chips and badges are the opposite of
  Center Stage: they whisper. Do not introduce them for information that
  matters.
- **Pills are labels on things, not information of their own.** The
  FAVORITE/UNDERDOG tags live on fighter cards as part of the card. A
  standalone pill floating in the layout is a smell.
- **Show-advancing actions are mega buttons** (`.mega-btn`): full-width,
  plain words only — no leading emoji and no trailing ★ on any CTA
  button (rules set 2026-12-09). Flourish belongs to button styling,
  never to text characters that can wrap. One per screen at most — it
  is what the Host does next.
- **Meta text is Space Mono.** Round strips, Skill ranks, stats columns,
  status lines: small, uppercase, letterspaced, dim. This is the quiet
  layer that makes the loud layer loud.
- **Dead space is fine.** A VERSES screen with nothing between the duel and
  the standings reads as calm before the fight, not as missing content. Do
  not fill silence with status lines that explain the obvious.
- **When in doubt, bigger.** The failure mode of this app is timidity, not
  excess.

## Vocabulary

The app's enforced terms, capitalized in UI copy: Challenge, Points, Bet,
Bounty, Free Bet, Favorite, Underdog, Host, Player, Category, Skillset,
Character, and the two betting modes, Classic and Dynamic. Never "match",
"coins", "wager", "round" (a Challenge), "stipend" or "safety net" (both
are the Free Bet now), "game master", "pari-mutuel" on screen (that's
Dynamic; the code word is `bettingMode: 'dynamic'`), or "ante" on screen
(Players just Pick a winner, which stakes their Free Bet; `ante` stays
the code word for the phase).

## Hard-won facts

- Pushing to `main` auto-deploys Heroku and restarts the dyno — never push
  during a game night.
- Tests: `npm test` (node:test server suite + vitest client suite). The
  integration suite drives the real socket protocol; new game-flow states
  belong there too.
- Local server for screenshots/dev: serves `client/dist` only with
  `NODE_ENV=production`; blank `DATABASE_URL` so local games never touch
  the live database (see `.claude/launch.json`).
