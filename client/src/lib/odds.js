// Display convention for prices (settled 2026-12-09): every multiplier
// shown in Dynamic is NET — profit per Point staked, the same convention
// as Classic's host-set odds — rounded to 1 decimal place. The pool's
// money math stays gross and integer-exact underneath (poolMath); these
// helpers exist only at the display boundary.

// Net display price from a gross tote multiplier.
export function netPrice(gross) {
  return Math.round((gross - 1) * 10) / 10
}

// The opening line as quoted during VERSES and picking: the clean ratio
// off the Skills, not the integer seed split (which rounds 2x into 1.86x
// on small seeds). The quote is an advertisement — everyone's antes move
// the pool simultaneously, so the seed-only price was approximate as a
// promise anyway; from the market reveal onward the live pool prices
// take over. odds is challenge.odds = [1, dogOdds].
export function openingLine(odds) {
  const d = (odds || [1, 1])[1] || 1
  return [Math.round((1 / d) * 10) / 10, Math.round(d * 10) / 10]
}
