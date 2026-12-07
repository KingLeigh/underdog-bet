#!/usr/bin/env node
'use strict';

// Monte-Carlo simulator for the pari-mutuel betting design in TODO.md
// (base case from the 2026-12 design discussion). A design tool — not
// wired into the app.
//
//   node sim/parimutuel.js [gamesPerScenario]
//
// Model, per game: N players start on 100 Points; N Challenges (one per
// player); everyone competes in exactly two — once as the Favorite, once
// as the Underdog (the schedule is a random derangement, standing in for
// the Matchmaker). Each round:
//   1. Free Bet dealt to everyone.
//   2. One-shot bets: forced ante plus a raise set by the player's sizing
//      strategy (a share of their stack); contestants always back
//      themselves; bystanders pick a side off the Matchmaker's noisy line.
//      A player who can't cover the ante sits the betting out.
//   3. House seeds both sides, split by the line.
//   4. Winners split the whole pot pro rata (no rake). The house's winning
//      stake either returns to the house ('keep') or is tipped to the
//      winning contestant ('tip').
//   5. Flat Bounty to the winning contestant.
//
// Simplifications: betting is simultaneous (no reactive tote play), the
// line never mislabels the Favorite (only misprices them), payouts keep
// fractions, and a pot with nobody on the winning side dies unclaimed.

const BASE = {
  players: 8, // also the number of Challenges: one per player
  start: 100,
  ante: 10,
  freeBet: 10,
  bounty: 20,
  seedPerPlayer: 10,
  houseShare: 'keep', // 'keep' | 'tip' (tip = house winnings go to the Challenge winner)
  // How real outcomes relate to the published line:
  //   'calibrated' — the labeled Favorite truly wins at ~line
  //   'flipped'    — the Matchmaker has it backwards: the labeled Favorite wins at 1-p
  //   'coinflip'   — Skillsets are fake: every Challenge is 50/50, the line is noise
  truth: 'calibrated',
};

// Sizing: target total stake as a share of stack (never below the ante).
const FRAC = { min: 0, mid: 0.25, big: 0.6 };
const SIDES = ['fav', 'dog', 'alt'];

const SCENARIOS = [
  ['base', {}],
  ['house tips winner', { houseShare: 'tip' }],
  ['no bounty', { bounty: 0 }],
  ['massive bounty (100)', { bounty: 100 }],
  ['no seed', { seedPerPlayer: 0 }],
  ['large seed (50/pl)', { seedPerPlayer: 50 }],
  ['no free bet', { freeBet: 0 }],
  ['massive free bet (50)', { freeBet: 50 }],
  ['zero-sum control', { bounty: 0, seedPerPlayer: 0, freeBet: 0 }],
  ['bounty = house winnings (seed 10)', { houseShare: 'tip', bounty: 0 }],
  ['bounty = house winnings (seed 5)', { houseShare: 'tip', bounty: 0, seedPerPlayer: 5 }],
  ['bounty = house winnings (seed 3)', { houseShare: 'tip', bounty: 0, seedPerPlayer: 3 }],
  ['flipped line', { truth: 'flipped' }],
  ['coin-flip outcomes', { truth: 'coinflip' }],
  ['coin-flip + large seed', { truth: 'coinflip', seedPerPlayer: 50 }],
];

// ---------------------------------------------------------------- utils

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => (xs.length ? sum(xs) / xs.length : NaN);

function median(xs) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pearson(xs, ys) {
  const n = xs.length;
  const mx = mean(xs), my = mean(ys);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  const d = Math.sqrt(dx * dy);
  return d === 0 ? null : num / d;
}

// Rank 1 = richest.
function ranks(vals) {
  const idx = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const r = new Array(vals.length);
  idx.forEach(([, i], pos) => { r[i] = pos + 1; });
  return r;
}

// ------------------------------------------------------------- one game

