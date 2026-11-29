import { describe, expect, it } from 'vitest'
import { matchIngredients, parseIngredientLine, parseRecipeText } from './plan-recipe-text.js'

describe('parseIngredientLine', () => {
  it('reads an amount, a unit, the words and a note', () => {
    expect(parseIngredientLine('500 g chicken breast, diced')).toMatchObject({ quantity: 500, unit: 'g', words: 'chicken breast', note: 'diced' })
    expect(parseIngredientLine('- 1.5kg potatoes')).toMatchObject({ quantity: 1.5, unit: 'kg', words: 'potatoes' })
    expect(parseIngredientLine('2 tbsp olive oil')).toMatchObject({ quantity: 30, unit: 'ml', words: 'olive oil' })
  })
  it('reads fractions, ranges and counts', () => {
    expect(parseIngredientLine('½ tsp salt')).toMatchObject({ quantity: 2.5, unit: 'ml' })
    expect(parseIngredientLine('1 1/2 cups milk')).toMatchObject({ quantity: 360, unit: 'ml' })
    expect(parseIngredientLine('2-3 eggs')).toMatchObject({ quantity: 2, unit: 'serving', words: 'eggs' })
    expect(parseIngredientLine('1 tin chopped tomatoes')).toMatchObject({ quantity: 1, unit: 'package', words: 'chopped tomatoes' })
    expect(parseIngredientLine('3 cloves garlic (crushed)')).toMatchObject({ quantity: 3, unit: 'serving', words: 'garlic', note: 'crushed' })
  })
  it('keeps a line with no amount, with no quantity', () => {
    expect(parseIngredientLine('salt and pepper, to taste')).toMatchObject({ quantity: null, unit: null, words: 'salt and pepper', note: 'to taste' })
  })
  it('skips an empty line', () => expect(parseIngredientLine('  - ')).toBeNull())
})

describe('parseRecipeText', () => {
  it('splits a recipe under headings', () => {
    const r = parseRecipeText('Chicken pasta\nServes 4\n\nIngredients\n500 g chicken breast\n300 g pasta\n\nMethod\n1. Cook the pasta.\n2. Add the chicken.')
    expect(r.name).toBe('Chicken pasta')
    expect(r.servings).toBe(4)
    expect(r.ingredients.map(i => [i.quantity, i.unit, i.words])).toEqual([[500, 'g', 'chicken breast'], [300, 'g', 'pasta']])
    expect(r.instructions).toBe('Cook the pasta.\nAdd the chicken.')
  })
  it('copes without headings', () => {
    const r = parseRecipeText('Tuna melt\n200 g tuna\n2 slices bread\nToast the bread and melt the cheese on top.')
    expect(r.name).toBe('Tuna melt')
    expect(r.ingredients).toHaveLength(2)
    expect(r.instructions).toMatch(/Toast the bread/)
  })
  it('never throws on rubbish', () => {
    expect(parseRecipeText('').ingredients).toEqual([])
    expect(parseRecipeText(null).instructions).toBe('')
  })
})

describe('matchIngredients', () => {
  it('matches each line to a saved food and lists the rest as unmatched', async () => {
    const foods = { 'chicken breast': { id: 'f1', basis: 'g' }, pasta: { id: 'f2', basis: 'g' } }
    const parsed = parseRecipeText('Ingredients\n500 g chicken breast\n300 g pasta\n2 tbsp dragon fruit syrup')
    const d = await matchIngredients(parsed, async q => (foods[q] ? [foods[q]] : []))
    expect(d.items.map(i => [i.foodId, i.quantity, i.unit])).toEqual([['f1', 500, 'g'], ['f2', 300, 'g']])
    expect(d.unmatched).toEqual([{ said: '2 tbsp dragon fruit syrup', quantity: 30, unit: 'ml' }])
  })
  it('treats a failed search as unmatched', async () => {
    const d = await matchIngredients(parseRecipeText('Ingredients\n1 egg'), async () => { throw new Error('offline') })
    expect(d.items).toEqual([])
    expect(d.unmatched).toHaveLength(1)
  })
})
