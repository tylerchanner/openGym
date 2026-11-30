// The Food stylesheets in words: Food chips are sentence case without touching upstream's chips,
// and in the 7-column week a planned meal's name has a line of its own.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = name => readFileSync(fileURLToPath(new URL('./' + name, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const nutrition = css('nutrition.css'), plan = css('nutrition-plan.css')
/** [selectorList, body] of every top-level rule (media blocks are flattened). */
const rules = text => [...text.matchAll(/([^{}@][^{}]*)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2].trim()])
const FOOD_ROOTS = ['.nu-today', '.nu-foods', '.nu-foodedit', '.nu-assistant', '.nu-settings', '.nu-pl-page', '.nu-pl-sheet', '.sheet-body']

describe('chips in the Food area', () => {
  const chipRules = [...rules(nutrition), ...rules(plan)].filter(([sel]) => /\.chip\b/.test(sel))
  it('are sentence case: upstream capitalises every word', () => {
    expect(chipRules.some(([, body]) => /text-transform:\s*none/.test(body))).toBe(true)
  })
  it('only inside Food roots, by whole class name, so nothing upstream can match', () => {
    for (const [sel] of chipRules) {
      for (const part of sel.replace(/^:is\(([^)]*)\)/, '$1').split(',')) {
        const root = part.trim().split(/\s+/)[0]
        expect(FOOD_ROOTS.concat(['.nu-recent']).includes(root), `${sel}: ${root}`).toBe(true)
      }
    }
    const roots = chipRules.map(([sel]) => sel).join(' ')
    for (const r of FOOD_ROOTS) expect(roots).toContain(r)
  })
})

describe('the planned meal in the week grid', () => {
  const wide = plan.slice(plan.indexOf('@media (min-width:1100px)'))
  const grid = rules(wide)
  const body = sel => grid.find(([s]) => s === sel)?.[1] || ''
  it('puts the name on a full-width line, and the amount and buttons under it', () => {
    expect(body('.nu-pl-entry')).toMatch(/display:\s*grid/)
    expect(body('.nu-pl-entry .nu-pl-row-main')).toMatch(/display:\s*contents/)
    expect(body('.nu-pl-entry .nu-pl-title')).toMatch(/grid-column:\s*1\s*\/\s*-1/)
    expect(body('.nu-pl-entry .nu-pl-title')).toMatch(/min-width:\s*0/)
    expect(body('.nu-pl-entry .nu-pl-title')).toMatch(/overflow-wrap:\s*break-word/)
  })
  it('keeps the phone layout (a row of text and buttons) outside the media query', () => {
    expect(rules(plan.slice(0, plan.indexOf('@media (min-width:1100px)'))).find(([s]) => s === '.nu-pl-entry')[1]).toMatch(/display:\s*flex/)
  })
})
