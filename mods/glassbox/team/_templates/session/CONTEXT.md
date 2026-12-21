---
type: session
status: {status}
member: {member}
team: {team}
project: {project}
project_path: {project_path}
session: {session}
started: {started}
ended: {ended}
end_reason: {end_reason}
host: {host}
host_version: {host_version}
glassbox: {glassbox}
platform: {platform}
models: {models}
requests: {requests}
prompts: {prompts}
tokens_input: {tokens_input}
tokens_output: {tokens_output}
cache_read: {cache_read}
cache_write: {cache_write}
context_peak: {context_peak}
window: {window}
compactions: {compactions}
tool_calls: {tool_calls}
tool_failed: {tool_failed}
subagents: {subagents}
masked: {masked}
---
# {title}

La sessione di {member} in `{project}`, dal {started} al {ended_text}. Richieste al modello: {requests}; prompt della persona: {prompts}. Il record lo scrive Glassbox; come si legge è in [CONTEXT.md](../../../../../CONTEXT.md) alla radice.

- [transcript.md](transcript.md): la conversazione
- [harness.json](harness.json): l'harness della sessione
- `raw/`: il registro completo, mascherato

## Strumenti

{tools}

## Il contesto alla fine

{breakdown}
