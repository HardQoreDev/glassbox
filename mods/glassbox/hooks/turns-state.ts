// I turni della sessione, raccolti dagli stessi hook di turn-inspector
// (claude-code-templates, hooks/turn-inspector.tsx): ogni richiesta al modello
// è un turno, con il suo input e il suo output. Gli hook osservano soltanto:
// ogni evento passa avanti com'è.
import type { EngineInterface, On, SessionContextBreakdown, SessionContextUsage, ToolCallInput, ToolCallResult } from 'claude-code'

import { outputOf, pruneContext, recordChunk, recordSent, registerContext, resetContext, sentMessages, toolsSeen } from './context'
import type { ApiMessage } from './context'
import { stepSeen } from './sessions'
import { endRecord, recordRequest, recordTurn } from './record'
import { afterTurn, endShare } from './share'
import { chunk, createLedger, promptStarted, stepEnded, stepStarted, systemTokens, toolAnswered } from './vendor/turns'
import type { Ledger, Turn } from './vendor/turns'
import { windowOf } from './stats'
import type { AgentUse, Seen, Tab } from './stats'
import { compacted, resetSmart } from './smart'
import { redraw } from './ui'

const KEEP = 200
const COLUMNS = 60

export const turns = {
  ledger: createLedger() as Ledger,
  live: undefined as Turn | undefined,
  expanded: new Set<number>(),
  // Segue l'ultimo turno: la sezione resta in fondo finché non la scorri su.
  follow: true,
  // Le richieste una per una, stats e analyze: dietro `details`; senza, il verdetto.
  showDetails: false,
  // La richiesta dopo la quale la conversazione è stata compattata.
  compactedAt: undefined as number | undefined,
  // La tendina delle statistiche in cima alla sezione, e la sua vista.
  showStats: false,
  statsTab: 'health' as Tab,
  // Quanto è pieno il contesto come lo misura il motore, e lo dice la status line.
  measured: undefined as SessionContextUsage | undefined,
  // Il contesto per categoria come lo divide /context, dopo l'ultimo turno.
  breakdown: undefined as SessionContextBreakdown | undefined,
  // Le chiamate agli strumenti della sessione, riuscite e fallite.
  calls: new Map<string, { count: number; failed: number }>(),
  // Le richieste dei subagent, per agente: il loro contesto resta fuori da questo.
  agents: new Map<string, AgentUse>(),
  // Gli skill caricati nella sessione.
  skills: new Set<string>(),
}

const safeJson = (v: unknown): string => {
  try {
    return typeof v === 'string' ? v : (JSON.stringify(v) ?? '')
  } catch {
    return ''
  }
}

/** L'ultima richiesta con la risposta arrivata. */
export const lastDone = (): Turn | undefined => [...turns.ledger.turns].reverse().find(t => t.input !== undefined)

/**
 * Quanto contesto è in uso, con gli stessi numeri della status line: l'input
 * dell'ultima richiesta, senza la risposta, sulla finestra di `windowOf`. Senza la
 * misura del motore, dal registro; dopo una compattazione, niente fino alla
 * richiesta dopo. `limit` è dove il motore compatta da solo, se è prima.
 */
export function contextUse(): { tokens?: number; window?: number; percent?: number; limit?: number } {
  const window = windowOf(turns.measured?.window ?? turns.ledger.window, turns.breakdown)
  const last = lastDone()
  const isCompacted = turns.compactedAt !== undefined && last !== undefined && last.n <= turns.compactedAt
  const tokens = turns.measured?.tokens ?? (isCompacted ? undefined : last?.input)
  const percent = tokens === undefined ? undefined : window ? Math.min(100, Math.round((tokens / window) * 100)) : undefined
  return { tokens, window, percent, limit: turns.breakdown?.autoCompactThreshold ?? window }
}

/**
 * La misura del motore arriva a fine turno, la status line si aggiorna a ogni
 * risposta: l'input di una risposta appena finita è la misura nuova.
 */
