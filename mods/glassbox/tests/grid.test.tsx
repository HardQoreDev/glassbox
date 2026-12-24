import { describe, expect, test } from 'claude-code/testing'

import { C, hoverBg } from '../hooks/palette'
import { GUARD, PANE, SESSIONS, STORE, TEAM, fakeEngine, oneTurn, sessionsOut, settle, start } from './engine'

const TILES = ['turns', 'sessions', 'files', 'graph', 'hooks', 'team', 'vox', 'synth']
const JOINED = JSON.stringify({ joined: true, team: 'orbit', repo: 'acme/sessions', handle: 'ada', joinedAt: '2000-01-01T00:00:00.000Z', exclude: [] })
type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[]; text?: string; hover?: { backgroundColor?: string } }
type Finder = { find: (q: object) => Promise<Node | undefined> }
// Le due righe di una finestra, dentro il suo pulsante: il nome e il valore.
const rowsOf = async (ui: Finder, id: string): Promise<Node[]> => (((await ui.find({ key: `tile:${id}` }))?.children?.[0] as Node | undefined)?.children ?? []) as Node[]
const textOf = (n: unknown): string => (typeof n === 'string' ? n : ((n as Node | undefined)?.children ?? []).map(textOf).join(''))
const valueOf = async (ui: Finder, id: string) => textOf((await rowsOf(ui, id))[1]).trim()
// Le finestre aperte sotto la griglia, dall'alto in basso.
const openWindows = async (ui: { findAll: (q: object) => Promise<{ key?: string }[]> }) =>
  (await ui.findAll({ type: 'Button' })).flatMap(b => (b.key?.startsWith('section:') ? [b.key.slice('section:'.length)] : []))
// Lo sfondo del valore di una finestra: più acceso quando è aperta.
// Le righe del pannello: una fila di finestre è un elemento solo, alto due.
const rowCount = (tree: unknown): number => ((tree as Node).children ?? []).reduce<number>((n, c) => n + (((c as Node).props?.height as number | undefined) ?? 1), 0)
const valueBg = async (ui: Finder, id: string) => (await rowsOf(ui, id))[1]?.props?.backgroundColor

