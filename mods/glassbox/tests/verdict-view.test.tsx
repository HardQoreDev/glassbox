import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { BREAKDOWN, COMPLETE, DRAFT, MESSAGES, PANE, REPLIES, STORE, fakeEngine, settle, start } from './engine'

const MSGS = [{ role: 'user', text: 'riassunto', toolUses: [] }] as never
const PROPS = { ...PANE.props, bodyColumns: 64, scroll: { offset: 0, bodyRows: 40 } }

// Un prompt solo, una richiesta per ogni comando e l'ultima che chiude.
async function run($: Engine, results: { command: string; text: string; error?: boolean }[]) {
  MESSAGES.length = 0
  REPLIES.length = 0
  MESSAGES.push({ role: 'user', content: [{ type: 'text', text: 'sistema il login' }] })
  await $.turn.start({ text: 'sistema il login', turnId: 't1' })
  let input = 14_500
  for (let i = 0; i <= results.length; i++) {
    REPLIES.push({ chunks: [{ kind: 'text', index: 0, text: 'ok' }], usage: [input, 0, 10] })
    const step = $.turn.step({ turnId: 't1', index: i, model: 'claude-opus-5-5', messageCount: MESSAGES.length })
    for (;;) if ((await step.next()).done) break
    const r = results[i]
    if (!r) break
    MESSAGES.push(
      { role: 'assistant', content: [{ type: 'tool_use', id: `u${i}`, name: 'Bash', input: { command: r.command, description: `take ${i}` } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: `u${i}`, content: r.text, ...(r.error ? { is_error: true } : {}) }] },
    )
    input += Math.round(r.text.length / 4)
  }
  await settle()
}

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown }
const textOf = (n: unknown): string => (typeof n === 'string' ? n : Array.isArray(n) ? n.map(textOf).join('') : n && typeof n === 'object' ? textOf((n as Node).children) : '')
const rowsOf = async (ui: { drawn: () => Promise<unknown> }) => (((await ui.drawn()) as Node).children as unknown[]).map(textOf)