function measureStep(usage: StepUsage | null | undefined): void {
  const window = turns.measured?.window ?? turns.ledger.window
  if (!usage || !window) return
  const tokens = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  if (tokens > 0) turns.measured = { window, tokens }
}

/** Quello che la tendina sa oltre al registro: i messaggi dell'ultima richiesta vista partire, i subagent, gli skill. */
export function seenNow(): Seen {
  const last = lastDone()
  const messages = last ? sentMessages(last.n) : undefined
  return { ...(last && messages ? { sent: { n: last.n, messages } } : {}), agents: turns.agents, skills: turns.skills }
}

/** Rilegge in disparte il contesto per categoria, a meno che intanto ne arrivi uno più nuovo. */
function readBreakdown($: EngineInterface): void {
  const { ledger, breakdown: was } = turns
  void $.session
    .usage({ breakdown: 'summary', columns: COLUMNS })
    .then(u => {
      if (turns.ledger !== ledger || turns.breakdown !== was || !u.context.breakdown) return
      turns.breakdown = u.context.breakdown
      redraw($)
    })
    .catch(() => undefined)
}

/** All'avvio della sessione: un registro vuoto e la finestra di contesto. */
export async function startTurns($: EngineInterface): Promise<void> {
  turns.ledger = createLedger()
  turns.live = undefined
  turns.expanded.clear()
  turns.follow = true
  turns.breakdown = undefined
  turns.compactedAt = undefined
  resetSmart()
  turns.measured = undefined
  turns.showDetails = false
  turns.calls.clear()
  turns.agents.clear()
  turns.skills.clear()
  resetContext()
  const usage = await $.session.usage().catch(() => undefined)
  if (usage) {
    turns.ledger.window = usage.context.window
    turns.measured = usage.context
  }
  // Dove Claude Code compatta da solo, per la barra: si sa già prima della prima
  // risposta. La stima è locale, e la sessione non l'aspetta.
  readBreakdown($)
  // il primo turno di una sessione nuova misura quello che ogni richiesta porta con sé
  turns.ledger.isFresh = (await $.session.messages().catch(() => [1])).length === 0
}

