import { describe, expect, test } from 'claude-code/testing'

import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { FILES, PANE, TEAM, USER_SETTINGS, fakeEngine, oneTurn, settle, start } from './engine'

const ROOT = '/home/u/.claude/glassbox/sessions'
const DIR = `${ROOT}/-r/s1`
const JOINED = JSON.stringify({ joined: true, team: 'orbit', repo: 'acme/sessions', handle: 'ada', joinedAt: '2000-01-01T00:00:00.000Z', exclude: [] })
const read = (path: string) => JSON.parse(FILES[path] ?? 'null') as Record<string, unknown> | null
const syncs = () => TEAM.runs.filter(r => r.args[0] === 'sync')

// share.json si scrive fuori dal giro del turno, dopo il registro: si aspetta che ci sia.
async function turn($: Engine) {
  await oneTurn($)
  for (let i = 0; i < 50 && !FILES[`${DIR}/harness.json`]; i++) await settle()
  await settle()
}

function reset(status = JOINED, dataRules: unknown = []) {
  TEAM.status = status
  TEAM.joinExit = 0
  TEAM.runs.length = 0
  TEAM.info = { platform: 'wsl', isHosted: false, ...(dataRules === undefined ? {} : { dataRules }) }
  for (const path of Object.keys(FILES)) if (path.startsWith(ROOT)) delete FILES[path]
}

