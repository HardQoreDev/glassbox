// TEAM: le sessioni spinte nella repo GitHub privata del gruppo, per
// migliorare insieme il modo di lavorare con l'agente. Il lavoro lo fa
// bin/share.py, staccato dalla sessione (alla chiusura un hook ha un secondo e
// mezzo); qui c'è quello che serve dalla sessione:
//
// - accanto al registro di ogni sessione (record.ts), `harness.json`, con cosa
//   lavora la persona, e `share.json`, se la sessione si può condividere:
//   esclusa a mano o no, e le regole sui dati dell'organizzazione, che solo la
//   sessione sa (`$.session.info().dataRules`);
// - alla chiusura, `share.py sync --detach --only <id>`: spinge questa;
// - all'avvio, `share.py sync --detach`: recupera quelle rimaste indietro;
// - i comandi `/glassbox team …` e la riga TEAM in SESSIONS.
//
// Si condivide solo dopo essere entrati in un gruppo (`/glassbox team join`):
// prima di allora qui non si scrive niente.
import type { EngineInterface } from 'claude-code'

import { host } from './host'
import { isRecording, recordDir, recordInfo, recordSettled, recordVersion, rootOf } from './record'
import { redraw } from './ui'

export const TEAM_COLOR = '#7ee0a1'

export type TeamStatus = {
  joined: boolean
  team?: string
  repo?: string
  branch?: string
  handle?: string
  joinedAt?: string
  exclude?: string[]
  pushed?: number
  held?: number
  lastPush?: { at: string; session: string; folder: string }
  lastError?: { at: string; message: string; session?: string }
}

/** Il pezzo di riga del pannello: testo e colore. */
type Seg = { text: string; color?: string; dim?: boolean; bold?: boolean }

export const team = {
  status: undefined as TeamStatus | undefined,
  // La sessione da non condividere: detto a mano, o letto dal suo share.json. Dopo
  // un /clear la sessione è un'altra e non c'è un session.start: va per id.
  skipped: '',
  // La sessione di adesso, l'ultima di cui si è letto share.json, e quella di cui si è scritto harness.json.
  current: '',
  seen: '',
  harnessFor: '',
  // L'errore che il pannello ha già detto, per non ridirlo.
  told: '',
  // Perché questa sessione non si condivide ('' se si condivide), riletto a ogni
  // turno e a ogni comando; e perché lo stato del gruppo non si è potuto leggere.
  why: undefined as string | undefined,
  unread: '',
}

function helper($: EngineInterface): string {
  return `${$.plugin.root}/bin/share.py`
}

function py($: EngineInterface, args: string[], init: { timeoutMs?: number } = {}) {
  return $.process.run(['python3', '-I', helper($), ...args], { timeoutMs: 10_000, ...init })
}

/** Una chiamata che in un altro agente può mancare: undefined invece di un errore. */
async function maybe<T>(f: () => Promise<T>): Promise<T | undefined> {
  try {
    return await f()
  } catch {
    return undefined
  }
}

/** Le regole sui dati sotto cui gira la sessione: null se non si sanno, e allora non si spinge. */
async function dataRules($: EngineInterface): Promise<readonly string[] | null> {
  // pi non sta sotto le regole di un'organizzazione di Claude.
  if (host.name === 'pi') return []
  return (await maybe(() => $.session.info()))?.dataRules ?? null
}

