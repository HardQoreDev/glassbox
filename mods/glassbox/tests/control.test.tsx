import { describe, expect, test } from 'claude-code/testing'

import { callLabel } from '../hooks/anatomy'
import { oneLine, plain, safeTree } from '../hooks/ui'

import { MESSAGES, PANE, REPLIES, SESSIONS, fakeEngine, sessionsOut, settle, start } from './engine'

const TALL = { ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 60 } } }

// Quello che un comando `!` lascia nella conversazione quando apre l'editor:
// nano esce subito, ma prima scrive le sue sequenze di escape.
const NANO = '\x1b[?2004h\x1b[?1049h\x1b[22;0;0t\x1b[1;24r\x1b(B\x1b[m\x1b[4l\x1b[?7h\x1b[39;49m\x1b[?1h\x1b=\x1b[?1h\x1b=\x1b[?25l[ Reading... ][ Read 11 lines ]\r\nStandard input is not a terminal\r\n'
const STDOUT = `<bash-stdout>${NANO}</bash-stdout><bash-stderr></bash-stderr>`
// Un carattere di controllo che il motore rifiuta, in un testo: tutto, tranne a capo e tab.
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/

describe('i caratteri di controllo che arrivano da fuori', () => {
  test('plain toglie le sequenze di escape e marca gli altri caratteri di controllo', () => {
    expect(plain('\x1b[31mrosso\x1b[0m e \x1b]0;titolo\x07finestra\x1b]8;;https://x.it\x1b\\link\x1b]8;;\x1b\\')).toBe('rosso e finestralink')
    expect(plain('a\tb\nc\r\nd')).toBe('a\tb\nc\nd')
    expect(plain('bip\x07 \x00 \x9b')).toBe('bip\ufffd \ufffd \ufffd')
    expect(plain(NANO)).toBe('[ Reading... ][ Read 11 lines ]\nStandard input is not a terminal\n')
    // Un testo pulito resta lo stesso, senza copie.
    const same = 'niente da togliere'
    expect(plain(same)).toBe(same)
  })

  test('oneLine fa una riga sola, senza escape', () => {
    expect(oneLine(`  ${NANO}  `)).toBe('[ Reading... ][ Read 11 lines ] Standard input is not a terminal')
    expect(oneLine('a\t\tb\x08c')).toBe('a b\ufffdc')
  })

  test('le etichette delle chiamate sono una riga pulita', () => {
    expect(callLabel('Bash', { command: "printf '\x1b[31m'\tok" })).toBe("Bash printf '' ok")
  })

  test('safeTree pulisce i testi e le etichette dei pulsanti, e lascia com’è un albero pulito', () => {
    const clean = { type: 'Box', props: {}, children: [{ type: 'Text', props: { dimColor: true }, children: ['ok'] }] }
    expect(safeTree(clean)).toBe(clean)
    const dirty = {
      type: 'Box',
      props: {},
      children: [
        { type: 'Text', props: {}, children: ['a\x1b[1mb', { type: 'Text', props: {}, children: ['c\x07'] }] },
        { type: 'Button', props: { key: 'k', label: 'x\x1b[0my' }, children: ['z\x1b[2m'] },
        { type: 'Code', props: { source: 'lasciato\x1b' }, children: [] },
      ],
    }
    expect(safeTree(dirty)).toEqual({
      type: 'Box',
      props: {},
      children: [
        { type: 'Text', props: {}, children: ['ab', { type: 'Text', props: {}, children: ['c\ufffd'] }] },
        { type: 'Button', props: { key: 'k', label: 'xy' }, children: ['z'] },
        { type: 'Code', props: { source: 'lasciato\x1b' }, children: [] },
      ],
    })
  })

  // Il pannello di un prompt con dentro l'output di `! nano`: si disegna, e
  // nessun testo porta un carattere di controllo.
  test('un prompt e un messaggio con sequenze di escape non rompono il pannello', { timeoutMs: 20_000 }, async ($, on) => {
    fakeEngine(on)
    await start($)
    const prompt = `guarda \x1b[1mqui\x1b[0m:\t${NANO}`
    MESSAGES.length = 0
    MESSAGES.push({ role: 'user', content: [{ type: 'text', text: '<bash-input>nano credenziali.env</bash-input>' }, { type: 'text', text: STDOUT.repeat(40) }] })
    MESSAGES.push({ role: 'assistant', content: [{ type: 'text', text: 'Visto.' }] })
    MESSAGES.push({ role: 'user', content: [{ type: 'text', text: prompt }] })
    REPLIES.push({ chunks: [{ kind: 'text', index: 0, text: 'Fatto.' }], usage: [100, 14_800, 20] })
    await $.turn.start({ text: prompt, turnId: 't1' })
    const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 3 })
    for (;;) if ((await step.next()).done) break
    await $.turn.complete({ answer: 'Fatto.', durationMs: 900, isAborted: false, turnId: 't1', reason: 'answer' })
    await settle()

    const ui = await $.ui.mount({ ...TALL, surface: 'terminal' })
    for (const key of ['section:hooks', 'section:graph', 'section:files', 'turns-details', 'turns-stats', 'stats-tab:fill']) {
      await ui.press({ key })
      await settle()
      await ui.redraw()
    }
    expect(await ui.find({ key: 'section:turns' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^❯ guarda qui: \[ Reading\.\.\. \]/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^❯ prompt “\[ Reading\.\.\. \]\[ Read 11 lines \] Stan/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: CONTROL })).toBeUndefined()
    await ui.unmount()
  })

  // Un testo che nessuno pulisce alla fonte, qui il nome di una sessione: lo
  // pulisce l'albero, prima che arrivi al motore. Il tab resta: Text lo prende.
  test('un testo sporco da una strada non pulita passa dalla pulizia dell’albero', { timeoutMs: 20_000 }, async ($, on) => {
    const saved = SESSIONS.out
    const out = JSON.parse(sessionsOut(Date.now())) as { sessions: { id: string; name: string }[] }
    const tiny = out.sessions.find(s => s.id === 'cold2')!
    tiny.name = 'ti\x1b[1mny\tok\x07'
    SESSIONS.out = JSON.stringify(out)
    try {
      fakeEngine(on)
      await start($)
      await settle()
      const ui = await $.ui.mount({ ...TALL, surface: 'terminal' })
      expect(await ui.find({ key: 'session:cold2' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /tiny\tok\ufffd/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: CONTROL })).toBeUndefined()
      await ui.unmount()
    } finally {
      SESSIONS.out = saved
    }
  })
})