function playGame(cfg, strategies, rand) {
  const N = cfg.players;
  const bal = new Array(N).fill(cfg.start);
  const challengeWins = new Array(N).fill(0);
  const perfIncome = new Array(N).fill(0); // bounty + house tip
  const felted = new Array(N).fill(false);
  const round1Delta = new Array(N).fill(0);
  let midRanks = null;
  let unclaimed = 0, satOut = 0;
  const multFav = [], multDog = [];

  // Schedule: N Challenges; every player is the Favorite exactly once and
  // the Underdog exactly once (a random derangement sigma: player p is the
  // Favorite against sigma(p)).
  let sigma;
  do {
    sigma = shuffle([...Array(N).keys()], rand);
  } while (sigma.some((d, p) => d === p));
  const sched = shuffle(sigma.map((d, p) => [p, d]), rand);

  for (let r = 0; r < N; r++) {
    const [fav, dog] = sched[r];
    const trueP = 0.55 + rand() * 0.30; // true P(Favorite wins)
    // Matchmaker's line: noisy (~sd 0.07) but never flips the favorite.
    let line = trueP + (rand() + rand() + rand() - 1.5) * 0.11;
    line = Math.min(0.95, Math.max(0.51, line));

    const startBal = bal.slice();

    for (let p = 0; p < N; p++) bal[p] += cfg.freeBet;

    const stakeFav = new Map(), stakeDog = new Map();
    for (let p = 0; p < N; p++) {
      if (bal[p] < cfg.ante) { satOut++; continue; }
      const [sizing, sideStrat] = strategies[p];
      let side;
      if (p === fav) side = 'fav';
      else if (p === dog) side = 'dog';
      else if (sideStrat === 'alt') side = r % 2 === 0 ? 'fav' : 'dog';
      else side = sideStrat;
      let stake = Math.max(cfg.ante, Math.floor(FRAC[sizing] * bal[p]));
      stake = Math.min(stake, Math.floor(bal[p]));
      bal[p] -= stake;
      (side === 'fav' ? stakeFav : stakeDog).set(p, stake);
    }

    const seedTotal = cfg.seedPerPlayer * N;
    const seedFav = seedTotal * line;
    const seedDog = seedTotal * (1 - line);
    const playerFav = sum([...stakeFav.values()]);
    const playerDog = sum([...stakeDog.values()]);
    const pot = playerFav + playerDog + seedTotal;

    const winP = cfg.truth === 'flipped' ? 1 - trueP : cfg.truth === 'coinflip' ? 0.5 : trueP;
    const favWins = rand() < winP;
    const winner = favWins ? fav : dog;
    const winStakes = favWins ? stakeFav : stakeDog;
    const winSeed = favWins ? seedFav : seedDog;
    const winTotal = (favWins ? playerFav : playerDog) + winSeed;

    if (winTotal > 0) {
      const mult = pot / winTotal;
      (favWins ? multFav : multDog).push(mult);
      for (const [p, s] of winStakes) bal[p] += s * mult;
      const houseCut = winSeed * mult;
      if (cfg.houseShare === 'tip' && houseCut > 0) {
        bal[winner] += houseCut;
        perfIncome[winner] += houseCut;
      } // 'keep': the house pockets it, invisible to players
    } else if (pot > 0) {
      unclaimed++;
    }

    bal[winner] += cfg.bounty;
    perfIncome[winner] += cfg.bounty;
    challengeWins[winner]++;

    for (let p = 0; p < N; p++) if (bal[p] < 1) felted[p] = true;
    if (r === 0) for (let p = 0; p < N; p++) round1Delta[p] = bal[p] - startBal[p];
    if (r === (N >> 1) - 1) midRanks = ranks(bal);
  }

  return { bal, challengeWins, perfIncome, felted, round1Delta, midRanks, unclaimed, satOut, multFav, multDog };
}

// ------------------------------------------------------------ scenarios