// Le impostazioni che portano una credenziale o la producono: resta che ci sono, non cosa dicono.
const HIDDEN = ['apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'otelHeadersHelper']

function cleanSettings(settings: unknown): Record<string, unknown> | undefined {
  if (!settings || typeof settings !== 'object') return undefined
  const out: Record<string, unknown> = { ...(settings as Record<string, unknown>) }
  const env = out.env
  if (env && typeof env === 'object') out.env = Object.fromEntries(Object.keys(env).map(k => [k, '[set]']))
  for (const key of HIDDEN) if (key in out) out[key] = '[set]'
  return out
}

/** Con cosa lavora la persona: l'agente, la macchina, il modello, /config, le impostazioni, gli strumenti. */
export async function harnessOf($: EngineInterface): Promise<Record<string, unknown>> {
  // Quello che non si è potuto leggere resta scritto, con il perché.
  const unread: Record<string, string> = {}
  const read = async <T>(name: string, f: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await f()
    } catch (err) {
      unread[name] = err instanceof Error ? err.message : String(err)
      return undefined
    }
  }
  const [version, info, machine, model, config, settings, tools] = await Promise.all([
    read('version', () => $.session.version()),
    read('info', () => $.session.info()),
    read('machine', () => $.session.machine()),
    read('model', () => $.session.model()),
    read('config', () => $.config.list()),
    read('settings', () => $.settings.read()),
    read('tools', () => $.tool.list()),
  ])
  const mcp: Record<string, number> = {}
  const byPlugin: Record<string, string[]> = {}
  const builtin: string[] = []
  let deferred = 0
  for (const t of tools ?? []) {
    if (t.isDeferred) deferred += 1
    if (t.name.startsWith('mcp__')) {
      const server = t.name.split('__')[1] ?? '?'
      mcp[server] = (mcp[server] ?? 0) + 1
    } else if (t.registeredBy && t.registeredBy.plugin !== 'engine') (byPlugin[t.registeredBy.plugin] ??= []).push(t.name)
    else builtin.push(t.name)
  }
  return {
    format: 'glassbox-harness/1',
    at: new Date().toISOString(),
    host: { name: host.name, version: version?.version ?? host.version ?? '', ...(version?.base ? { base: version.base } : {}), ...(version?.builtAt ? { builtAt: version.builtAt } : {}) },
    glassbox: recordVersion(),
    ...(info?.platform ? { platform: info.platform } : {}),
    ...(info ? { isHosted: info.isHosted === true, ...(info.agentType ? { agentType: info.agentType } : {}) } : {}),
    ...(machine ? { machine } : {}),
    ...(model ? { model } : {}),
    ...(config ? { config: config.map(r => ({ key: r.key, value: r.value, provider: r.provider.plugin })) } : {}),
    ...(settings ? { settings: cleanSettings(settings) } : {}),
    ...(tools ? { tools: { builtin, mcp, plugins: byPlugin, deferred, total: tools.length } } : {}),
    dataRules: info?.dataRules ?? (host.name === 'pi' ? [] : null),
    ...(Object.keys(unread).length ? { unread } : {}),
  }
}

/** Rilegge il gruppo da share.py status: mai il token. */
export async function refreshTeam($: EngineInterface): Promise<TeamStatus | undefined> {
  let out: Awaited<ReturnType<typeof py>> | undefined
  try {
    out = await py($, ['status'])
  } catch (err) {
    team.unread = err instanceof Error ? err.message : String(err)
    return team.status
  }
  try {
    if (out.exitCode !== 0) throw new Error(out.stderr.trim().split('\n').at(-1) || `share.py status exited ${out.exitCode}`)
    team.status = JSON.parse(out.stdout) as TeamStatus
    team.unread = ''
  } catch (err) {
    // un'uscita che non si legge lascia quello che si sapeva
    team.unread = err instanceof Error ? err.message : String(err)
  }
  return team.status
}

/** Rilegge perché questa sessione non si condividerebbe, per il pannello. */
export async function refreshWhy($: EngineInterface): Promise<void> {
  team.why = team.status?.joined ? await whyNot($).catch(() => undefined) : undefined
}

/**
 * Scrive accanto al registro della sessione share.json e, la prima volta,
 * harness.json. La prima volta legge anche lo share.json di prima: una
 * sessione esclusa a mano resta esclusa quando la si riprende.
 */
export async function writeShare($: EngineInterface, sessionId: string): Promise<void> {
  if (!team.status?.joined || !isRecording()) return
  const dir = await recordDir($, sessionId)
  team.current = sessionId
  if (team.seen !== sessionId) {
    team.seen = sessionId
    const before = await maybe(() => $.fs.read(`${dir}/share.json`))
    try {
      if (before && (JSON.parse(before) as { skip?: unknown }).skip === true) team.skipped = sessionId
    } catch {
      // illeggibile: si riscrive
    }
  }
  const share = { format: 'glassbox-share/1', skip: team.skipped === sessionId, dataRules: await dataRules($), host: host.name }
  await $.fs.write(`${dir}/share.json`, JSON.stringify(share, null, 1))
  if (team.harnessFor !== sessionId) {
    team.harnessFor = sessionId
    await $.fs.write(`${dir}/harness.json`, JSON.stringify(await harnessOf($), null, 1))
  }
}

/** Fa partire una spinta staccata dalla sessione; `only` la sessione che sta finendo. */
async function sync($: EngineInterface, only?: string): Promise<void> {
  const root = await rootOf($)
  await py($, ['sync', '--detach', '--sessions', root, ...(only ? ['--only', only] : [])], { timeoutMs: 1_200 })
}

const isUnder = (path: string, dir: string) => path === dir || path.startsWith(`${dir.replace(/\/$/, '')}/`)

