// The helpers every Food screen shares: meals by hour, days, unit choices, entries as log items.
import { describe, expect, it } from 'vitest'
import { addDays, defaultChoice, defaultMeal, entryToItem, foodPayload, foodFromDraft, kjOf, previewTotals, remapServing, stepQty, toItem, unitOptions, visibleMeals } from './util.js'

const MEALS = [{ id: 'breakfast', name: 'Breakfast', on: false }, { id: 'lunch', name: 'Lunch', on: true }, { id: 'dinner', name: 'Dinner', on: true }, { id: 'snacks', name: 'Snacks', on: true }]
const SHAKE = { id: 'f1', basis: 'g', per100: { kcal: 400, protein: 80, carbs: 8, fat: 6 }, servings: [{ id: 's1', name: 'scoop', amount: 30 }, { id: 's2', name: 'by weight', amount: null, variable: true }], packageSize: 900 }

describe('meals', () => {
  it('breakfast is skipped when it is off; the hour picks lunch, a snack, dinner', () => {
    expect(defaultMeal(MEALS, 8)).toBe('snacks')   // breakfast is off: the nearest meal that is on
    expect(defaultMeal(MEALS, 12)).toBe('lunch')
    expect(defaultMeal(MEALS, 16)).toBe('snacks')
    expect(defaultMeal(MEALS, 19)).toBe('dinner')
    expect(defaultMeal(MEALS, 23)).toBe('snacks')
  })
  it('a meal that is off still shows when it has entries', () => {
    expect(visibleMeals(MEALS, []).map(m => m.id)).toEqual(['lunch', 'dinner', 'snacks'])
    expect(visibleMeals(MEALS, [{ meal: 'breakfast' }, { meal: 'brunch' }]).map(m => m.id)).toEqual(['breakfast', 'lunch', 'dinner', 'snacks', 'brunch'])
  })
})

describe('days', () => {
  it('steps over month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('units and quantities', () => {
  it('offers g, each fixed serving and the pack, but not a serving you weigh each time', () => {
    expect(unitOptions(SHAKE).map(o => o.key)).toEqual(['base', 's:s1', 'pkg'])
  })
  it('starts at the first serving, else 100 g', () => {
    expect(defaultChoice(SHAKE)).toEqual({ key: 's:s1', qty: 1 })
    expect(defaultChoice({ basis: 'ml', servings: [], per100: {} })).toEqual({ key: 'base', qty: 100 })
  })
  it('turns a choice into the LogItem diary.add wants', () => {
    expect(toItem(SHAKE, { key: 's:s1', qty: 0.5 })).toEqual({ foodId: 'f1', quantity: 0.5, unit: 'serving', servingId: 's1' })
    expect(toItem(SHAKE, { key: 'pkg', qty: 1 })).toEqual({ foodId: 'f1', quantity: 1, unit: 'package' })
    expect(toItem({ ...SHAKE, basis: 'ml' }, { key: 'base', qty: 250 })).toEqual({ foodId: 'f1', quantity: 250, unit: 'ml' })
  })
  it('previews with the shared core: half a scoop is 15 g', () => {
    const p = previewTotals(SHAKE, { key: 's:s1', qty: 0.5 })
    expect(p.amount).toBe(15)
    expect(p.totals.kcal).toBe(60)
    expect(previewTotals(SHAKE, { key: 's:s1', qty: 0 })).toBeNull()
  })
  it('steps quarters under one, halves above, tens of grams', () => {
    expect(stepQty('s:s1', 1, 1)).toBe(1.5)
    expect(stepQty('s:s1', 0.5, 1)).toBe(0.75)
    expect(stepQty('s:s1', 1, -1)).toBe(0.75)
    expect(stepQty('s:s1', 0.25, -1)).toBe(0.25)
    expect(stepQty('s:s1', 2, -1)).toBe(1.5)
    expect(stepQty('base', 100, 1)).toBe(110)
    expect(stepQty('base', 20, -1)).toBe(15)
  })
  it('kJ comes from kcal with the label constant, and stays unknown when kcal is', () => {
    expect(kjOf(200)).toBe(837)
    expect(kjOf(null)).toBeNull()
  })
  it('points a draft\'s serving at the saved one by position', () => {
    expect(remapServing({ foodId: 'x', unit: 'serving', servingId: 'd1' }, { servings: [{ id: 'a' }, { id: 'b' }] })).toEqual({ foodId: 'x', unit: 'serving', servingId: 'b' })
    expect(remapServing({ servingId: 'a' }, { servings: [{ id: 'a' }] })).toEqual({ servingId: 'a' })
  })
})

describe('entries as log items (templates and repeats)', () => {
  it('a food entry is its weight; a recipe its servings; a quick entry its totals; unknowns stay out', () => {
    expect(entryToItem({ foodId: 'f1', amount: 45, unit: 'serving', quantity: 1.5 })).toEqual({ foodId: 'f1', quantity: 45, unit: 'g' })
    expect(entryToItem({ recipeId: 'r1', unit: 'serving', quantity: 2 })).toEqual({ recipeId: 'r1', servings: 2 })
    expect(entryToItem({ preparedId: 'p1', unit: 'g', quantity: 300 })).toEqual({ preparedId: 'p1', grams: 300 })
    expect(entryToItem({ name: 'Flapjack', totals: { kcal: 250, protein: null, carbs: 30, fat: null } })).toEqual({ quick: { name: 'Flapjack', kcal: 250, carbs: 30 } })
  })
})

describe('what foods.save is sent', () => {
  it('keeps unknown nutrients null, drops empty servings and bookkeeping', () => {
    const f = foodFromDraft({ name: ' Oats ', per100: { kcal: 370 }, servings: [{ id: null, name: 'bowl', amount: 40, variable: false }], estimated: ['kcal'], warnings: ['x'], useCount: 9 })
    expect(f.per100.fibre).toBeNull()
    const p = foodPayload({ ...f, servings: [...f.servings, { name: '  ', amount: 1 }] })
    expect(p.name).toBe('Oats')
    expect(p.servings).toEqual([{ name: 'bowl', amount: 40, variable: false }])
    expect(p).not.toHaveProperty('estimated')
    expect(p).not.toHaveProperty('useCount')
  })
})