/** La risposta di uno strumento è input nuovo per la richiesta dopo. */
export const toolDone = (e: ToolCallInput, r: ToolCallResult): void => {
  if (e.agentId !== undefined) return
  const text = r.deny ?? r.text ?? (r.result === undefined ? '' : safeJson(r.result))
  const isFailed = r.deny !== undefined || r.isError === true
  toolAnswered(turns.ledger, e.tool, text.length, isFailed)
  const c = turns.calls.get(e.tool) ?? { count: 0, failed: 0 }
  turns.calls.set(e.tool, { count: c.count + 1, failed: c.failed + (isFailed ? 1 : 0) })
  const skill = (e as unknown as { skill?: unknown }).skill
  if (e.tool === 'Skill' && typeof skill === 'string' && !isFailed) turns.skills.add(skill.replace(/^\//, ''))
}

type StepUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }

/** Una richiesta di un subagent: quanto ha mandato e quanto ha risposto, nel suo contesto. */
export function agentStep(id: string, usage: StepUsage | null | undefined): void {
  if (!usage) return
  const input = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  const a = turns.agents.get(id) ?? { requests: 0, peak: 0, input: 0, output: 0 }
  turns.agents.set(id, { requests: a.requests + 1, peak: Math.max(a.peak, input + usage.output_tokens), input: a.input + input, output: a.output + usage.output_tokens })
}

export const registerTurns = (on: On): void => {
  registerContext(on)

  on('turn.start', async ($, e, next) => {
    promptStarted(turns.ledger, e.turnId, e.text)
    return next(e)
  })

  // ogni richiesta del ciclo principale è un turno; il suo flusso dà i blocchi di output
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      const r = yield* next(e)
      agentStep(e.agentId, r.usage)
      return r
    }
    const turn = stepStarted(turns.ledger, e.turnId, e.index, e.model, KEEP)
    turns.live = turn
    pruneContext(turns.ledger.turns[0]?.n ?? turn.n)
    // I messaggi che la richiesta porta, letti mentre parte: la lettura non la
    // ritarda, e quelli in più (la risposta, se arriva prima) restano fuori.
    const sent: Promise<readonly ApiMessage[] | undefined> = $.session
      .messages({ as: 'api' })
      .then(m => {
        const list = e.messageCount > 0 && m.length > e.messageCount ? m.slice(0, e.messageCount) : m
        recordSent(turn.n, list)
        return list
      })
      .catch(() => undefined)
    redraw($)
    const names = new Map<number, string>()
    const stream = next(e)
    for await (const c of stream) {
      recordChunk(turn.n, c)
      let isNew = false
      if (c.kind === 'thinking') isNew = chunk(turn, c.index, 'thinking', c.text)
      else if (c.kind === 'text') isNew = chunk(turn, c.index, 'text', c.text)
      else if (c.kind === 'tool') {
        names.set(c.index, c.name)
        isNew = chunk(turn, c.index, 'tool_use', c.name, c.name)
      } else if (c.kind === 'input') isNew = chunk(turn, c.index, 'tool_use', c.json, names.get(c.index))
      if (isNew) redraw($)
      yield c
    }
    const r = await stream.result
    stepEnded(turns.ledger, turn, r.usage, r.stopReason)
    measureStep(r.usage)
    // La finestra di compattazione il motore la sa solo dopo la prima risposta: non si aspetta la fine del turno.
    if (e.index === 0) readBreakdown($)
    // La cache di questa sessione riparte da adesso: la sua riga in SESSIONS lo sa subito.
    stepSeen(r.usage)
    if (turns.live === turn) turns.live = undefined
    redraw($)
    // Su disco, fuori dal giro: la richiesta con il contesto che ha portato.
    void recordRequest(
      $,
      {
        n: turn.n,
        turnId: turn.turnId,
        step: turn.step,
        prompt: turn.prompt,
        model: e.model,
        effort: e.effort,
        stopReason: r.stopReason,
        usage: r.usage,
        isCompacted: turn.isCompacted,
        window: turns.ledger.window,
        messages: sent,
        output: outputOf(turn.n),
      },
      toolsSeen(),
    )
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined) {
      const usage = await $.session.usage({ breakdown: 'summary', columns: COLUMNS }).catch(() => undefined)
      const system = systemTokens(usage?.context.breakdown?.categories ?? [])
      if (system !== undefined) turns.ledger.system = system
      if (usage) turns.measured = usage.context
      if (usage?.context.breakdown) turns.breakdown = usage.context.breakdown
      redraw($)
      void recordTurn($, { breakdown: usage?.context.breakdown, calls: turns.calls, agents: turns.agents })
      void afterTurn($)
    }
    return r
  })

  // Una compattazione riuscita: il verdetto sull'ultima richiesta non vale più.
  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && r.skip === undefined) {
      turns.compactedAt = turns.ledger.turns.at(-1)?.n
      // Neanche la misura: fino alla risposta dopo non si sa quanto è pieno.
      if (turns.measured) turns.measured = { window: turns.measured.window }
      if (r.messages) compacted(e.trigger, e.instructions, r)
      redraw($)
    }
    return r
  }).catch(($, e, next) => next(e))

  // La fine della sessione, o un /clear, chiude il suo registro; poi parte la spinta al gruppo.
  on('session.end', async ($, e, next) => {
    await endRecord($, e.sessionId, e.reason).catch(() => undefined)
    await endShare($, e.sessionId, e.reason)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const r = await next(e)
    const was = turns.measured
    turns.measured = e.context
    turns.ledger.window = e.context.window
    if (was?.window !== e.context.window || was.tokens !== e.context.tokens) redraw($)
    return r
  })
}