/** Perché questa sessione non si condivide; '' se si condivide. */
async function whyNot($: EngineInterface): Promise<string> {
  const s = team.status
  if (!s?.joined) return 'not in a team'
  if (!isRecording()) return 'sessions are not recorded (recordSessions is off)'
  if (team.skipped === (await $.session.id())) return 'excluded by hand'
  const project = await $.session.root().catch(() => $.session.cwd())
  if ((s.exclude ?? []).some(dir => isUnder(project, dir))) return 'its project is excluded'
  const started = recordInfo()?.startedAt
  if (started && s.joinedAt && started < s.joinedAt) return 'it started before you joined'
  const rules = await dataRules($)
  if (rules === null) return "the organization's data rules are not known yet"
  if (rules.length > 0) return `the organization's data rules (${rules.join(', ')})`
  return ''
}

export type TeamState = 'unknown' | 'none' | 'failed' | 'not shared' | 'shared'

/** In che gruppo si è, e se questa sessione ci finisce. */
export function teamState(): TeamState {
  const s = team.status
  if (!s) return 'unknown'
  if (!s.joined) return 'none'
  if (s.lastError && (!s.lastPush || s.lastError.at > s.lastPush.at)) return 'failed'
  if (team.why || (team.skipped && team.skipped === team.current)) return 'not shared'
  return 'shared'
}

/**
 * Il gruppo in una riga, sotto il titolo del pannello: si vede sempre se si è in
 * un gruppo, quale, e se questa sessione ci verrà spinta.
 */
export function teamBadge(): Seg[] {
  const state = teamState()
  if (state === 'unknown') return [{ text: '⇪ team unknown', dim: true }]
  if (state === 'none') return [{ text: '⇪ no team', dim: true }]
  return [
    { text: '⇪ team ', dim: state !== 'failed', ...(state === 'failed' ? { color: 'red' } : {}) },
    { text: team.status!.team ?? '?', color: TEAM_COLOR, bold: state === 'shared' },
    state === 'failed' ? { text: ' · push failed', color: 'red' } : { text: ` · ${state}`, dim: true },
  ]
}

/** Quello che dice un clic sul gruppo: una riga, il resto è in /glassbox team. */
export function teamSummary(): string {
  const s = team.status
  const state = teamState()
  if (state === 'unknown') return `Glassbox could not read the team status${team.unread ? `: ${team.unread}` : ''}. It runs bin/share.py with python3.`
  if (state === 'none') return 'Not in a team: no session is shared. /glassbox team join enters one with its key.'
  const who = `Team ${s!.team} (${s!.repo}) as ${s!.handle}`
  if (state === 'failed') return `${who}: the last push failed: ${s!.lastError!.message} More in /glassbox team.`
  if (state === 'not shared') return `${who}: this session is not shared: ${team.why || 'excluded by hand'}. More in /glassbox team.`
  return `${who}: this session is pushed when it ends. More in /glassbox team.`
}

/** Il pezzo della riga di SESSIONS che dice del gruppo, quando il titolo non c'è. */
export function teamInfo(): Seg[] {
  return [{ text: ' · ', dim: true }, ...teamBadge()]
}

export const when = (iso?: string) => (iso ? iso.slice(0, 16).replace('T', ' ') : '')

/** Lo stato del gruppo in poche righe, per /glassbox team. */
async function describe($: EngineInterface): Promise<string> {
  const s = await refreshTeam($)
  if (!s?.joined)
    return `Glassbox is not in a team. /glassbox team join asks for the team key and your name in the team; /glassbox team invite <owner/repo> <team> prepares a private repository and prints its key. Both run ${helper($)}, which works from a terminal too.`
  const why = await whyNot($)
  const lines = [
    `Team ${s.team} (${s.repo}) as ${s.handle}, since ${when(s.joinedAt)}.`,
    why ? `This session is not shared: ${why}.` : 'This session is shared when it ends.',
    ...(s.exclude?.length ? [`Excluded projects: ${s.exclude.join(', ')}.`] : []),
    s.lastPush ? `Last push: ${when(s.lastPush.at)}, ${s.lastPush.folder}.` : 'Nothing pushed yet.',
    ...(s.lastError && (!s.lastPush || s.lastError.at > s.lastPush.at) ? [`Last error: ${s.lastError.message}`] : []),
    'skip | share this session · exclude | include this project · sync now · leave',
  ]
  return lines.join('\n')
}