describe('la finestra CONTEXT', () => {
  test('è ora di compattare: le schede, il comando nel prompt, i dettagli dietro il loro pulsante', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    DRAFT.text = ''
    DRAFT.fills.length = 0
    fakeEngine(on)
    await start($)
    await run($, [...[1, 2, 3, 4].map(i => ({ command: 'npm test', text: `${i}`.padEnd(56_000, 'x') })), ...Array.from({ length: 10 }, (_, i) => ({ command: `echo ${i}`, text: 'ok' }))])
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    const rows = await rowsOf(ui)
    const from = rows.findIndex(r => r.includes('Good moment to compact'))
    expect(from).toBeGreaterThan(0)
    // Le righe delle schede sono larghe uguali e stanno nel pannello.
    const body = rows.slice(from, from + 12)
    expect([...new Set(body.map(r => Array.from(r).length).filter(n => n > 10))]).toEqual([64])
    expect(body.join('\n')).toMatch(/56k of \d+k is old or repeated output\./)
    expect(body.join('\n')).toMatch(/WHAT TAKES SPACE +ON TRACK/)
    expect(body.join('\n')).toMatch(/56k {2}npm test, 4 old runs/)
    // Le richieste una per una non si vedono finché non si chiede.
    expect(await ui.find({ key: 'turn:1' })).toBeUndefined()
    expect(await ui.find({ key: 'turns-analyze' })).toBeUndefined()

    // Lo smart compact: una riga per voce, un clic la cambia, il comando segue le scelte.
    await ui.press({ key: 'verdict-smart' })
    await ui.redraw()
    const page = async () => (await rowsOf(ui)).join('\n')
    expect(await page()).toMatch(/56k to leave out · \d+k? to keep/)
    expect(await page()).toMatch(/✕ out +56k +npm test, 4 old runs/)
    await ui.press({ key: 'pick:0' })
    await ui.redraw()
    expect(await page()).toMatch(/✓ keep +56k +npm test, 4 old runs/)
    await ui.press({ key: 'smart-reset' })
    await ui.redraw()
    await ui.press({ key: 'smart-write' })
    await settle()
    expect(DRAFT.fills).toHaveLength(1)
    expect(DRAFT.text).toStartWith('/compact Keep the task (sistema il login), the decisions taken and why')
    expect(DRAFT.text).toContain('Leave out: npm test, 4 old runs')
    await ui.press({ key: 'smart-back' })
    await ui.redraw()
    // Quello che ha scritto il pulsante si sostituisce; quello che ha scritto la persona no.
    await ui.press({ key: 'verdict-fresh' })
    await settle()
    expect(DRAFT.text).toContain('I will run /clear and paste it.')
    DRAFT.text = 'una mia frase'
    await ui.press({ key: 'verdict-fresh' })
    await settle()
    expect(DRAFT.text).toBe('una mia frase')

    // Una voce apre la sua scheda; il testo intero è un passo più in là, e si torna alla scheda.
    const asked = COMPLETE.prompts.length
    await ui.press({ key: 'weigh:0' })
    await settle()
    await ui.redraw()
    expect(await page()).toContain('No longer needed')
    expect(await page()).toContain('It goes when you compact')
    expect(await page()).toContain('WHEN IT CAME IN')
    // La spiegazione arriva da sola, senza dire chi l'ha scritta.
    expect(COMPLETE.prompts).toHaveLength(asked + 1)
    expect(await page()).toContain('WHAT IT IS')
    expect(await page()).not.toMatch(/haiku/i)
    // Una voce da tenere non porta al compact.
    await ui.press({ key: 'item-pick' })
    await ui.redraw()
    expect(await page()).toContain('It stays when you compact.')
    expect(await ui.find({ key: 'item-smart' })).toBeUndefined()
    await ui.press({ key: 'item-pick' })
    await ui.redraw()
    expect(await ui.find({ key: 'item-smart' })).toBeDefined()
    await ui.press({ key: 'item-full' })
    await settle()
    await ui.redraw()
    expect(await ui.find({ type: 'Text', text: /^▸ tool_result · Bash/ })).toBeDefined()
    await ui.press({ key: 'context-back' })
    await ui.redraw()
    expect(await page()).toContain('No longer needed')
    await ui.press({ key: 'smart-back' })
    await ui.redraw()
    // Riaperta, la spiegazione c'è già.
    await ui.press({ key: 'weigh:0' })
    await settle()
    await ui.redraw()
    expect(await page()).toContain('WHAT IT IS')
    expect(COMPLETE.prompts).toHaveLength(asked + 1)
    await ui.press({ key: 'smart-back' })
    await ui.redraw()

    await ui.press({ key: 'turns-details' })
    await ui.redraw()
    expect(await ui.find({ key: 'turn:15' })).toBeDefined()
    expect(await ui.find({ key: 'turns-analyze' })).toBeDefined()
    expect(await ui.find({ key: 'verdict-smart' })).toBeUndefined()
    await ui.press({ key: 'turns-details' })
    await ui.redraw()
    expect(await ui.find({ key: 'verdict-smart' })).toBeDefined()
    await ui.unmount()
  })

  test('una compattazione toglie il verdetto fino alla richiesta dopo; una precalcolata o saltata no', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    fakeEngine(on)
    const answer: { skip?: string } = {}
    on('session.compact', () => (answer.skip ? { skip: answer.skip } : { messages: MSGS }))
    await start($)
    await run($, [{ command: 'ls', text: 'ok' }])
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    await ui.press({ key: 'tile:turns' })
    const title = async () => {
      await ui.redraw()
      return (await rowsOf(ui)).join('\n')
    }
    expect(await title()).toContain('Keep going')
    // Il titolo della finestra non ripete i numeri che l'avviso e la griglia dicono già.
    expect(await title()).not.toMatch(/k \/ 200k/)
    answer.skip = 'no'
    await $.session.compact({ trigger: 'manual', messages: MSGS })
    expect(await title()).toContain('Keep going')
    delete answer.skip
    await $.session.compact({ trigger: 'precompute', messages: MSGS })
    expect(await title()).toContain('Keep going')
    await $.session.compact({ trigger: 'manual', messages: MSGS })
    expect(await title()).toContain('Just compacted')
    await ui.unmount()
  })

  test('gli stessi numeri della status line: griglia, titolo e avviso', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    fakeEngine(on)
    on('session.measure', (_, e) => ({ changed: e.changed }))
    on('session.compact', () => ({ messages: MSGS }))
    await start($)
    await run($, [{ command: 'ls', text: 'ok' }])
    // La status line: l'input dell'ultima richiesta sulla finestra che li conta.
    await $.session.measure({ context: { window: 1_000_000, tokens: 272_331, percent: 27 }, rateLimits: [], changed: ['context'] })
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    expect((await ui.find({ key: 'tile:turns' }))?.text).toContain('27%')
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    await ui.press({ key: 'turns-details' })
    await ui.redraw()
    expect((await rowsOf(ui)).join('\n')).toContain('272k / 1.0M 27%')
    // Senza la misura del motore dopo una compattazione non resta il numero di prima.
    await $.session.measure({ context: { window: 1_000_000 }, rateLimits: [], changed: ['context'] })
    await $.session.compact({ trigger: 'manual', messages: MSGS })
    await ui.redraw()
    expect((await ui.find({ key: 'tile:turns' }))?.text).toContain('none yet')
    await ui.unmount()
  })

  test('dopo il compact scritto da qui dice quali voci tenute il riassunto non nomina', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    DRAFT.text = ''
    fakeEngine(on)
    on('session.compact', () => ({ messages: [{ role: 'user', text: 'Riassunto: npm test passa.', toolUses: [] }], tokensBefore: 84_000, tokensAfter: 39_000 }) as never)
    await start($)
    await run($, [{ command: 'npm test', text: 'a'.repeat(48_000) }, { command: 'cat schema.sql', text: 'b'.repeat(8_000) }, ...[1, 2, 3].map(i => ({ command: 'npm run e2e', text: `${i}`.padEnd(48_000, 'c') }))])
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    const page = async () => {
      await ui.redraw()
      return (await rowsOf(ui)).join('\n')
    }
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    await ui.press({ key: 'verdict-smart' })
    await ui.redraw()
    await ui.press({ key: 'smart-write' })
    await settle()
    await $.session.compact({ trigger: 'manual', instructions: DRAFT.text.replace('/compact ', ''), messages: MSGS })
    const text = await page()
    expect(text).toContain('84k → 39k')
    expect(text).toMatch(/✓ npm test/)
    expect(text).toMatch(/! cat schema\.sql/)
    DRAFT.text = ''
    await ui.press({ key: 'after-again' })
    await settle()
    expect(DRAFT.text).toContain('run cat schema.sql')
    expect(DRAFT.text).not.toContain('run npm test')
    await ui.press({ key: 'after-close' })
    expect(await page()).not.toContain('WHAT YOU WANTED TO KEEP')
    await ui.unmount()
  })

  test('sulla finestra di compattazione, come la status line, già durante il turno', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    const was = BREAKDOWN.value
    const windowAt = (n: number) => (BREAKDOWN.value = { categories: [], agents: [], memoryFiles: [], mcpTools: [], rawMaxTokens: n, autoCompactThreshold: 367_000 } as never)
    windowAt(1_000_000)
    fakeEngine(on)
    on('session.measure', (_, e) => ({ changed: e.changed }))
    await start($)
    await settle()
    // La misura del turno prima: la supera ogni risposta, senza aspettare la fine del turno.
    await $.session.measure({ context: { window: 1_000_000, tokens: 300_000, percent: 30 }, rateLimits: [], changed: ['context'] })
    // La finestra di compattazione arriva con la prima risposta.
    windowAt(400_000)
    await run($, [{ command: 'ls', text: 'x'.repeat(80_000) }])
    await settle()
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    const tile = (await ui.find({ key: 'tile:turns' }))?.text ?? ''
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    const used = Number(/(\d+)k of 400k in use/.exec((await rowsOf(ui)).join('\n'))?.[1])
    expect(used).toBeGreaterThan(14)
    expect(used).toBeLessThan(100)
    expect(Math.abs(Number(/(\d+)%/.exec(tile)?.[1]) - used / 4)).toBeLessThan(1)
    await ui.unmount()
    BREAKDOWN.value = was
  })

  test('la barra in cima, con il segno dove Claude Code compatta da solo', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    const was = BREAKDOWN.value
    const limitAt = (n?: number) => (BREAKDOWN.value = { categories: [], agents: [], memoryFiles: [], mcpTools: [], rawMaxTokens: 200_000, ...(n ? { autoCompactThreshold: n } : {}) } as never)
    limitAt(150_000)
    fakeEngine(on)
    await start($)
    await run($, [{ command: 'ls', text: 'x'.repeat(80_000) }])
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'terminal' })
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    const rows = await rowsOf(ui)
    const at = rows.findIndex(r => /^\s*█+░+┃░+\s*$/.test(r))
    expect(at).toBeGreaterThan(0)
    // Il segno sotto sta nella stessa colonna, a tre quarti; la scritta va dove ci sta.
    expect(rows[at + 1]!.indexOf('▲')).toBe(rows[at]!.indexOf('┃'))
    expect(rows[at + 1]).toMatch(/auto-compact at 150k · 11\dk left/)
    expect(rows[at + 2]).toContain('■ system')
    expect(at).toBeLessThan(rows.findIndex(r => r.includes('Keep going')))
    // Anche nei dettagli.
    await ui.press({ key: 'turns-details' })
    await ui.redraw()
    expect((await rowsOf(ui)).join('\n')).toContain('auto-compact at 150k')
    await ui.press({ key: 'turns-details' })
    // Senza compattazione automatica resta la barra, senza segno.
    limitAt()
    await start($)
    await settle()
    await ui.redraw()
    await ui.press({ key: 'tile:turns' })
    await ui.redraw()
    const off = (await rowsOf(ui)).join('\n')
    expect(off).toContain('░░░░')
    expect(off).not.toContain('auto-compact')
    BREAKDOWN.value = was
    await ui.unmount()
  })

  test('nella lista, dove le righe sono poche, i pulsanti si vedono', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'list'
    fakeEngine(on)
    await start($)
    await run($, [...[1, 2, 3, 4].map(i => ({ command: 'npm test', text: `${i}`.padEnd(56_000, 'x') })), ...Array.from({ length: 10 }, (_, i) => ({ command: `echo ${i}`, text: 'ok' }))])
    const ui = await $.ui.mount({ ...PANE, props: { ...PROPS, scroll: { offset: 0, bodyRows: 30 } }, surface: 'terminal' })
    expect(await ui.find({ key: 'verdict-smart' })).toBeDefined()
    await ui.unmount()
  })

  test('Claude gira in tondo: i segnali prima, e i pulsanti per cambiare strada', { timeoutMs: 40_000 }, async ($, on) => {
    STORE.view = 'grid'
    DRAFT.text = ''
    DRAFT.fills.length = 0
    fakeEngine(on)
    await start($)
    await run($, [1, 2, 3].map(i => ({ command: 'npm test', text: `Exit code 1\nexpected 200, got 401 (${i} ms)`, error: true })))
    const ui = await $.ui.mount({ ...PANE, props: PROPS, surface: 'desktop' })
    // Con CONTEXT chiusa lo dice un avviso sopra la griglia, che la apre; aperta, lo dice lei.
    expect((await ui.find({ key: 'alert:circles' }))?.text).toContain('Going in circles? npm test failed 3 times')
    await ui.press({ key: 'alert:circles' })
    await ui.redraw()
    expect(await ui.find({ key: 'alert:circles' })).toBeUndefined()
    const text = (await rowsOf(ui)).join('\n')
    expect(text).toContain('Claude may be going in circles')
    expect(text.indexOf('ON TRACK?')).toBeLessThan(text.indexOf('WHAT TAKES SPACE'))
    await ui.press({ key: 'verdict-approach' })
    await settle()
    expect(DRAFT.text).toStartWith('Stop: npm test has failed 3 times in a row')
    await ui.press({ key: 'verdict-rewind' })
    await settle()
    expect(DRAFT.text).toBe('/rewind')
    await ui.unmount()
  })
})
