// Dove gira Glassbox. Nasce come mod di Claude Code; lo stesso codice gira
// anche in pi, dentro l'adattatore in `pi/` alla radice della repo, che prima
// di caricare register.tsx cambia questi valori. Qui dentro c'è solo quello che
// tra i due agenti è diverso e che il pannello deve sapere.
export const host = {
  /** L'agente, come lo dice l'harness di una sessione condivisa con il gruppo. */
  name: 'claude-code' as 'claude-code' | 'pi',
  /** Il comando che riprende una sessione dal suo id. */
  resume: (sessionId: string): string => `claude --resume ${sessionId}`,
  /** Le sezioni che l'agente non ha: in pi non ci sono hook da shell. */
  hidden: [] as string[],
  /** I comandi che ricominciano da capo e che tornano indietro nella conversazione. */
  clear: '/clear',
  rewind: '/rewind',
  /** Il modello piccolo che scrive prosa e sintesi in fast, come lo chiama il pannello. */
  fast: 'Haiku',
  /** La versione da mostrare nel titolo; senza, quella del plugin di Claude Code. In pi è quella del pacchetto. */
  version: undefined as string | undefined,
}