/** `/glassbox team …`: le parole dopo `team`. */
export async function teamCommand($: EngineInterface, words: string[]): Promise<string> {
  const sub = (words[0] ?? '').toLowerCase()
  const arg = words[1] ?? ''
  const sessionId = await $.session.id()
  const project = await $.session.root().catch(() => $.session.cwd())
  const after = async (text: string) => {
    await refreshTeam($)
    await refreshWhy($)
    redraw($)
    return text
  }
  switch (sub) {
    case '':
    case 'status': {
      // describe rilegge il gruppo; il pannello deve dire lo stesso.
      const text = await describe($)
      await refreshWhy($)
      redraw($)
      return text
    }
    case 'join': {
      // La chiave si scrive nel terminale, a share.py: non passa dalla conversazione.
      // In pi il terminale non si presta: lo si fa in un altro.
      if (host.name !== 'claude-code') return after(`In a terminal, run: python3 ${helper($)} join`)
      const ran = await $.process.run(['python3', '-I', helper($), 'join', ...(arg ? ['--handle', arg] : [])], { terminal: true }).catch(() => undefined)
      if (!ran) return after(`Joining needs the terminal. In a terminal, run: python3 ${helper($)} join`)
      return after(ran.exitCode === 0 ? `${await describe($)}\nSessions started from now on are shared when they end; this one started before.` : 'Not joined: the reason is in the terminal above.')
    }
    case 'invite': {
      // Il token si scrive nel terminale e la chiave ci si stampa: nessuno dei due passa dalla conversazione.
      const name = words[2] ?? ''
      if (!arg || !name) return 'Usage: /glassbox team invite <owner/repo> <team>'
      if (host.name !== 'claude-code') return `In a terminal, run: python3 ${helper($)} invite --repo ${arg} --team ${name}`
      const ran = await $.process.run(['python3', '-I', helper($), 'invite', '--repo', arg, '--team', name], { terminal: true }).catch(() => undefined)
      if (!ran) return `Inviting needs the terminal. In a terminal, run: python3 ${helper($)} invite --repo ${arg} --team ${name}`
      return ran.exitCode === 0 ? `${arg} is ready, and its key was shown in the terminal. Whoever has the key joins with /glassbox team join.` : 'No key: the reason was in the terminal.'
    }
    case 'leave': {
      const ran = await py($, ['leave'])
      return after(ran.exitCode === 0 ? 'Left the team: nothing more is pushed. What is already in the repository stays there.' : ran.stderr.trim())
    }
    case 'skip':
    case 'share':
      // Si legge prima lo share.json di prima, poi vale quello che si è detto adesso.
      team.seen = sessionId
      team.current = sessionId
      team.skipped = sub === 'skip' ? sessionId : ''
      await writeShare($, sessionId).catch(() => undefined)
      return after(sub === 'skip' ? 'This session will not be shared. /glassbox team share undoes it.' : 'This session is shared when it ends.')
    case 'exclude':
    case 'include': {
      const ran = await py($, [sub, project])
      if (ran.exitCode !== 0) return after(ran.stderr.trim() || `${sub} failed`)
      return after(sub === 'exclude' ? `Sessions in ${project} are not shared any more.` : `Sessions in ${project} are shared again.`)
    }
    case 'sync':
      await recordSettled()
      await sync($)
      return after('Pushing the sessions that are due, in the background.')
    default:
      return 'Usage: /glassbox team [join [name] | invite <owner/repo> <team> | leave | skip | share | exclude | include | sync]'
  }
}

/** All'avvio della sessione: chi è il gruppo, e la spinta di quello che è rimasto indietro. */
export async function startShare($: EngineInterface): Promise<void> {
  team.skipped = ''
  team.seen = ''
  team.harnessFor = ''
  team.current = await $.session.id().catch(() => '')
  team.why = undefined
  const s = await refreshTeam($)
  await refreshWhy($)
  redraw($)
  // Sessioni cadute, o finite senza che la spinta partisse.
  if (s?.joined) await sync($).catch(() => undefined)
}

/**
 * Dopo un turno del ciclo principale, con il registro scritto: share.json e
 * harness.json accanto. Lo stato del gruppo si rilegge a ogni turno: si può
 * entrare o uscire da un terminale, una spinta staccata finisce bene o male, la
 * data di inizio arriva con il registro.
 */
export async function afterTurn($: EngineInterface): Promise<void> {
  const before = teamState()
  await refreshTeam($)
  if (team.status?.joined) {
    await recordSettled()
    await writeShare($, await $.session.id()).catch(err => {
      const message = err instanceof Error ? err.message : String(err)
      if (team.told === message) return
      team.told = message
      $.ui.log(`glassbox: team files not written: ${message}`)
    })
  }
  await refreshWhy($)
  if (teamState() !== before) redraw($)
}

/** Alla chiusura, con la fine già nel registro: c'è un secondo e mezzo, si fa solo partire share.py, che si stacca. */
export async function endShare($: EngineInterface, sessionId: string, reason: string): Promise<void> {
  if (team.status?.joined && reason !== 'unload') await sync($, sessionId).catch(() => undefined)
}