function runScenario(name, overrides, games, seed) {
  const cfg = { ...BASE, ...overrides };
  const rand = mulberry32(seed);

  const combos = [];
  for (const sz of Object.keys(FRAC)) for (const sd of SIDES) combos.push(`${sz}/${sd}`);
  const agg = new Map(combos.map((c) => [c, { finals: [], wins: 0, felts: 0 }]));

  let economy = 0, unclaimed = 0, satOut = 0;
  const midCorrs = [], r1Corrs = [], mFav = [], mDog = [];
  let comebacks = 0;
  const byCW = [[0, 0], [0, 0], [0, 0]]; // [sum, n] for 0/1/2 challenge wins
  let winnerSwept = 0, playersSwept = 0, playerCount = 0;

  for (let g = 0; g < games; g++) {
    const pool = shuffle(combos.slice(), rand).slice(0, cfg.players);
    const res = playGame(cfg, pool.map((c) => c.split('/')), rand);

    economy += sum(res.bal);
    unclaimed += res.unclaimed;
    satOut += res.satOut;
    mFav.push(...res.multFav);
    mDog.push(...res.multDog);

    const finalRanks = ranks(res.bal);
    const mc = pearson(res.midRanks, finalRanks);
    if (mc !== null) midCorrs.push(mc);
    const rc = pearson(res.round1Delta, res.bal);
    if (rc !== null) r1Corrs.push(rc);

    const top = Math.max(...res.bal);
    const winners = res.bal.map((v, i) => [v, i]).filter(([v]) => v > top - 1e-9).map(([, i]) => i);
    for (const w of winners) {
      agg.get(pool[w]).wins += 1 / winners.length;
      if (res.midRanks[w] > cfg.players / 2) comebacks += 1 / winners.length;
      if (res.challengeWins[w] === 2) winnerSwept += 1 / winners.length;
    }

    for (let p = 0; p < cfg.players; p++) {
      const a = agg.get(pool[p]);
      a.finals.push(res.bal[p]);
      if (res.felted[p]) a.felts++;
      const cw = Math.min(2, res.challengeWins[p]);
      byCW[cw][0] += res.bal[p];
      byCW[cw][1]++;
      if (res.challengeWins[p] === 2) playersSwept++;
      playerCount++;
    }
  }

  const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
  const startEcon = cfg.players * cfg.start;
  const endEcon = economy / games;

  console.log(`\n=== ${name}  (ante ${cfg.ante}, freeBet ${cfg.freeBet}, bounty ${cfg.bounty}, seed ${cfg.seedPerPlayer}/pl, house ${cfg.houseShare}) ===`);
  console.log(
    ` economy ${startEcon} -> ${f(endEcon, 0)} (x${f(endEcon / startEcon)})` +
    ` | win mult: fav ${f(mean(mFav))}x, dog ${f(mean(mDog))}x` +
    ` | unclaimed pots/g ${f(unclaimed / games)} | sat-out/g ${f(satOut / games, 1)}`
  );
  console.log(
    ` mid->final rank corr ${f(mean(midCorrs))}` +
    ` | comeback wins (bottom half at mid) ${f((comebacks / games) * 100, 1)}%` +
    ` | round1->final corr ${f(mean(r1Corrs))}`
  );
  console.log(
    ` final by challenge wins: 0=${f(byCW[0][0] / byCW[0][1], 0)} 1=${f(byCW[1][0] / byCW[1][1], 0)} 2=${f(byCW[2][0] / byCW[2][1], 0)}` +
    ` | game winner swept both: ${f((winnerSwept / games) * 100, 1)}% (share of all players: ${f((playersSwept / playerCount) * 100, 1)}%)`
  );

  console.log('   strategy    mean    med   win%  felt%');
  const rows = combos
    .map((c) => {
      const a = agg.get(c);
      const n = a.finals.length;
      return [c, mean(a.finals), median(a.finals), (a.wins / (n / 1)) * 100 * (cfg.players / cfg.players), (a.felts / n) * 100, n];
    })
    .sort((x, y) => y[1] - x[1]);
  for (const [c, mn, md, , feltPct, n] of rows) {
    const a = agg.get(c);
    const winPct = (a.wins / n) * 100;
    console.log(
      `   ${c.padEnd(9)} ${String(Math.round(mn)).padStart(5)}  ${String(Math.round(md)).padStart(5)}  ${f(winPct, 1).padStart(5)}  ${f(feltPct, 1).padStart(5)}`
    );
  }
}

// ----------------------------------------------------------------- main

const games = Number(process.argv[2]) || 4000;
const only = process.argv[3] ? process.argv[3].split(',') : null;
console.log(`pari-mutuel simulator — ${games} games per scenario, ${BASE.players} players, ${BASE.players} Challenges (each player once as Favorite, once as Underdog)`);
console.log('win% is per player-seat (12.5% = no edge); felt% = hit zero at some point');
let s = 1;
for (const [name, overrides] of SCENARIOS) {
  const seed = 1000 + s++; // fixed per list position, so filtered runs reproduce full runs
  if (only && !only.some((o) => name.includes(o))) continue;
  runScenario(name, overrides, games, seed);
}