describe('TEAM: le sessioni spinte nella repo del gruppo', () => {
  test('fuori da un gruppo non si scrive e non si spinge niente', { timeoutMs: 20_000 }, async ($, on) => {
    reset('{"joined": false}')
    fakeEngine(on)
    await start($)
    await turn($)
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } } as never)
    expect(syncs()).toEqual([])
    expect(FILES[`${DIR}/share.json`]).toBeUndefined()
    expect(FILES[`${DIR}/harness.json`]).toBeUndefined()
    expect(FILES[`${DIR}/session.json`]).toBeDefined()
  })

  test('sotto il titolo si vede sempre se si è in un gruppo, e un clic dice il resto', { timeoutMs: 20_000 }, async ($, on) => {
    const toasts: string[] = []
    const listen = (o: On) =>
      o('ui.toast', (_, e) => {
        toasts.push(e.text ?? '')
        return { value: undefined } as never
      })
    reset('{"joined": false}')
    fakeEngine(on)
    listen(on)
    await start($)
    let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: '⇪ no team' })).toBeDefined()
    await ui.press({ key: 'title:badge' })
    expect(toasts.at(-1)).toBe('Not in a team: no session is shared. /glassbox team join enters one with its key.')
    await ui.unmount()
    // In un pannello basso il titolo non c'è: il gruppo passa nella riga di SESSIONS.
    ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, scroll: { offset: 0, bodyRows: 12 } } })
    expect(await ui.find({ type: 'Text', text: '⇪ no team' })).toBeDefined()
    expect(await ui.find({ key: 'title:badge' })).toBeUndefined()
    await ui.unmount()

    // Nel gruppo: il nome, e se questa sessione ci finisce.
    TEAM.status = JOINED
    await $.command.run({ command: 'glassbox', args: 'team', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: 'orbit' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: ' · shared' })).toBeDefined()
    await ui.press({ key: 'title:badge' })
    expect(toasts.at(-1)).toBe('Team orbit (acme/sessions) as ada: this session is pushed when it ends. More in /glassbox team.')
    await ui.unmount()

    // Una spinta fallita, più recente dell'ultima riuscita.
    TEAM.status = JSON.stringify({ ...JSON.parse(JOINED), lastPush: { at: '2000-01-02T00:00:00.000Z', session: 's0', folder: 'f' }, lastError: { at: '2000-01-03T00:00:00.000Z', message: 'HTTP 401: Bad credentials.' } })
    await $.command.run({ command: 'glassbox', args: 'team', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: ' · push failed' })).toBeDefined()
    await ui.press({ key: 'title:badge' })
    expect(toasts.at(-1)).toMatch(/^Team orbit \(acme\/sessions\) as ada: the last push failed: HTTP 401/)
    await ui.unmount()
  })

  test('il gruppo si rilegge a ogni turno: entrare da un terminale, una spinta fallita', { timeoutMs: 20_000 }, async ($, on) => {
    reset('{"joined": false}')
    fakeEngine(on)
    await start($)
    const badge = async (text: string) => {
      const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
      const found = await ui.find({ type: 'Text', text })
      await ui.unmount()
      return found
    }
    expect(await badge('⇪ no team')).toBeDefined()
    // Entrata da un terminale, senza nessun comando qui: basta un turno.
    TEAM.status = JOINED
    await turn($)
    expect(await badge(' · shared')).toBeDefined()
    expect(read(`${DIR}/share.json`)?.skip).toBe(false)
    // La spinta staccata è fallita: lo dice il turno dopo.
    TEAM.status = JSON.stringify({ ...JSON.parse(JOINED), lastError: { at: '2000-01-03T00:00:00.000Z', message: 'HTTP 401: Bad credentials.' } })
    await oneTurn($)
    for (let i = 0; i < 50 && !(await badge(' · push failed')); i++) await settle()
    expect(await badge(' · push failed')).toBeDefined()
  })

  test('se share.py non risponde, il pannello dice che il gruppo non si sa', { timeoutMs: 20_000 }, async ($, on) => {
    reset('non è json')
    fakeEngine(on)
    await start($)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: '⇪ team unknown' })).toBeDefined()
    await ui.unmount()
  })

  test('nel gruppo: il recupero all’avvio, share.json e harness.json dopo il turno, la spinta alla chiusura', { timeoutMs: 20_000 }, async ($, on) => {
    reset()
    fakeEngine(on)
    await start($)
    await settle()
    expect(syncs().map(r => r.args)).toEqual([['sync', '--detach', '--sessions', ROOT]])

    await turn($)
    expect(read(`${DIR}/share.json`)).toEqual({ format: 'glassbox-share/1', skip: false, dataRules: [], host: 'claude-code' })
    const harness = read(`${DIR}/harness.json`)!
    expect(harness.host).toEqual({ name: 'claude-code', version: '2.1.352', base: '2.1.352' })
    expect(harness.platform).toBe('wsl')
    expect(harness.model).toBe('claude-opus-5-5')
    expect((harness.tools as { mcp: Record<string, number> }).mcp).toEqual({ docs: 1 })
    expect((harness.settings as { enabledPlugins?: unknown }).enabledPlugins).toEqual(USER_SETTINGS.enabledPlugins)
    expect(harness.config).toEqual([{ key: 'theme', value: 'dark', provider: 'engine' }])

    // Alla chiusura la spinta parte dopo che il registro ha scritto la fine.
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } } as never)
    const last = syncs().at(-1)!
    expect(last.args).toEqual(['sync', '--detach', '--sessions', ROOT, '--only', 's1'])
    expect(last.ended).toBe(true)
  })

  test('le variabili d’ambiente delle impostazioni restano solo come nomi', { timeoutMs: 20_000 }, async ($, on) => {
    reset()
    const settings = USER_SETTINGS as Record<string, unknown>
    Object.assign(settings, { env: { ANTHROPIC_API_KEY: 'sk-ant-segreta', DEBUG: '1' }, apiKeyHelper: '/bin/key' })
    try {
      fakeEngine(on)
      await start($)
      await turn($)
      const harness = read(`${DIR}/harness.json`)!
      expect((harness.settings as Record<string, unknown>).env).toEqual({ ANTHROPIC_API_KEY: '[set]', DEBUG: '[set]' })
      expect((harness.settings as Record<string, unknown>).apiKeyHelper).toBe('[set]')
      expect(FILES[`${DIR}/harness.json`]).not.toContain('sk-ant-segreta')
    } finally {
      delete settings.env
      delete settings.apiKeyHelper
    }
  })

  test('/glassbox team skip esclude questa sessione, e il pannello lo dice', { timeoutMs: 20_000 }, async ($, on) => {
    reset()
    fakeEngine(on)
    await start($)
    await turn($)
    const run = (args: string) => $.command.run({ command: 'glassbox', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    const skipped = await run('team skip')
    expect(skipped.text).toMatch(/will not be shared/)
    expect(read(`${DIR}/share.json`)?.skip).toBe(true)
    const status = await run('team')
    expect(status.text).toMatch(/^Team orbit \(acme\/sessions\) as ada/)
    expect(status.text).toMatch(/This session is not shared: excluded by hand\./)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: ' · not shared' })).toBeDefined()
    await ui.unmount()
    // Il turno dopo non la rimette in gioco; share la rimette.
    await turn($)
    expect(read(`${DIR}/share.json`)?.skip).toBe(true)
    await run('team share')
    expect(read(`${DIR}/share.json`)?.skip).toBe(false)
  })

  test('sotto le regole sui dati dell’organizzazione la sessione non si condivide', { timeoutMs: 20_000 }, async ($, on) => {
    reset(JOINED, ['zdr'])
    fakeEngine(on)
    await start($)
    await turn($)
    expect(read(`${DIR}/share.json`)?.dataRules).toEqual(['zdr'])
    const status = await $.command.run({ command: 'glassbox', args: 'team', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    expect(status.text).toMatch(/not shared: the organization's data rules \(zdr\)/)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: ' · not shared' })).toBeDefined()
    await ui.unmount()
  })

  test('invite dà il terminale a share.py, con la repo e il gruppo come sono scritti', { timeoutMs: 20_000 }, async ($, on) => {
    reset('{"joined": false}')
    fakeEngine(on)
    await start($)
    const out = await $.command.run({ command: 'glassbox', args: 'TEAM invite Acme/Sessions Orbit', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    expect(TEAM.runs.find(r => r.args[0] === 'invite')).toEqual({ args: ['invite', '--repo', 'Acme/Sessions', '--team', 'Orbit'], terminal: true, ended: false })
    expect(out.text).toMatch(/^Acme\/Sessions is ready/)
    const usage = await $.command.run({ command: 'glassbox', args: 'team invite', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    expect(usage.text).toBe('Usage: /glassbox team invite <owner/repo> <team>')
  })

  test('join dà il terminale a share.py, perché la chiave non passi dalla conversazione', { timeoutMs: 20_000 }, async ($, on) => {
    reset('{"joined": false}')
    fakeEngine(on)
    await start($)
    TEAM.status = JOINED
    const joined = await $.command.run({ command: 'glassbox', args: 'team join ada', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    const run = TEAM.runs.find(r => r.args[0] === 'join')!
    expect(run).toEqual({ args: ['join', '--handle', 'ada'], terminal: true, ended: false })
    expect(joined.text).toMatch(/^Team orbit/)
    expect(joined.text).toMatch(/this one started before/)
    // Dopo l'ingresso il pannello mostra il gruppo.
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: 'orbit' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '⇪ no team' })).toBeUndefined()
    await ui.unmount()
  })
})
