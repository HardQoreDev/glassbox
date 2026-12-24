import { describe, expect, test } from 'claude-code/testing'
import type { SessionContextBreakdown } from 'claude-code'

import { statsOf } from '../hooks/stats'
import { approachText, compactText, roundTokens, verdictOf } from '../hooks/verdict'
import { createLedger } from '../hooks/vendor/turns'
import type { Ledger, Turn } from '../hooks/vendor/turns'

type Msg = { role: 'user' | 'assistant'; content: { type: string; [k: string]: unknown }[] }

const START = 18_000
let id = 0
const ask = (text: string): Msg => ({ role: 'user', content: [{ type: 'text', text }] })
// Una chiamata e la sua risposta, `tokens` di testo; `error` la fa fallire.
const call = (name: string, input: Record<string, unknown>, tokens: number, over: { text?: string; error?: boolean } = {}): Msg[] => {
  const use = `toolu_${++id}`
  const text = over.text ?? `${id} `.padEnd(tokens * 4, 'x')
  return [
    { role: 'assistant', content: [{ type: 'tool_use', id: use, name, input }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: use, content: text, ...(over.error ? { is_error: true } : {}) }] },
  ]
}
// Come le chiamate vere: ognuna con la sua descrizione e, a volte, un tempo massimo.
const bash = (command: string, tokens: number, over = {}) => call('Bash', { command, description: `Run it, take ${++id}`, ...(id % 2 ? { timeout: 60_000 + id } : {}) }, tokens, over)
const read = (path: string, tokens: number, over = {}) => call('Read', { file_path: path }, tokens, over)
const filler = (n: number) => Array.from({ length: n }, (_, i) => bash(`echo ${i}`, 5)).flat()

// La sessione com'è all'ultima richiesta: un turno per risposta del modello, più quella appena finita.
// `steps`: quante richieste del prompt di adesso sono già tornate.
function at(messages: Msg[], steps: number, window = 200_000) {
  const n = messages.filter(m => m.role === 'assistant').length + 1
  const input = START + Math.round(messages.flatMap(m => m.content).reduce((s, b) => s + (b.type === 'tool_result' ? String(b.content).length : b.type === 'tool_use' ? String(b.name).length + JSON.stringify(b.input).length : String(b.text).length), 0) / 4)
  const turns = Array.from({ length: n }, (_, i): Turn => {
    const inPrompt = i >= n - 1 - steps
    return { n: i + 1, turnId: inPrompt ? 'now' : 'before', step: inPrompt ? i - (n - 1 - steps) : i, prompt: 'sistema il login', status: 'done', input: i === n - 1 ? input : START, cacheRead: 0, cacheWrite: 0, output: 0, added: [], answer: [], isCompacted: false, isFirst: i === 0 }
  })
  const ledger: Ledger = { ...createLedger(), turns, window, baseline: START }
  return { ledger, seen: { sent: { n, messages } } }
}
const verdict = (messages: Msg[], steps: number, more: { breakdown?: SessionContextBreakdown; compactedAt?: number; window?: number } = {}) => {
  const { ledger, seen } = at(messages, steps, more.window)
  return verdictOf(ledger, new Map(), more.breakdown, seen, more.compactedAt)
}
const k = (list: readonly { name: string; tokens: number; why: string }[]) => list.map(x => `${roundTokens(x.tokens)} ${x.name} · ${x.why}`)

