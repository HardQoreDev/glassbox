import { describe, expect, test } from 'claude-code/testing'

import { C, PALETTES, PALETTE_IDS, contrast, headBg, hoverBg, openBg, usePalette } from '../hooks/palette'
import { buttonColors, toneColors } from '../hooks/view-cards'
import { PANE, STORE, fakeEngine, settle, start } from './engine'

const SECTIONS = ['hooks', 'graph', 'files', 'turns', 'sessions', 'team', 'vox', 'synth'] as const
const run = ($: { command: { run: (e: never) => Promise<unknown> } }, args: string) =>
  $.command.run({ command: 'glassbox', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } } as never)

describe('le palette', () => {
  test('original è i colori di prima', () => {
    usePalette('original')
    expect([C.hooks, C.graph, C.files, C.turns, C.sessions, C.team, C.vox, C.synth]).toEqual(['#4ade80', '#59a4f9', '#f0b429', '#a78bfa', '#22d3ee', '#7ee0a1', '#f472b6', '#fb923c'])
    expect([C.accent, C.link, C.guard]).toEqual(['#5eead4', '#59a4f9', '#f87171'])
    expect(C.brand).toEqual(['#5eead4', '#59a4f9', '#a78bfa'])
    // Un nome che non c'è, salvato da un'altra versione, vale original.
    expect(usePalette('ardesia')).toBe('original')
    expect(usePalette(undefined)).toBe('original')
  })

  test('in ogni palette il testo delle finestre si legge: almeno 4.5:1 su ogni fondo dove sta', () => {
    const low: string[] = []
    const need = (what: string, fg: string, bg: string) => {
      const r = contrast(fg, bg)
      if (r < 4.5) low.push(`${what}: ${fg} on ${bg} = ${r.toFixed(2)}`)
    }
    for (const id of PALETTE_IDS) {
      usePalette(id)
      for (const s of SECTIONS) {
        const color = C[s]
        need(`${id} ${s} name`, color, headBg(color))
        need(`${id} ${s} hover`, C.ink, hoverBg(color))
        need(`${id} ${s} mark`, C.warn, headBg(color))
        for (const [name, fg] of Object.entries({ ink: C.ink, dim: C.dim, ok: C.ok, warn: C.warn, bad: C.bad, section: color })) {
          need(`${id} ${s} ${name} value`, fg, C.tile)
          need(`${id} ${s} ${name} open value`, fg, openBg(color))
        }
      }
      need(`${id} alert`, C.alertInk, C.alertBg)
      need(`${id} waiting`, C.warn, C.waitBg)
      need(`${id} waiting text`, C.ink, C.waitBg)
      // Le schede: l'avviso nei suoi tre toni, i pulsanti pieni.
      for (const tone of ['good', 'warn', 'bad'] as const) {
        const t = toneColors(tone)
        need(`${id} ${tone} title`, t.ink, t.head)
        need(`${id} ${tone} text`, t.text, t.body)
        for (const isMain of [true, false]) {
          const b = buttonColors(tone, isMain)
          need(`${id} ${tone} button ${isMain}`, b.ink, b.ground)
        }
      }
    }
    usePalette('original')
    expect(low).toEqual([])
  })

  test('nel menù una riga per palette; la scelta cambia i colori e resta salvata; /glassbox palette', { timeoutMs: 20_000 }, async ($, on) => {
    STORE.view = 'grid'
    delete STORE.sections
    delete STORE.palette
    fakeEngine(on, [])
    await start($)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'title:menu' })
    await ui.redraw()
    for (const id of PALETTE_IDS) expect((await ui.find({ key: `menu-palette-${id}` }))?.text).toContain(id)
    expect((await ui.find({ key: 'menu-palette-original' }))?.text).toContain('(•)')
    expect(await ui.find({ type: 'Text', text: /for a light terminal/ })).toBeDefined()

    await ui.press({ key: 'menu-palette-night' })
    await settle()
    await ui.redraw()
    expect(STORE.palette).toBe('night')
    expect((await ui.find({ key: 'menu-palette-night' }))?.text).toContain('(•)')
    await ui.press({ key: 'menu-done' })
    await ui.redraw()
    // Il nome di FILES nella sua finestra ha il colore della palette.
    const nameColor = async (id: string) => {
      const found = await ui.find({ key: `tile:${id}` })
      // Il pulsante, la colonna, la riga del nome, il suo primo testo.
      type Node = { props?: { color?: string }; children?: Node[] }
      return (found?.children[0] as unknown as Node | undefined)?.children?.[0]?.children?.[0]?.props?.color
    }
    expect(await nameColor('files')).toBe(PALETTES.night.colors.files)

    // Una sessione nuova riparte dalla palette salvata.
    await start($)
    await ui.redraw()
    expect(await nameColor('sessions')).toBe(PALETTES.night.colors.sessions)

    await run($, 'palette sand')
    await settle()
    expect(STORE.palette).toBe('sand')
    await run($, 'palette ardesia')
    expect(STORE.palette).toBe('sand')
    await run($, 'palette original')
    await settle()
    await ui.redraw()
    expect(STORE.palette).toBe('original')
    expect(await nameColor('files')).toBe('#f0b429')
    delete STORE.palette
    await ui.unmount()
  })
})
