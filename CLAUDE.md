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
- **The headline is the call.** Anyone who glances at a screen must know
  what to do in two seconds, so the display-type line is an instruction
  ("Pick Your Winner", "Rank Your Skills") or, with nothing to do, the
  state ("You're In", "Now Playing", "Waiting to Start…") — never a noun
  label, and two to four words: display type is too loud for a whole
  sentence. Say it once: no hint lines, and a clock line carries time
  only. This holds on every device: the TV and a Host who only runs the
  show get a call too ("Introducing…", "Raise Your Bets", "Run the
  Game!"). The Challenge's name is never the headline; it is the marquee
  (`ChallengePlate`: a small tilted title card over the fight, Category
  and Bounty inside it) on every Challenge screen. The Result screen has
  no marquee: the winner is the news (rules set 2026-12-11, 2026-12-12
  and 2026-12-13).
- **Calls speak in one voice.** Title Case with the small words lower
  ("Run the Game!", "Bet on Yourself", "And the Winner Is…"), "…" for a
  wait, "!" only for a shout (rule set 2026-12-13).
- **Money is a headline, never a badge.** Anything about Points — a Bounty,
  a payout, a balance that matters right now — is big, gold (`#fde047`),
  and glowing. Small bordered pills, chips and badges are the opposite of
  Center Stage: they whisper. Do not introduce them for information that
  matters. One exception: the Bounty before a Challenge is settled is a
  quiet line (it is the same prize most of the night); it is loud on the
  result screen, when someone wins it.
- **Pills are labels on things, not information of their own.** The
  FAVORITE/UNDERDOG tags live on fighter cards as part of the card. A
  standalone pill floating in the layout is a smell.
- **Show-advancing actions are mega buttons** (`.mega-btn`): full-width,
  plain words only — no leading emoji and no trailing ★ on any CTA
  button (rules set 2026-12-09). Flourish belongs to button styling,
  never to text characters that can wrap. Two per screen at most, and
  colour is priority: green is what the Host does next, and a second,
  lesser action takes another colour (violet). Never two greens (rule
  set 2026-12-11).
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
Dynamic; the code word is `bettingMode: 'dynamic'`), "ante" on screen
(Players just Pick a winner, which stakes their Free Bet; `ante` stays
the code word for the phase), "Matchmaker" on screen (the Host creates
a schedule; `Matchmaker` stays the code word for that screen), or
"House Bet" on screen (it is the Seed Bet; `houseBet` in code).

## Hard-won facts

- Pushing to `main` auto-deploys Heroku and restarts the dyno — never push
  during a game night.
- Tests: `npm test` (node:test server suite + vitest client suite). The
  integration suite drives the real socket protocol; new game-flow states
  belong there too.
- Local server for screenshots/dev: serves `client/dist` only with
  `NODE_ENV=production`; blank `DATABASE_URL` so local games never touch
  the live database (see `.claude/launch.json`).
