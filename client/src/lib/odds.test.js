import { describe, it, expect } from 'vitest'
import { netPrice, openingLine, classicToWin } from './odds'

// The prices a Player reads. (That classicToWin is what the server pays is
// held by server/test/parity.test.js; here, what the numbers mean.)

describe('netPrice', () => {
  it('is the profit per Point staked, to one decimal place', () => {
    expect(netPrice(2)).toBe(1)
    expect(netPrice(1.18)).toBe(0.2)
    expect(netPrice(6.67)).toBe(5.7)
    expect(netPrice(1.25)).toBe(0.3)
  })
  it('a side that only gets its stake back is priced at nothing', () => {
    expect(netPrice(1)).toBe(0)
  })
})

describe('openingLine', () => {
  it('quotes the Underdog at the line and the Favorite at its inverse', () => {
    expect(openingLine([1, 4])).toEqual([0.3, 4])
    expect(openingLine([1, 2])).toEqual([0.5, 2])
    expect(openingLine([1, 1.33])).toEqual([0.8, 1.3])
  })
  it('an even Challenge is evens on both sides', () => {
    expect(openingLine([1, 1])).toEqual([1, 1])
  })
  it('a Challenge with no odds yet is quoted at evens, not at nothing', () => {
    expect(openingLine(undefined)).toEqual([1, 1])
    expect(openingLine([1, 0])).toEqual([1, 1])
  })
  it('the Favorite never pays more than the Underdog', () => {
    for (let d = 1; d <= 10; d += 0.01) {
      const [fav, dog] = openingLine([1, d])
      expect(fav).toBeLessThanOrEqual(dog)
      expect(fav).toBeGreaterThan(0)
    }
  })
})

describe('classicToWin', () => {
  it('is the stake times the odds', () => {
    expect(classicToWin(20, 2.5)).toBe(50)
    expect(classicToWin(10, 1)).toBe(10)
  })
  it('rounds a part-Point up: a winner is never short-changed', () => {
    expect(classicToWin(15, 2.5)).toBe(38)
    expect(classicToWin(1, 1.5)).toBe(2)
  })
  it('a winning Bet always wins at least its own stake back again', () => {
    for (let stake = 1; stake <= 50; stake++) {
      for (let odds = 1; odds <= 10; odds += 0.5) {
        const win = classicToWin(stake, odds)
        expect(Number.isInteger(win)).toBe(true)
        expect(win).toBeGreaterThanOrEqual(stake)
      }
    }
  })
})
