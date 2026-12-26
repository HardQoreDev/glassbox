import { describe, expect, test } from 'claude-code/testing'

import { againText, askPrompt, cacheNote, checkSummary, compactText, doubts, keeps, keyLine, planOf, readAnswer, resetSmart, smart, totals } from '../hooks/smart'
import type { ApiMessage } from '../hooks/context'

let id = 0
const ask = (text: string): ApiMessage => ({ role: 'user', content: [{ type: 'text', text }] })
const call = (name: string, input: Record<string, unknown>, tokens: number, over: { text?: string; error?: boolean } = {}): ApiMessage[] => {
  const use = `u${++id}`
  return [
    { role: 'assistant', content: [{ type: 'tool_use', id: use, name, input }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: use, content: over.text ?? `${id} `.padEnd(tokens * 4, 'x'), ...(over.error ? { is_error: true } : {}) }] },
  ]
}
const bash = (command: string, tokens: number, over = {}) => call('Bash', { command }, tokens, over)
const read = (path: string, tokens: number, over = {}) => call('Read', { file_path: path }, tokens, over)
const filler = (n: number) => Array.from({ length: n }, (_, i) => bash(`echo ${i}`, 5)).flat()
const plan = (messages: ApiMessage[]) => planOf(20, messages, 18_000 + Math.round(JSON.stringify(messages).length / 4), 18_000)
const rows = (messages: ApiMessage[]) => plan(messages).entries.map(e => `${e.fate} ${e.name}: ${e.why}`)

describe('lo smart compact', () => {
  test('le regole: rifatto, copiato, cambiato dopo, vecchio, in dubbio, in uso', () => {
    resetSmart()
    const same = 'a'.repeat(16_000)
    expect(
      rows([
        ask('sistema il login'),
        ...read('/r/pay.ts', 9_000),
        ...read('/r/old.ts', 8_000),
        ...call('Edit', { file_path: '/r/old.ts', old_string: 'a', new_string: 'b' }, 5),
        ...bash('make', 7_000),
        ...filler(10),
        ...read('/r/login.ts', 0, { text: same }),
        ...read('/r/login.ts', 0, { text: same }),
        ...bash('npm test', 3_000),
        ...bash('npm test', 2_500),
        ...bash('lint', 2_000, { error: true }),
      ]),
    ).toEqual([
      'doubt pay.ts: 18 requests old, may still matter',
      'drop old.ts: edited after this read',
      'drop make: old output',
      'drop login.ts, older read: the same text is there again below',
      'keep login.ts: recent, nothing newer',
      'drop npm test, older run: a newer run replaced it',
      'keep npm test: recent, nothing newer',
      'keep lint: an error still open',
    ])
  })

  test('due pezzi diversi dello stesso file non si sostituiscono', () => {
    resetSmart()
    expect(rows([ask('x'), ...read('/r/a.ts', 4_000), ...read('/r/a.ts', 3_000)])).toEqual(['keep a.ts, 2 reads: recent, nothing newer'])
  })

  test('le piccole insieme, e i conti tornano con le scelte', () => {
    resetSmart()
    const p = plan([ask('x'), ...Array.from({ length: 40 }, (_, i) => bash(`cmd ${i}`, 400)).flat(), ...bash('npm test', 5_000)])
    expect(p.entries.map(e => e.name)).toEqual(['npm test', '31 other old results', '9 other recent results'])
    const before = totals(p)
    const e = p.entries[0]!
    expect(keeps(e)).toBe(true)
    smart.picks.set(e.id, false)
    expect(Math.round(totals(p).drop - before.drop)).toBe(Math.round(e.tokens))
    expect(Math.round(totals(p).keep + totals(p).drop)).toBe(Math.round(before.keep + before.drop))
  })

  test('il comando: dei file il percorso, dei comandi l’esito, e cosa lasciare', () => {
    resetSmart()
    const p = plan([ask('x'), ...bash('make', 7_000), ...filler(10), ...read('/home/u/r/src/login.ts', 4_000), ...bash('npm test', 3_000)])
    expect(compactText(p, 'sistema\nil login', ['login.ts', 'a.ts'])).toBe(
      '/compact Keep the task (sistema il login), the decisions taken and why, the errors still open, the changes to login.ts and a.ts and the next step. Of these files keep the path and what matters in them, not their text: r/src/login.ts. Keep the latest outcome of: npm test. Leave out: make.',
    )
  })

  test('al modello piccolo vanno solo le voci dubbie, con un estratto e le ultime richieste', () => {
    resetSmart()
    const messages = [ask('prima'), ...read('/r/pay.ts', 9_000), ...bash('make', 7_000, { text: 'SEGRETO '.repeat(3_000) }), ...filler(10), ask('ora il login')]
    const p = plan(messages)
    const list = doubts(p)
    expect(list.map(e => e.name)).toEqual(['pay.ts'])
    const text = askPrompt(list, messages)
    expect(text).toContain('ora il login')
    expect(text).toContain('name="pay.ts"')
    expect(text).not.toContain('SEGRETO')
    expect(text.length).toBeLessThan(2_500)
  })

  test('la risposta: righe pulite, chi non è sicuro tiene, il resto si ignora', () => {
    resetSmart()
    const a = readAnswer('Ecco:\n1 drop: route abandoned\n2. **keep** - next step\n3 unsure\n9 drop: fuori\nboh', 3)
    expect([...a]).toEqual([
      [0, { keep: false, why: 'route abandoned' }],
      [1, { keep: true, why: 'next step' }],
      [2, { keep: true, why: 'still not sure' }],
    ])
  })

  test('la persona vince sul modello, e il modello sulle regole', () => {
    resetSmart()
    const e = plan([ask('x'), ...read('/r/pay.ts', 9_000), ...filler(10)]).entries[0]!
    expect(keeps(e)).toBe(true)
    smart.asked.set(e.id, { keep: false, why: 'x' })
    expect(keeps(e)).toBe(false)
    smart.picks.set(e.id, true)
    expect(keeps(e)).toBe(true)
  })

  test('il controllo dopo, la riga che conta, la cache', () => {
    resetSmart()
    const p = plan([ask('x'), ...read('/r/login.ts', 4_000), ...bash('npm test -- auth', 3_000)])
    const checks = checkSummary(p.entries, [{ text: 'Login.ts è a posto.' }])
    expect(checks.map(c => `${c.name} ${c.isFound}`)).toEqual(['login.ts true', 'npm test -- auth false'])
    expect(againText(checks.filter(c => !c.isFound))).toBe('The summary left these out. Before going on, run npm test -- auth.')
    expect(keyLine('avvio\nTests: 48 passed\nfatto in 2s', true)).toBe('Tests: 48 passed')
    expect(keyLine('\n  import x\npassed', false)).toBe('import x')
    expect(cacheNote({ kind: 'warm', leftMs: 7.5 * 60_000 }, 600_000)).toContain('expires in 8m')
    expect(cacheNote({ kind: 'warm', leftMs: 40 * 60_000 }, 600_000)).toBe('')
    expect(cacheNote({ kind: 'cold' }, 600_000)).toContain('has expired')
  })
})