describe('la griglia', () => {
  test('una finestra per sezione, una cosa sola per finestra; un clic la apre sotto le altre aperte, un altro la chiude', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    fakeEngine(on, [])
    await start($)
    await oneTurn($)
    await settle()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    for (const id of TILES) expect(await ui.find({ key: `tile:${id}` })).toBeDefined()
    // Nessuna sezione aperta: niente testate, una riga dice cosa fare.
    expect(await ui.find({ key: 'section:files' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Click a window to open it below/ })).toBeDefined()
    // Le cose che dicono: il contesto in percentuale, quanto resta alla cache di questa sessione.
    // Un pulsante solo per finestra, che il mouse accende tutto: le due righe prendono lo stesso fondo.
    expect((await ui.findAll({ type: 'Button' })).filter((b: { key?: string }) => b.key?.startsWith('tile:')).length).toBe(TILES.length)
    const hot = (await rowsOf(ui, 'turns')).map(r => r.hover?.backgroundColor)
    expect(hot).toEqual([hoverBg(C.turns), hoverBg(C.turns)])
    expect(await valueOf(ui, 'turns')).toMatch(/^\d+%$/)
    expect(await valueOf(ui, 'sessions')).toMatch(/^\d+m left$/)
    expect(await valueOf(ui, 'files')).toBe('no changes')
    expect(await valueOf(ui, 'team')).toBe('no team')
    expect(await valueOf(ui, 'vox')).toBe('empty')

    await ui.press({ key: 'tile:sessions' })
    await ui.redraw()
    // SESSIONS si apre sotto la griglia, che resta: le altre sessioni sono lì.
    expect(await ui.find({ key: 'section:sessions' })).toBeDefined()
    expect(await ui.find({ key: 'tile:files' })).toBeDefined()
    expect(await ui.find({ key: 'session:busy1' })).toBeDefined()

    // Un'altra finestra si apre sotto, e SESSIONS resta; le due accese, le altre no.
    await ui.press({ key: 'tile:files' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['sessions', 'files'])
    expect(await ui.find({ key: 'session:busy1' })).toBeDefined()
    const closed = await valueBg(ui, 'turns')
    expect(closed).toBeDefined()
    expect(await valueBg(ui, 'graph')).toBe(closed)
    expect(await valueBg(ui, 'sessions')).not.toBe(closed)
    expect(await valueBg(ui, 'files')).not.toBe(closed)
    // Lo stesso clic ne richiude una sola; riaperta, torna in fondo.
    await ui.press({ key: 'tile:sessions' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['files'])
    await ui.press({ key: 'tile:sessions' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['files', 'sessions'])

    // Anche il nome di una sezione aperta chiude lei sola.
    await ui.press({ key: 'section:files' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['sessions'])
    await ui.press({ key: 'section:sessions' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual([])
    expect(await ui.find({ key: 'tile:turns' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Click a window to open it below/ })).toBeDefined()
    await ui.unmount()
  })

  test('grid · list: la scelta resta salvata; /glassbox list e /glassbox grid; il menù la dice', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    fakeEngine(on, [])
    await start($)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'title:view-list' })
    await settle()
    await ui.redraw()
    expect(STORE.view).toBe('list')
    // La lista è quella di prima: le sezioni una sotto l'altra, senza finestre e senza TEAM.
    expect(await ui.find({ key: 'section:hooks' })).toBeDefined()
    expect(await ui.find({ key: 'tile:hooks' })).toBeUndefined()
    expect(await ui.find({ key: 'section:team' })).toBeUndefined()

    await $.command.run({ command: 'glassbox', args: 'grid', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    await settle()
    await ui.redraw()
    expect(STORE.view).toBe('grid')
    expect(await ui.find({ key: 'tile:hooks' })).toBeDefined()

    await ui.press({ key: 'title:menu' })
    await ui.redraw()
    expect(await ui.find({ key: 'menu-view-grid' })).toBeDefined()
    await ui.press({ key: 'menu-view-list' })
    await settle()
    expect(STORE.view).toBe('list')
    await ui.press({ key: 'menu-done' })
    await ui.redraw()
    expect(await ui.find({ key: 'section:hooks' })).toBeDefined()

    // Una sessione nuova riparte dalla vista salvata.
    await start($)
    await ui.redraw()
    expect(await ui.find({ key: 'section:hooks' })).toBeDefined()
    await $.command.run({ command: 'glassbox', args: 'grid', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    await ui.unmount()
  })

  test('una sezione tolta dal menù non ha finestra; senza sezioni la griglia dice come riaverle', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    STORE.sections = { off: ['graph', 'hooks'] }
    fakeEngine(on, [])
    await start($)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ key: 'tile:graph' })).toBeUndefined()
    expect(await ui.find({ key: 'tile:hooks' })).toBeUndefined()
    expect(await ui.find({ key: 'tile:files' })).toBeDefined()
    STORE.sections = { off: TILES }
    await start($)
    await ui.redraw()
    expect(await ui.find({ type: 'Text', text: /No section shown/ })).toBeDefined()
    delete STORE.sections
    await ui.unmount()
  })

  test('una sessione che aspetta: un avviso sopra la griglia apre SESSIONS', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    const saved = SESSIONS.out
    const out = JSON.parse(sessionsOut(Date.now())) as { sessions: { id: string; status: string }[] }
    out.sessions.find(s => s.id === 'soon1')!.status = 'waiting'
    SESSIONS.out = JSON.stringify(out)
    fakeEngine(on, [])
    await start($)
    await settle()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const alert = await ui.find({ key: 'alert:waiting' })
    expect(alert?.text).toContain('Docs release is waiting for your answer')
    expect((await ui.find({ key: 'tile:sessions' }))?.text).toContain('◆')
    await ui.press({ key: 'alert:waiting' })
    await ui.redraw()
    expect(await ui.find({ key: 'section:sessions' })).toBeDefined()
    SESSIONS.out = saved
    await ui.unmount()
  })

  test('TEAM: la finestra dice se questa sessione si condivide, e i comandi di /glassbox team', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    TEAM.status = JOINED
    TEAM.runs.length = 0
    fakeEngine(on, [])
    await start($)
    await settle()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await valueOf(ui, 'team')).toBe('shared')
    await ui.press({ key: 'tile:team' })
    await ui.redraw()
    expect(await ui.find({ type: 'Text', text: /This session is pushed when it ends/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Nothing pushed yet/ })).toBeDefined()
    await ui.press({ key: 'team-skip' })
    for (let i = 0; i < 20; i++) await settle()
    await ui.redraw()
    expect(await valueOf(ui, 'team')).toBe('not shared')
    expect(await ui.find({ key: 'team-share' })).toBeDefined()
    TEAM.status = '{"joined": false}'
    await ui.unmount()
  })

  test('anche sul desktop: le finestre si aprono e si chiudono', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    fakeEngine(on, [])
    await start($)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    for (const id of TILES) expect(await ui.find({ key: `tile:${id}` })).toBeDefined()
    await ui.press({ key: 'tile:hooks' })
    await ui.redraw()
    expect(await ui.find({ key: 'section:hooks' })).toBeDefined()
    await ui.press({ key: 'tile:hooks' })
    await ui.redraw()
    expect(await ui.find({ key: 'section:hooks' })).toBeUndefined()
    await ui.unmount()
  })

  test('la finestra aperta scorre con la rotella, e questa sessione resta in cima', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    fakeEngine(on, [])
    await start($)
    await settle()
    // Senza titolo: due file di finestre, una riga vuota, il titolo di SESSIONS e
    // la sua riga, e tre righe per le sessioni dalla riga 7.
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, scroll: { offset: 0, bodyRows: 10 } } })
    await ui.press({ key: 'tile:sessions' })
    await ui.redraw()
    expect(await ui.find({ key: 'session:s1' })).toBeDefined()
    expect(await ui.find({ key: 'session:busy1' })).toBeDefined()
    const wheel = (by: number, row?: number) =>
      $.ui.scroll({ component: 'Pane', requestId: 'glassbox', offset: 0, by, bodyRows: 10, contentRows: 10, origin: { kind: 'person' }, ...(row === undefined ? {} : { pointer: { column: 10, row } }) })
    await wheel(1, 8)
    await ui.redraw()
    expect(await ui.find({ key: 'session:s1' })).toBeDefined()
    expect(await ui.find({ key: 'session:busy1' })).toBeUndefined()
    await wheel(5)
    await ui.redraw()
    expect(await ui.find({ key: 'session:cold2' })).toBeDefined()
    expect(await ui.find({ key: 'session:s1' })).toBeDefined()
    await ui.unmount()
  })

  test('più finestre aperte si dividono le righe: ognuna al più quelle che ha; la rotella fa scorrere quella sotto il puntatore', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    fakeEngine(on, [])
    await start($)
    await settle()
    // Senza titolo: due file di finestre e una riga vuota (righe 0-4), poi le
    // finestre aperte, due righe di testata ciascuna.
    const bodyRows = 15
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, scroll: { offset: 0, bodyRows } } })
    const drawnRows = async () => rowCount(await ui.drawn())
    await ui.press({ key: 'tile:sessions' })
    await ui.press({ key: 'tile:files' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['sessions', 'files'])
    // FILES ha una riga sola e lascia le altre a SESSIONS, che le mostra tutte e cinque.
    for (const id of ['s1', 'busy1', 'cold2']) expect(await ui.find({ key: `session:${id}` })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /No files changed/ })).toBeDefined()
    expect(await drawnRows()).toBe(bodyRows)

    // Con HOOKS restano quattro righe: due a SESSIONS (righe 7-8), una a FILES
    // (11) e una a HOOKS (14).
    await ui.press({ key: 'tile:hooks' })
    await ui.redraw()
    expect(await openWindows(ui)).toEqual(['sessions', 'files', 'hooks'])
    expect(await drawnRows()).toBe(bodyRows)
    expect(await ui.find({ type: 'Text', text: /No files changed/ })).toBeDefined()
    expect(await ui.find({ key: 'session:busy1' })).toBeDefined()
    const wheel = (by: number, row: number) =>
      $.ui.scroll({ component: 'Pane', requestId: 'glassbox', offset: 0, by, bodyRows, contentRows: bodyRows, origin: { kind: 'person' }, pointer: { column: 10, row } })
    // Su HOOKS la rotella non tocca SESSIONS.
    await wheel(1, 14)
    await ui.redraw()
    expect(await ui.find({ key: 'session:busy1' })).toBeDefined()
    // Su SESSIONS sì, e questa sessione resta in cima.
    await wheel(1, 8)
    await ui.redraw()
    expect(await ui.find({ key: 'session:s1' })).toBeDefined()
    expect(await ui.find({ key: 'session:busy1' })).toBeUndefined()

    await ui.unmount()

    // Tutte e otto, nel pannello di 30 righe: le testate e le righe che restano, mai più del pannello.
    const tall = await $.ui.mount({ ...PANE, surface: 'terminal' })
    for (const id of TILES) if (!(await openWindows(tall)).includes(id)) await tall.press({ key: `tile:${id}` })
    await tall.redraw()
    expect(await openWindows(tall)).toHaveLength(TILES.length)
    expect(rowCount(await tall.drawn())).toBeLessThanOrEqual(PANE.props.scroll.bodyRows)
    await tall.unmount()
  })

  test('un file che anche un’altra sessione sta cambiando: un avviso apre FILES su guard', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    const now = Date.now()
    const saved = SESSIONS.out
    const out = JSON.parse(sessionsOut(now)) as { sessions: { id: string; writes?: [string, number][] }[] }
    out.sessions.find(s => s.id === 's1')!.writes = [['/r/src/app.ts', now - 3 * 60_000]]
    out.sessions.find(s => s.id === 'busy1')!.writes = [['/r/src/app.ts', now - 2 * 60_000]]
    SESSIONS.out = JSON.stringify(out)
    GUARD.commits['app.ts'] = String(Math.floor((now - 3_600_000) / 1000))
    try {
      fakeEngine(on, [])
      await start($)
      await settle()
      await settle()
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      expect((await ui.find({ key: 'alert:guard' }))?.text).toContain('app.ts is being edited by two sessions')
      expect((await ui.find({ key: 'tile:files' }))?.text).toContain('▲1')
      // Con altre finestre già aperte, FILES si apre sotto di loro, e il file si vede.
      await ui.press({ key: 'tile:turns' })
      await ui.press({ key: 'tile:sessions' })
      await ui.press({ key: 'alert:guard' })
      await ui.redraw()
      expect(await openWindows(ui)).toEqual(['turns', 'sessions', 'files'])
      expect(await ui.find({ key: 'guard:/r/src/app.ts' })).toBeDefined()
      await ui.unmount()
    } finally {
      SESSIONS.out = saved
      delete GUARD.commits['app.ts']
    }
  })
})
