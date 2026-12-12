import { describe, it, expect, vi, afterEach } from 'vitest'
import { serverNow, clockOffset, setClockOffset, syncClock, onClockSync } from './clock'

afterEach(() => {
  setClockOffset(0)
  vi.useRealTimers()
})

// A socket whose server answers timeSync `lagMs` later, on a clock that is
// `aheadMs` ahead of this device's
function fakeSocket(aheadMs, lagMs = 0) {
  return {
    emit(event, ack) {
      expect(event).toBe('timeSync')
      vi.advanceTimersByTime(lagMs)
      ack(Date.now() - lagMs / 2 + aheadMs)
    }
  }
}

describe('the server clock', () => {
  it('reads the device clock until the server has answered', () => {
    expect(clockOffset()).toBe(0)
    expect(Math.abs(serverNow() - Date.now())).toBeLessThan(5)
  })

  it('corrects a phone that is 90 seconds fast', () => {
    vi.useFakeTimers()
    syncClock(fakeSocket(-90000))
    expect(clockOffset()).toBe(-90000)
    expect(serverNow()).toBe(Date.now() - 90000)
  })

  it('corrects a Host whose clock is 5 minutes slow, through a slow network', () => {
    vi.useFakeTimers()
    syncClock(fakeSocket(300000, 400))
    expect(clockOffset()).toBe(300000)
  })

  it('tells running countdowns when the time changes', () => {
    vi.useFakeTimers()
    const heard = vi.fn()
    const stop = onClockSync(heard)
    syncClock(fakeSocket(1234))
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    syncClock(fakeSocket(0))
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('ignores an answer that is not a time', () => {
    setClockOffset(50)
    syncClock({ emit: (event, ack) => ack('soon') })
    syncClock(null)
    expect(clockOffset()).toBe(50)
  })
})