describe('il verdetto di CONTEXT', () => {
  test('prima della prima risposta non c’è niente da dire', () => {
    const v = verdictOf(createLedger(), new Map())
    expect(v.state).toBe('none')
    expect(v.weighs).toEqual([])
  })

  test('va tutto bene: nessun avviso, e quello che pesa è in uso', () => {
    const v = verdict([ask('ciao'), ...read('/r/login.ts', 4_000)], 1)
    expect(v.state).toBe('good')
    expect(k(v.weighs)).toEqual(['18k loaded at the start · normal', '4k login.ts · in use'])
    expect(v.signs.map(s => `${s.level} ${s.text}`)).toEqual(['good no repeated errors', 'good no loops'])
  })

  test('è ora di compattare: quanto è vecchio o ripetuto, le tre voci più pesanti, il server mai usato', () => {
    const same = 'a'.repeat(4_000 * 4)
    const messages = [
      ask('sistema il login'),
      ...[1, 2, 3, 4].flatMap(() => bash('cd /r && npm test', 11_000)),
      ...filler(10),
      // Quattro letture uguali: tre sono copie, l'ultima serve ancora.
      ...[1, 2, 3, 4].flatMap(() => read('/r/login.ts', 0, { text: same })),
    ]
    const breakdown = { rawMaxTokens: 200_000, categories: [], agents: [], memoryFiles: [], mcpTools: [{ name: 'mcp__github__a', serverName: 'github', tokens: 6_000, isLoaded: true }] } as never
    const v = verdict(messages, 3, { breakdown })
    expect(v.state).toBe('compact')
    expect(v.title).toBe('Good moment to compact')
    // 44k di prove vecchie, 12k di copie, e poco altro: il server non lo libera /compact, e non è nel conto.
    expect(v.text).toMatch(/^56k of 7[89]k is old or repeated output\.$/)
    expect(k(v.weighs)).toEqual(['44k npm test, 4 old runs · old output', '12k login.ts, read 4 times · 3 extra copies', '6k github MCP server · never used'])
    // Lo stesso conto della vista waste.
    const { ledger, seen } = at(messages, 3)
    expect(statsOf(ledger, new Map(), breakdown, seen).rows.waste[0]?.value).toStartWith('~56.')

    const text = compactText(v, 'sistema\nil login', ['login.ts', 'auth.test.ts'])
    expect(text).toBe('/compact Keep the task (sistema il login), the decisions taken, the changes to login.ts and auth.test.ts and the latest result of each command. Drop the old output: npm test, 4 old runs; login.ts, read 4 times.')
    // Appena compattata, i numeri dell'ultima richiesta non valgono più.
    expect(verdict(messages, 3, { compactedAt: 100 }).state).toBe('none')
  })

  test('una risposta vecchia che è anche una copia si conta una volta sola', () => {
    const same = 'b'.repeat(30_000 * 4)
    const v = verdict([ask('ciao'), ...read('/r/a.ts', 0, { text: same }), ...read('/r/a.ts', 0, { text: same }), ...filler(10)], 12)
    expect(roundTokens(v.weighs[0]!.tokens)).toBe('60k')
    expect(v.text).toStartWith('60k of ')
  })

  test('poco di vecchio, o meno di metà della conversazione, non è un avviso', () => {
    expect(verdict([ask('x'), ...bash('npm test', 40_000), ...filler(10)], 1).state).toBe('good')
    expect(verdict([ask('x'), ...bash('npm test', 55_000), ...filler(10), ...read('/r/a.ts', 60_000)], 1, { window: 1_000_000 }).state).toBe('good')
  })

  test('tante risposte vecchie piccole stanno in una riga sola', () => {
    const v = verdict([ask('ciao'), ...Array.from({ length: 70 }, (_, i) => read(`/r/f${i}.ts`, 900)).flat(), ...filler(10)], 1)
    expect(v.state).toBe('compact')
    expect(v.weighs[0]?.name).toMatch(/^\d+ old results$/)
    expect(v.weighs[0]!.tokens).toBeGreaterThan(50_000)
  })

  test('quasi pieno: compattare a un buon punto', () => {
    const v = verdict([ask('ciao'), ...read('/r/big.ts', 130_000)], 1)
    expect(v.state).toBe('full')
    expect(v.text).toBe('148k of 200k in use: compact at a stopping point.')
    // La compattazione viene prima della fine della finestra: conta quella, ma i numeri restano quelli della status line.
    const breakdown = { rawMaxTokens: 400_000, autoCompactThreshold: 200_000, categories: [], agents: [], memoryFiles: [], mcpTools: [] } as never
    const early = verdict([ask('ciao'), ...read('/r/big.ts', 130_000)], 1, { window: 1_000_000, breakdown })
    expect(early.text).toBe('148k of 1.0M in use: compact at a stopping point, or it compacts by itself at 200k.')
  })

  test('lo stesso errore tre volte di fila: Claude gira in tondo, anche se cambiano i tempi', () => {
    const fail = (ms: number) => bash('npm test', 0, { text: `Exit code 1\nexpected 200, got 401 (${ms} ms)`, error: true })
    const loop = [ask('sistema il login'), ...fail(12), ...fail(130), ...fail(7)]
    const v = verdict(loop, 3)
    expect(v.state).toBe('circles')
    expect(v.text).toBe('npm test failed 3 times in a row with the same error.')
    expect(v.signs[0]).toEqual({ level: 'bad', text: 'npm test: same error 3 times in a row' })
    expect(approachText(v.stuck!)).toStartWith('Stop: npm test has failed 3 times in a row with the same error.')
    // Un errore diverso, un successo in mezzo, due volte sole: no.
    expect(verdict([ask('x'), ...fail(1), ...bash('npm test', 0, { text: 'Exit code 1\naltro errore', error: true }), ...fail(2)], 3).state).toBe('good')
    expect(verdict([ask('x'), ...fail(1), ...fail(2), ...bash('npm test', 5), ...fail(3)], 4).state).toBe('good')
    expect(verdict([ask('x'), ...fail(1), ...fail(2)], 2).state).toBe('good')
    // Un prompt nuovo azzera: il giro era di quello prima.
    expect(verdict([...loop, ask('prova altro')], 0).state).toBe('good')
  })

  test('lo stesso file riscritto tante volte e un prompt lungo sono segnali, non avvisi', () => {
    const edit = () => call('Edit', { file_path: '/r/login.ts', old_string: `${id}`, new_string: 'x' }, 1)
    const v = verdict([ask('x'), ...Array.from({ length: 6 }, edit).flat(), ...filler(20)], 26)
    expect(v.state).toBe('good')
    expect(v.signs.map(s => s.text)).toEqual(['no repeated errors', 'login.ts: edited 6 times for one prompt', '27 requests for one prompt'])
  })
})
