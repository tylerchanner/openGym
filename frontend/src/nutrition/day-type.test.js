import { describe, it, expect } from 'vitest'
import { dayTypeOf } from './day-type.js'

describe('dayTypeOf', () => {
  it('a logged workout makes it a training day', () => {
    expect(dayTypeOf({ workouts: [{ d: '2026-11-28' }], dayPlan: {}, routines: [], week: {} }, '2026-11-28')).toBe('training')
  })
  it('nothing logged or planned is a rest day', () => {
    expect(dayTypeOf({ workouts: [], dayPlan: {}, routines: [], week: {} }, '2026-11-28')).toBe('rest')
  })
})
