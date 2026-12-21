#!/usr/bin/env python3
"""TEAM: le sessioni registrate da Glassbox, spinte nella repo GitHub del gruppo.

Il gruppo è una repo GitHub privata. Chi la gestisce crea un token
fine-grained con scrittura solo su quella repo e ne fa una chiave d'invito:

    python3 share.py invite --repo <owner>/<repo> --team <nome>

La chiave (`gbx1.…`) porta il nome del gruppo, la repo, il branch e il token:
chi la ha legge e scrive la repo, e va data solo a chi entra nel gruppo. Ognuno
entra con

    python3 share.py join [--handle <nome>]

(in Claude Code: /glassbox team join), che chiede la chiave senza mostrarla e
la tiene in CONFIG, leggibile solo da chi la scrive. Da lì, alla chiusura di
ogni sessione Glassbox lancia `share.py sync --detach --only <id>`, che si
stacca subito dalla sessione (alla chiusura un hook ha un secondo e mezzo) e
in background:

- legge il registro della sessione (record.ts: session.json, requests/,
  system/, analyses/, più harness.json e share.json che scrive share.ts);
- maschera i segreti riconoscibili per forma e per nome, e il contenuto dei
  file che sanno di segreto (vedi `Masker`);
- ne fa il record ICM della repo condivisa: CONTEXT.md dal timbro in
  team/_templates/session, transcript.md, harness.json, raw/ compresso;
- lo spinge con l'API Git di GitHub in un commit, riprovando se nel frattempo
  qualcun altro ha spinto. Nessun clone in locale, nessun token su disco
  fuori da CONFIG, nessun token negli argomenti di un processo.

All'avvio di ogni sessione `share.py sync --detach` recupera quello che è
rimasto indietro: sessioni finite senza che la spinta partisse (un crash, il
budget della chiusura finito) o cambiate dopo (una sessione ripresa).
Una sessione si spinge se è iniziata dopo l'ingresso nel gruppo, non è stata
esclusa (lei o il suo progetto), le regole sui dati dell'organizzazione la
lasciano uscire, e la repo è ancora privata. Lo stato di quello che è stato
spinto, file per file, è in STATE: un file uguale non si rimanda.

Solo libreria standard. GLASSBOX_TEAM_HOME e GLASSBOX_GITHUB_API spostano la
cartella dello stato e l'API (per i test).
"""
import argparse
import base64
import getpass
import gzip
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone

try:
    import fcntl
except ImportError:  # fuori da Unix si lavora senza turni
    fcntl = None

FORMAT = "glassbox-team/1"
SESSION_FORMAT = "glassbox-session/1"
KEY_PREFIX = "gbx1."
HERE = os.path.dirname(os.path.abspath(__file__))
SCAFFOLD = os.path.normpath(os.path.join(HERE, "..", "team"))
BASE = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
HOME = os.environ.get("GLASSBOX_TEAM_HOME") or os.path.join(BASE, "glassbox", "team")
SESSIONS = os.path.join(BASE, "glassbox", "sessions")
API = os.environ.get("GLASSBOX_GITHUB_API") or "https://api.github.com"
CONFIG = os.path.join(HOME, "config.json")
STATE = os.path.join(HOME, "state.json")
LOCK = os.path.join(HOME, "sync.lock")
QUEUE = os.path.join(HOME, "queue.txt")
LOG = os.path.join(HOME, "share.log")
# Una sessione non chiusa e ferma da tanto: è caduta, si spinge com'è.
STALE_S = 6 * 3600
# Quanto aspetta una spinta lanciata alla chiusura, perché il registro scriva la fine.
SETTLE_S = 2.5
RETRIES = 6
HANDLE_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,38}$")
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
SID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def log(msg):
    try:
        os.makedirs(HOME, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(f"{now_iso()} {msg}\n")
        if os.path.getsize(LOG) > 512 * 1024:
            with open(LOG, encoding="utf-8") as f:
                tail = f.readlines()[-500:]
            with open(LOG, "w", encoding="utf-8") as f:
                f.writelines(tail)
    except OSError:
        pass


# ---- configurazione e stato -------------------------------------------------


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_private(path, data):
    """Scrive un JSON leggibile solo da chi lo scrive, in un colpo solo."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        os.chmod(os.path.dirname(path), 0o700)
    except OSError:
        pass
    tmp = f"{path}.{os.getpid()}.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
    os.replace(tmp, path)


def load_config():
    cfg = read_json(CONFIG)
    if not isinstance(cfg, dict) or cfg.get("format") != FORMAT or not cfg.get("token"):
        return None
    return cfg


def load_state():
    st = read_json(STATE, {})
    if not isinstance(st, dict):
        st = {}
    st.setdefault("sessions", {})
    return st


# ---- la chiave --------------------------------------------------------------


def encode_key(team, repo, branch, token):
    payload = json.dumps({"v": 1, "t": team, "r": repo, "b": branch, "k": token}, separators=(",", ":"))
    return KEY_PREFIX + base64.urlsafe_b64encode(payload.encode()).decode().rstrip("=")


def decode_key(key):
    key = "".join(key.split())
    if not key.startswith(KEY_PREFIX):
        raise ValueError("not a Glassbox team key: it starts with gbx1.")
    body = key[len(KEY_PREFIX) :]
    try:
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except ValueError:
        raise ValueError("the key is damaged: copy it again, whole")
    if not isinstance(data, dict) or data.get("v") != 1 or not REPO_RE.match(str(data.get("r", ""))) or not data.get("k"):
        raise ValueError("the key is damaged: copy it again, whole")
    return {"team": str(data.get("t") or data["r"].split("/")[1]), "repo": data["r"], "branch": str(data.get("b") or "main"), "token": str(data["k"])}


# ---- il mascheramento -------------------------------------------------------

# Chiavi e token riconoscibili dalla forma: il pezzo intero diventa [REDACTED:<tipo>].
TOKENS = [
    ("private-key", r"-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END[A-Z ]*PRIVATE KEY-----|\Z)"),
    ("glassbox-key", r"gbx1\.[A-Za-z0-9_-]{16,}"),
    ("github", r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})"),
    ("anthropic", r"\bsk-ant-[A-Za-z0-9_-]{16,}"),
    ("openai", r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}"),
    ("aws", r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    ("google", r"\bAIza[0-9A-Za-z_-]{35}"),
    ("slack", r"\bxox[abprse]-[A-Za-z0-9-]{10,}"),
    ("slack-webhook", r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+"),
    ("stripe", r"\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}"),
    ("npm", r"\bnpm_[A-Za-z0-9]{36}\b"),
    ("jwt", r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    ("azure", r"(?i)(?<=AccountKey=)[A-Za-z0-9+/=]{20,}"),
]
TOKEN_RES = [(kind, re.compile(rx)) for kind, rx in TOKENS]
# Un'intestazione Authorization: resta il nome, va via la credenziale.
AUTH_RE = re.compile(r"(?i)(\bauthorization\b[\"']?\s*[:=]\s*[\"']?(?:bearer|basic|token|bot)?\s*)([A-Za-z0-9._~+/=-]{8,})")
# Credenziali in un URL: https://utente:password@host.
URL_CRED_RE = re.compile(r"\b([a-zA-Z][a-zA-Z0-9+.-]{0,20}://)[^/\s:@\"'<>]{1,200}:[^/\s@\"'<>]{1,200}@")
SECRET_WORDS = r"(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|credential|auth[_-]?key|session[_-]?key)"
# Un valore assegnato a un nome che sa di segreto: PASSWORD=…, api_key: "…". Il nome
# comincia dove comincia la parola ed è lungo al più 40 per parte: niente lavoro
# quadratico su una stringa lunga senza spazi (un'immagine in base64, un file minificato).
ASSIGN_RE = re.compile(
    r"""(?ix)
    (?P<key>["']?(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]{0,40}""" + SECRET_WORDS + r"""[A-Za-z0-9_.-]{0,40}["']?)
    (?P<sep>[ \t]*(?:=|:=|=>|:)[ \t]*)
    (?P<q>["']?)
    (?P<val>[^\s"'`,;]{4,})
    (?P=q)
    """
)
# Un campo di un oggetto con un nome che sa di segreto: il suo valore va via intero.
SECRET_KEY_RE = re.compile(r"(?i)" + SECRET_WORDS)
# Tranne questi: contano token, non li contengono.
COUNT_KEY_RE = re.compile(r"(?i)tokens$|token_?count|tokens?_?(?:in|out|used|limit|budget)|^max_?tokens")
NOT_SECRET = {"true", "false", "null", "none", "undefined", "nil", "string", "str", "number", "int", "boolean", "bool", "any", "unknown", "object", "bytes", "optional", "required", "redacted"}
# I file che sanno di segreto: quello che se ne legge o scrive non esce.
SECRET_NAME_RE = re.compile(
    r"(?i)^(?:\.env(?:\.[\w.-]+)?|[\w.-]*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc)|id_(?:rsa|dsa|ecdsa|ed25519)|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|credentials(?:\.json)?|[\w.-]*(?:credenzial|credential|secret|password|passwd)[\w.-]*)$"
)
CODE_EXT = {"ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "cs", "rb", "php", "swift", "c", "h", "cpp", "md", "html", "css", "scss", "vue", "svelte", "sql", "sh"}
WORD_RE = re.compile(r"[^\s\"'<>|;&()=`]+")
FILE_TOOLS = {"Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead"}
FILE_FIELDS = ("content", "old_string", "new_string", "edits", "new_source", "source")


def secret_name(path):
    """Il nome del file se sa di segreto, '' altrimenti."""
    name = re.split(r"[/\\]", path.strip().strip("\"'"))[-1]
    if not name or not SECRET_NAME_RE.match(name):
        return ""
    ext = name.rsplit(".", 1)[-1].lower() if "." in name.lstrip(".") else ""
    by_word = not re.match(r"(?i)^(?:\.env|[\w.-]*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc)$|id_|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|credentials)", name)
    # "secret" o "password" nel nome di un file di codice non lo fa segreto: è codice.
    if by_word and ext in CODE_EXT:
        return ""
    return name


def secret_in_command(command):
    """Il primo file che sa di segreto nominato in un comando di shell."""
    for word in WORD_RE.findall(command or ""):
        name = secret_name(word)
        if name:
            return name
    return ""


class Masker:
    """Maschera i testi di un record e conta quante cose ha tolto."""

    def __init__(self, literals=()):
        self.count = 0
        self.kinds = {}
        self.literals = sorted({s for s in literals if s and len(s) >= 8}, key=len, reverse=True)

    def _hit(self, kind, n=1):
        if n:
            self.count += n
            self.kinds[kind] = self.kinds.get(kind, 0) + n

    def _assign(self, m):
        val = m.group("val")
        low = val.lower().strip("[]")
        if val.isdigit() or low in NOT_SECRET or val.startswith(("[REDACTED", "[OMESSO", "${", "$(", "process.env", "os.environ", "env.", "<", "/", "./", "~/")):
            return m.group(0)
        # Senza virgolette un valore deve avere l'aria di un segreto: una cifra o un simbolo, niente chiamate.
        if not m.group("q") and ("(" in val or not re.search(r"[0-9\-_+/=!@#%^&*.~]", val)):
            return m.group(0)
        self._hit("secret")
        q = m.group("q")
        return f"{m.group('key')}{m.group('sep')}{q}[REDACTED:secret]{q}"

    def text(self, s):
        if not isinstance(s, str) or not s:
            return s
        for lit in self.literals:
            if lit in s:
                self._hit("glassbox-key", s.count(lit))
                s = s.replace(lit, "[REDACTED:glassbox-key]")
        for kind, rx in TOKEN_RES:
            s, n = rx.subn(f"[REDACTED:{kind}]", s)
            self._hit(kind, n)
        s, n = AUTH_RE.subn(lambda m: f"{m.group(1)}[REDACTED:auth]", s)
        self._hit("auth", n)
        s, n = URL_CRED_RE.subn(r"\1[REDACTED:url-credentials]@", s)
        self._hit("url-credentials", n)
        return ASSIGN_RE.sub(self._assign, s)

    def _field(self, key, v):
        """Il valore di un campo che si chiama come un segreto: `{"password": "…"}`, `"apiKey": "…"`."""
        if isinstance(v, str) and SECRET_KEY_RE.search(str(key)) and not COUNT_KEY_RE.search(str(key)):
            low = v.lower().strip()
            if len(v) >= 4 and not v.isdigit() and low not in NOT_SECRET and low != "[set]" and not v.startswith(("[REDACTED", "[OMESSO")):
                self._hit("secret-field")
                return "[REDACTED:secret-field]"
        return self.value(v)

    def value(self, v):
        if isinstance(v, str):
            return self.text(v)
        if isinstance(v, list):
            return [self.value(x) for x in v]
        if isinstance(v, dict):
            return {k: self._field(k, x) for k, x in v.items()}
        return v


def mask_output(o, masker):
    """Un blocco tool_use della risposta tiene l'input come JSON in `text`: lo si maschera da oggetto, campi compresi."""
    if not isinstance(o, dict) or o.get("kind") != "tool_use":
        return o
    try:
        inp = json.loads(o.get("text") or "")
    except ValueError:
        return o
    return {**o, "text": json.dumps(masker.value(inp), ensure_ascii=False)}


def omitted(name):
    return f"[OMESSO: file segreto {name}]"


class SecretFiles:
    """Toglie il contenuto dei file che sanno di segreto, seguendo le chiamate in ordine."""

    def __init__(self):
        self.ids = {}  # id della chiamata → nome del file
        self.bash_pending = ""
        self.count = 0

    def tool_input(self, name, tool_id, inp):
        if not isinstance(inp, dict):
            return inp
        secret = ""
        if name in FILE_TOOLS:
            secret = secret_name(str(inp.get("file_path") or inp.get("notebook_path") or inp.get("path") or ""))
        elif name == "Bash":
            secret = secret_in_command(str(inp.get("command") or ""))
        if not secret:
            return inp
        if tool_id:
            self.ids[tool_id] = secret
        out = dict(inp)
        for field in FILE_FIELDS:
            if field in out:
                out[field] = omitted(secret)
                self.count += 1
        return out

    def block(self, b):
        """Un blocco di un messaggio, con il contenuto segreto tolto."""
        if not isinstance(b, dict):
            return b
        t = b.get("type")
        if t == "tool_use":
            return {**b, "input": self.tool_input(str(b.get("name") or ""), str(b.get("id") or ""), b.get("input"))}
        if t == "tool_result" and str(b.get("tool_use_id") or "") in self.ids:
            self.count += 1
            return {**b, "content": omitted(self.ids[str(b.get("tool_use_id"))])}
        if t == "text":
            text = str(b.get("text") or "")
            m = re.search(r"<bash-input>([\s\S]*?)</bash-input>", text)
            if m:
                self.bash_pending = secret_in_command(m.group(1))
            if self.bash_pending and ("<bash-stdout>" in text or "<bash-stderr>" in text):
                name, self.bash_pending = self.bash_pending, ""
                self.count += 1
                head = text[: text.find("<bash-")] if "<bash-input>" not in text else text[: m.end()]
                return {**b, "text": f"{head}<bash-stdout>{omitted(name)}</bash-stdout><bash-stderr></bash-stderr>"}
        return b

    def output(self, o):
        """Un blocco della risposta come lo scrive record.ts: per tool_use, `text` è l'input in JSON."""
        if not isinstance(o, dict) or o.get("kind") != "tool_use":
            return o
        try:
            inp = json.loads(o.get("text") or "{}")
        except ValueError:
            return o
        out = self.tool_input(str(o.get("name") or ""), str(o.get("id") or ""), inp)
        return o if out is inp else {**o, "text": json.dumps(out, ensure_ascii=False)}


# ---- il record di una sessione ----------------------------------------------

# Le richieste vanno in raw/requests/ a blocchi di tante: un blocco pieno non
# cambia più, e una sessione ripresa rimanda solo l'ultimo.
CHUNK = 250


def read_text(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def listed(folder, sub, ext):
    d = os.path.join(folder, sub)
    return [os.path.join(d, n) for n in sorted(os.listdir(d)) if n.endswith(ext)] if os.path.isdir(d) else []


def title_of(title):
    """Un titolo scritto prima della 0.22.1 tiene i tag di un comando `/` o `!`: si legge come lo si è scritto."""
    text = str(title or "")
    name = re.search(r"<command-name>([\s\S]*?)</command-name>", text)
    args = re.search(r"<command-args>([\s\S]*?)(?:</command-args>|</?[a-z-]*$|$)", text)
    bash = re.search(r"<bash-input>([\s\S]*?)(?:</bash-input>|</?[a-z-]*$|$)", text)
    if name:
        return f"{name.group(1)} {args.group(1) if args else ''}"
    return f"! {bash.group(1)}" if bash else text


def one_line(text, width=120):
    text = re.sub(r"[\x00-\x1f\x7f-\x9f]+", " ", re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", str(text)))
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= width else text[: width - 1] + "…"


def call_label(name, inp):
    """Lo strumento e l'argomento che dice su cosa ha lavorato: `Read register.tsx`, `Bash npm test`."""
    i = inp if isinstance(inp, dict) else {}
    s = lambda k: str(i.get(k) or "")  # noqa: E731
    path = s("file_path") or s("notebook_path")
    if path:
        arg = re.split(r"[/\\]", path.rstrip("/"))[-1]
    elif name == "Bash":
        arg = s("command")
    elif name in ("Grep", "Glob"):
        arg = s("pattern")
    elif name == "WebFetch":
        arg = re.sub(r"^https?://", "", s("url"))
    elif name == "WebSearch":
        arg = s("query")
    elif name in ("Agent", "Task"):
        arg = s("description") or s("subagent_type")
    elif name == "Skill":
        arg = s("skill")
    else:
        arg = next((v for v in i.values() if isinstance(v, str)), "")
    tool = " ".join(name.split("__")[1:]) if name.startswith("mcp__") else name
    return f"{tool} {one_line(arg, 60)}".strip()


def size(n):
    return f"{n} B" if n < 1024 else f"{n / 1024:.1f} KB" if n < 1024 * 1024 else f"{n / 1024 / 1024:.1f} MB"


def result_text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(str(c.get("text") or "") if isinstance(c, dict) and c.get("type") == "text" else ("[immagine]" if isinstance(c, dict) and c.get("type") == "image" else json.dumps(c)) for c in content)
    return ""


def clip(text, lines=40):
    rows = text.rstrip("\n").split("\n")
    if len(rows) <= lines:
        return text.rstrip("\n")
    return "\n".join(rows[:lines]) + f"\n… ({len(rows) - lines} righe in più in raw/)"


def fence(text):
    ticks = "```"
    while ticks in text:
        ticks += "`"
    return f"{ticks}\n{text}\n{ticks}"


ESC_RE = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b.")
TAG_RE = re.compile(r"^\s*<([a-z][a-z0-9-]*)>")


def text_key(b):
    """Il testo che si legge, senza i reminder attaccati: lo stesso prompt rimandato ne porta altri."""
    text = re.sub(r"<system-reminder>[\s\S]*?</system-reminder>", "", str(b.get("text") or "")).strip()
    return hashlib.sha1(text.encode()).hexdigest()


class Transcript:
    """La conversazione da leggere, una richiesta alla volta: prompt, risposte, strumenti.

    Ogni messaggio si disegna una volta. Una richiesta porta uguali i primi `keep`
    messaggi della precedente e poi i suoi; quando il contesto viene riscritto in
    coda (la pulizia dei risultati vecchi, una sessione ripresa) tra i suoi ci sono
    anche messaggi già visti: un testo che era nella coda sostituita non si
    ridisegna, una risposta di uno strumento si disegna una volta sola per
    chiamata. Dopo una compattazione si salta solo il prompt rimasto senza risposta.
    """

    def __init__(self):
        self.out = []
        self.labels = {}
        self.had_output = True
        self.requests = 0
        self.turns = 0
        # Quello che la persona ha scritto: prompt, comandi `!` e `/`. Un turno può
        # partire anche senza, da una notifica o da un promemoria del sistema.
        self.prompts = 0
        # L'ultimo prompt disegnato: dopo una compattazione torna uguale se non aveva avuto risposta.
        self.last_prompt = ""
        self.compactions = 0
        self.context = []
        self.results = set()

    def _assistant(self, kind, text, name=None, tool_id=None, inp=None):
        if kind == "thinking":
            self.out.append(f"✻ ragionamento · {size(len(text))}")
        elif kind == "text":
            if text.strip():
                self.out.extend(["", "**Claude**", "", text.strip(), ""])
        elif kind == "tool_use":
            label = call_label(name or "tool", inp)
            if tool_id:
                self.labels[tool_id] = label
            self.out.append(f"→ {label}")

    def _user(self, b, at, beside_results=False):
        t = b.get("type")
        if t == "tool_result":
            tool_id = str(b.get("tool_use_id") or "")
            if tool_id in self.results:
                return
            self.results.add(tool_id)
            body = result_text(b.get("content"))
            label = self.labels.get(str(b.get("tool_use_id") or ""), "strumento")
            if b.get("is_error"):
                self.out.append(f"← {label} · ✗ {size(len(body))}: {one_line(body, 200)}")
            else:
                self.out.append(f"← {label} · {size(len(body))}")
            return
        if t == "image":
            self.out.append("[immagine]")
            return
        if t != "text":
            return
        text = str(b.get("text") or "")
        cmd = re.search(r"<bash-input>([\s\S]*?)</bash-input>", text)
        if cmd:
            self.prompts += 1
            self.out.extend(["", f"## ❯ ! {one_line(cmd.group(1), 200)}", f"<sub>{at}</sub>", ""])
            return
        if "<bash-stdout>" in text or "<bash-stderr>" in text:
            body = ESC_RE.sub("", re.sub(r"</?bash-(?:stdout|stderr)>", "", text))
            if body.strip():
                self.out.append(fence(clip(body.replace("\r\n", "\n").replace("\r", "\n"))))
            return
        name = re.search(r"<command-name>([\s\S]*?)</command-name>", text)
        if name:
            args = re.search(r"<command-args>([\s\S]*?)</command-args>", text)
            self.prompts += 1
            self.out.extend(["", f"## ❯ {one_line(name.group(1))} {one_line(args.group(1) if args else '')}".rstrip(), f"<sub>{at}</sub>", ""])
            return
        tag = TAG_RE.match(text)
        if tag:
            # Un reminder, una notifica, l'uscita di un comando locale: una riga con il peso.
            self.out.append(f"⚑ {'reminder' if tag.group(1) == 'system-reminder' else tag.group(1)} · {size(len(text))}")
            return
        text = re.sub(r"<system-reminder>[\s\S]*?</system-reminder>", "", text).strip()
        if text and beside_results:
            # Accanto alle risposte degli strumenti un testo è del sistema ("Tool loaded."), non un prompt.
            self.out.append(f"⚑ {one_line(text, 120)}")
        elif text:
            self.prompts += 1
            self.last_prompt = text_key(b)
            self.out.extend(["", "## ❯ Prompt", f"<sub>{at}</sub>", "", text, ""])

    def add(self, r):
        at = str(r.get("at") or "")[:16].replace("T", " ")
        if r.get("step") == 0:
            self.turns += 1
        prompts, compactions, start = self.prompts, self.compactions, len(self.out)
        if not isinstance(r.get("messages"), list):
            # Messaggi non letti: la richiesta dopo li riporta tutti.
            self.requests += 1
            self.had_output = bool(r.get("output"))
            return
        messages = [m for m in r["messages"] if isinstance(m, dict)]
        keep = int(r.get("keep") or 0)
        replaced = self.context[keep:]
        # I testi della coda sostituita, contati: quelli che tornano uguali non sono nuovi.
        old = {}
        for m in replaced:
            if m.get("role") == "user":
                for b in m.get("content") or []:
                    if isinstance(b, dict) and b.get("type") == "text":
                        old[text_key(b)] = old.get(text_key(b), 0) + 1
        shown = messages
        if keep == 0 and self.requests > 0 and messages and (not self.context or messages[0] != self.context[0]):
            # Una compattazione: un riassunto al posto della conversazione. Una
            # sessione ripresa, invece, ricomincia dallo stesso primo messaggio.
            self.compactions += 1
            # Dopo il riassunto viene il prompt di adesso: è già disegnato solo se la
            # richiesta prima lo portava e non ha avuto risposta. Un testo uguale più
            # indietro nella sessione ("1", "sì") è un altro prompt.
            old = {self.last_prompt: 1} if self.last_prompt and not self.had_output else {}
            first = messages[0]
            summary = sum(len(str(b.get("text") or "")) for b in first.get("content") or [] if isinstance(b, dict) and b.get("type") == "text" and not TAG_RE.match(str(b.get("text") or "")))
            self.out.extend(["", f"## ⟲ Compattazione · riassunto di {size(summary)}", f"<sub>{at}</sub>", ""])
            shown = messages[1:]
        self.context = self.context[:keep] + messages
        self.requests += 1
        for m in shown:
            if m.get("role") == "assistant":
                for b in m.get("content") or []:
                    if not isinstance(b, dict):
                        continue
                    if self.had_output:
                        if b.get("type") == "tool_use":
                            self.labels[str(b.get("id") or "")] = call_label(str(b.get("name") or ""), b.get("input"))
                        continue
                    t = b.get("type")
                    self._assistant(t, str(b.get("thinking") if t == "thinking" else b.get("text") or ""), b.get("name"), str(b.get("id") or ""), b.get("input"))
                continue
            blocks = [b for b in m.get("content") or [] if isinstance(b, dict)]
            # A metà turno un testo accanto alle risposte degli strumenti è del sistema;
            # all'inizio di un turno è la persona, che ha scritto mentre uno strumento girava.
            beside = r.get("step") != 0 and any(b.get("type") == "tool_result" for b in blocks)
            for b in blocks:
                if b.get("type") == "text" and old.get(text_key(b), 0) > 0:
                    old[text_key(b)] -= 1
                    continue
                self._user(b, at, beside)
        if r.get("step") == 0 and self.prompts == prompts and self.compactions == compactions:
            self.out[start:start] = ["", "## ⚑ Turno senza prompt", f"<sub>{at}</sub>", ""]
        outs = [o for o in r.get("output") or [] if isinstance(o, dict)]
        for o in outs:
            if o.get("kind") == "tool_use":
                try:
                    inp = json.loads(o.get("text") or "{}")
                except ValueError:
                    inp = {}
                self._assistant("tool_use", "", o.get("name"), str(o.get("id") or ""), inp)
            else:
                self._assistant(o.get("kind"), str(o.get("text") or ""))
        self.had_output = bool(outs)

    def text(self, title, member, project):
        head = [f"# {title}", "", f"La conversazione di {member} in `{project or '?'}`, mascherata. Il testo intero dei risultati, dei reminder e del ragionamento è in `raw/`.", ""]
        return "\n".join(head + self.out).rstrip() + "\n"


def tools_of(system):
    """Gli strumenti per provenienza dall'ultima istantanea del prompt di sistema, quando la sessione non li ha dati."""
    tools = [t for t in system.get("tools") or [] if isinstance(t, dict)]
    mcp = {}
    for t in tools:
        name = str(t.get("name") or "")
        if name.startswith("mcp__"):
            server = name.split("__")[1]
            mcp[server] = mcp.get(server, 0) + 1
    builtin = [str(t.get("name")) for t in tools if not str(t.get("name") or "").startswith("mcp__")]
    return {"builtin": builtin, "mcp": mcp, "deferred": sum(1 for t in tools if t.get("isDeferred")), "total": len(tools), "from": "system prompt snapshot"}


# Dati cifrati che solo l'API sa leggere: la firma del ragionamento, il ragionamento
# oscurato. Pesano un quarto di un registro e non si comprimono; resta il loro peso.
OPAQUE_KEYS = {"signature", "encrypted_content"}


def drop_opaque(v):
    if isinstance(v, list):
        return [drop_opaque(x) for x in v]
    if not isinstance(v, dict):
        return v
    out = {}
    for k, x in v.items():
        if isinstance(x, str) and len(x) > 64 and (k in OPAQUE_KEYS or (k == "data" and v.get("type") == "redacted_thinking")):
            out[k] = f"[cifrato: {size(len(x))}]"
        else:
            out[k] = drop_opaque(x)
    return out


def gz_lines(rows):
    """Righe JSON compresse, sempre uguali per lo stesso contenuto: si confrontano con l'hash."""
    return gzip.compress("".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in rows).encode(), mtime=0)


def yaml_value(v):
    return one_line(v if v is not None else "", 400)


def table(rows, head):
    if not rows:
        return "Niente da dire."
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    lines += ["| " + " | ".join(str(c).replace("|", "\\|") for c in row) + " |" for row in rows]
    return "\n".join(lines)


def slug(text, width=40):
    s = re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")
    return s[:width].strip("-") or "progetto"


def session_folder(handle, meta):
    started = str(meta.get("startedAt") or now_iso())
    project = os.path.basename(str(meta.get("project") or "").rstrip("/")) or "progetto"
    sid = str(meta.get("sessionId") or "sessione")
    return f"members/{handle}/sessions/{started[:7]}/{started[:10]}_{slug(project)}_{sid[:8]}"


def export(folder, cfg, masker):
    """I file del record nella repo condivisa (percorso → byte), letti e mascherati una richiesta alla volta."""
    handle = cfg["handle"]
    meta = read_json(os.path.join(folder, "session.json"), {})
    where = session_folder(handle, meta)
    files = {}
    secrets = SecretFiles()
    tr = Transcript()
    rows, first = [], 1

    def flush():
        if rows:
            files[f"{where}/raw/requests/{first:05d}.jsonl.gz"] = gz_lines(rows)

    for i, path in enumerate(listed(folder, "requests", ".json"), 1):
        r = read_json(path)
        if not isinstance(r, dict):
            continue
        if isinstance(r.get("messages"), list):
            r["messages"] = [{**m, "content": [secrets.block(b) for b in m.get("content") or []]} if isinstance(m, dict) else m for m in r["messages"]]
        if isinstance(r.get("output"), list):
            r["output"] = [mask_output(secrets.output(o), masker) for o in r["output"]]
        r = masker.value(drop_opaque(r))
        tr.add(r)
        rows.append(r)
        if len(rows) == CHUNK:
            flush()
            rows, first = [], i + 1
    flush()

    systems = [masker.value(x) for x in (read_json(p) for p in listed(folder, "system", ".json")) if isinstance(x, dict)]
    if systems:
        files[f"{where}/raw/system.jsonl.gz"] = gz_lines(systems)
    for path in listed(folder, "analyses", ".md"):
        body = read_text(path)
        if body is not None:
            files[f"{where}/raw/analyses/{os.path.basename(path)}"] = masker.text(body).encode()
    harness = read_json(os.path.join(folder, "harness.json"))
    harness = masker.value(harness) if isinstance(harness, dict) else None
    if harness is not None and "tools" not in harness and systems:
        harness["tools"] = tools_of(systems[-1])
    meta = masker.value(meta)
    files[f"{where}/raw/session.json"] = (json.dumps(meta, ensure_ascii=False, indent=1) + "\n").encode()
    if harness is not None:
        files[f"{where}/harness.json"] = (json.dumps(harness, ensure_ascii=False, indent=1) + "\n").encode()

    project = os.path.basename(str(meta.get("project") or "").rstrip("/"))
    title = one_line(title_of(meta.get("title")) or "Sessione senza titolo")
    files[f"{where}/transcript.md"] = tr.text(title, handle, project).encode()
    tools = meta.get("tools") if isinstance(meta.get("tools"), dict) else {}
    tool_rows = sorted(((name, t.get("count", 0), t.get("failed", 0)) for name, t in tools.items() if isinstance(t, dict)), key=lambda x: -int(x[1] or 0))
    breakdown = meta.get("breakdown") if isinstance(meta.get("breakdown"), dict) else {}
    host = (harness or {}).get("host") if isinstance((harness or {}).get("host"), dict) else {}
    tokens = meta.get("tokens") if isinstance(meta.get("tokens"), dict) else {}
    context = meta.get("context") if isinstance(meta.get("context"), dict) else {}
    fields = {
        "status": "ended" if meta.get("endedAt") else "open",
        "member": handle,
        "team": cfg.get("team", ""),
        "project": project,
        "project_path": meta.get("project", ""),
        "session": meta.get("sessionId", ""),
        "started": meta.get("startedAt", ""),
        "ended": meta.get("endedAt", ""),
        "end_reason": meta.get("endReason", ""),
        "host": host.get("name", ""),
        "host_version": host.get("version", ""),
        "glassbox": meta.get("glassbox", ""),
        "platform": (harness or {}).get("platform", ""),
        "models": ", ".join(str(m) for m in meta.get("models") or []),
        "requests": meta.get("requests", 0),
        "prompts": tr.prompts,
        "tokens_input": tokens.get("input", 0),
        "tokens_output": tokens.get("output", 0),
        "cache_read": tokens.get("cacheRead", 0),
        "cache_write": tokens.get("cacheWrite", 0),
        "context_peak": context.get("peak", 0),
        "window": meta.get("window", ""),
        "compactions": tr.compactions,
        "tool_calls": sum(int(t.get("count") or 0) for t in tools.values() if isinstance(t, dict)),
        "tool_failed": sum(int(t.get("failed") or 0) for t in tools.values() if isinstance(t, dict)),
        "subagents": (meta.get("subagents") or {}).get("count", 0) if isinstance(meta.get("subagents"), dict) else 0,
    }
    values = {k: yaml_value(v) for k, v in fields.items()}
    values["ended_text"] = values["ended"] or "adesso (in corso)"
    values["masked"] = str(masker.count + secrets.count)
    values["title"] = title
    values["tools"] = table(tool_rows, ["Strumento", "Chiamate", "Fallite"])
    values["breakdown"] = table([(c.get("name"), c.get("tokens")) for c in breakdown.get("categories") or [] if isinstance(c, dict)], ["Categoria", "Token"])
    stamp = read_text(os.path.join(SCAFFOLD, "_templates", "session", "CONTEXT.md")) or ""
    files[f"{where}/CONTEXT.md"] = stamp.format_map(values).encode()
    return where, files, harness


# ---- GitHub -----------------------------------------------------------------


class GitHubError(Exception):
    def __init__(self, status, message):
        super().__init__(f"GitHub {status}: {message}")
        self.status = status


class GitHub:
    """Le poche chiamate dell'API Git di GitHub che servono per spingere file."""

    def __init__(self, repo, token, api=API):
        self.repo, self.token, self.api = repo, token, api.rstrip("/")

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(f"{self.api}/repos/{self.repo}{path}", data=data, method=method)
        req.add_header("Authorization", f"Bearer {self.token}")
        req.add_header("Accept", "application/vnd.github+json")
        req.add_header("X-GitHub-Api-Version", "2022-11-28")
        req.add_header("User-Agent", "glassbox-team")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=300) as res:
                raw = res.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            try:
                message = json.loads(e.read()).get("message", "")
            except ValueError:
                message = e.reason
            raise GitHubError(e.code, message)

    def info(self):
        return self.call("GET", "")

    def head(self, branch):
        """Lo sha dell'ultimo commit del branch; None se la repo è vuota."""
        try:
            return self.call("GET", f"/git/ref/heads/{branch}")["object"]["sha"]
        except GitHubError as e:
            if e.status in (404, 409):
                return None
            raise

    def tree_of(self, commit):
        return self.call("GET", f"/git/commits/{commit}")["tree"]["sha"]

    def blob(self, data):
        return self.call("POST", "/git/blobs", {"content": base64.b64encode(data).decode(), "encoding": "base64"})["sha"]

    def tree(self, base, entries):
        return self.call("POST", "/git/trees", {"base_tree": base, "tree": entries})["sha"]

    def commit(self, message, tree, parent, author=None):
        body = {"message": message, "tree": tree, "parents": [parent], **({"author": author} if author else {})}
        return self.call("POST", "/git/commits", body)["sha"]

    def move(self, branch, sha):
        """Sposta il branch al commit; False se qualcuno ha spinto nel frattempo."""
        try:
            self.call("PATCH", f"/git/refs/heads/{branch}", {"sha": sha, "force": False})
            return True
        except GitHubError as e:
            if e.status in (409, 422):
                return False
            raise

    def put(self, path, data, message, branch, author=None):
        """Il primo file di una repo vuota: l'API Git non scrive dove non c'è un commit."""
        body = {"message": message, "content": base64.b64encode(data).decode(), "branch": branch, **({"author": author} if author else {})}
        self.call("PUT", f"/contents/{path}", body)

    def read(self, path, branch):
        try:
            out = self.call("GET", f"/contents/{path}?ref={branch}")
        except GitHubError as e:
            if e.status == 404:
                return None
            raise
        return base64.b64decode(out.get("content") or "") if isinstance(out, dict) else None


def blob_sha(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def author_of(handle):
    """L'autore di un commit: la persona del gruppo. Il token è uno per tutti, quindi
    chi lo ha creato resta il committer; l'indirizzo .invalid non porta a nessun account."""
    return {"name": handle, "email": f"{handle}@glassbox.invalid"}


def commit_files(gh, branch, files, message, author=None):
    """Un commit con questi file sopra l'ultimo del branch, riprovato se qualcuno spinge prima."""
    if not files:
        return None
    head = gh.head(branch)
    if head is None:
        # Il primo file non in .github/: scriverci vuole un permesso in più.
        first = next((p for p in sorted(files) if not p.startswith(".github/")), sorted(files)[0])
        gh.put(first, files[first], message, branch, author)
        files = {p: d for p, d in files.items() if p != first}
        if not files:
            return gh.head(branch)
        head = gh.head(branch)
    shas = {}
    for path, data in files.items():
        sha = blob_sha(data)
        if sha not in shas.values():
            got = gh.blob(data)
            if got != sha:
                raise GitHubError(0, f"blob {path} stored as {got}, expected {sha}")
        shas[path] = sha
    entries = [{"path": p, "mode": "100644", "type": "blob", "sha": s} for p, s in sorted(shas.items())]
    for attempt in range(RETRIES):
        tree = gh.tree(gh.tree_of(head), entries)
        commit = gh.commit(message, tree, head, author)
        if gh.move(branch, commit):
            return commit
        time.sleep(min(8, 0.5 * 2**attempt))
        head = gh.head(branch)
    raise GitHubError(0, f"the branch kept moving: gave up after {RETRIES} tries")


def check_repo(gh):
    """La repo deve esserci, essere privata e scrivibile con questo token."""
    info = gh.info()
    if not info.get("private"):
        raise GitHubError(0, f"{gh.repo} is public: Glassbox pushes sessions only to a private repository")
    if not (info.get("permissions") or {}).get("push"):
        raise GitHubError(0, f"the token cannot write to {gh.repo}")
    return info


# ---- la spinta --------------------------------------------------------------


def is_excluded(project, exclude):
    project = os.path.normpath(str(project or ""))
    for e in exclude or []:
        e = os.path.normpath(str(e))
        if project == e or project.startswith(e.rstrip(os.sep) + os.sep):
            return True
    return False


def hold_reason(cfg, meta, share):
    if share is None:
        return "no share.json: recorded before this Glassbox version"
    if share.get("skip"):
        return "skipped"
    rules = share.get("dataRules")
    if rules is None:
        return "data rules not known"
    if rules:
        return f"data rules: {', '.join(str(r) for r in rules)}"
    if is_excluded(meta.get("project"), cfg.get("exclude")):
        return "project excluded"
    return ""


def pending(cfg, state, root, only=()):
    """Le sessioni da spingere: cartella, riassunto, share.json."""
    joined = str(cfg.get("joinedAt") or "")
    try:
        joined_ts = datetime.fromisoformat(joined.replace("Z", "+00:00")).timestamp()
    except ValueError:
        joined_ts = 0
    out = []
    try:
        projects = os.listdir(root)
    except OSError:
        return out
    for project in projects:
        pdir = os.path.join(root, project)
        try:
            sessions = os.listdir(pdir)
        except OSError:
            continue
        for sid in sessions:
            folder = os.path.join(pdir, sid)
            path = os.path.join(folder, "session.json")
            try:
                mtime = os.path.getmtime(path)
            except OSError:
                continue
            if mtime < joined_ts and sid not in only:
                continue
            meta = read_json(path)
            if not isinstance(meta, dict) or meta.get("format") != SESSION_FORMAT or not SID_RE.match(str(meta.get("sessionId") or "")):
                continue
            if str(meta.get("startedAt") or "") < joined or not meta.get("requests"):
                continue
            share = read_json(os.path.join(folder, "share.json"))
            share = share if isinstance(share, dict) else None
            done = state["sessions"].get(meta["sessionId"], {})
            reason = hold_reason(cfg, meta, share)
            if reason:
                if done.get("held") != reason:
                    state["sessions"][meta["sessionId"]] = {**done, "held": reason}
                continue
            if done.get("updatedAt") == meta.get("updatedAt") and done.get("endedAt") == meta.get("endedAt") and not done.get("held"):
                continue
            is_stale = time.time() - mtime > STALE_S
            if not meta.get("endedAt") and not is_stale and meta["sessionId"] not in only:
                continue
            out.append((folder, meta))
    out.sort(key=lambda x: str(x[1].get("startedAt") or ""))
    return out


def push_session(gh, cfg, state, folder, meta):
    masker = Masker([cfg.get("token", "")])
    where, files, harness = export(folder, cfg, masker)
    sid = meta["sessionId"]
    done = state["sessions"].get(sid, {})
    known = done.get("blobs") or {}
    # L'harness della persona è quello della sua sessione più recente.
    started = str(meta.get("startedAt") or "")
    if harness is not None and started >= str(state.get("harnessAt") or ""):
        files[f"members/{cfg['handle']}/harness.json"] = files[f"{where}/harness.json"]
    changed = {p: d for p, d in files.items() if known.get(p) != blob_sha(d)}
    title = one_line(masker.text(title_of(meta.get("title")) or "sessione"), 60)
    status = "ended" if meta.get("endedAt") else "open"
    project = os.path.basename(str(meta.get("project") or "").rstrip("/"))
    commit_files(gh, cfg["branch"], changed, f"{cfg['handle']} · {project} · {title} ({status})", author_of(cfg["handle"]))
    if harness is not None and started >= str(state.get("harnessAt") or ""):
        state["harnessAt"] = started
    state["sessions"][sid] = {
        "folder": where,
        "updatedAt": meta.get("updatedAt"),
        "endedAt": meta.get("endedAt"),
        "pushedAt": now_iso(),
        "blobs": {p: blob_sha(d) for p, d in files.items()},
    }
    return where, len(changed)


def take_queue():
    try:
        with open(QUEUE, encoding="utf-8") as f:
            ids = {line.strip() for line in f if SID_RE.match(line.strip())}
        os.remove(QUEUE)
        return ids
    except OSError:
        return set()


def sync(root, only=(), settle=0.0):
    cfg = load_config()
    if not cfg:
        return 0
    os.makedirs(HOME, exist_ok=True)
    lock = open(LOCK, "w")
    if fcntl is not None:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            # Un'altra spinta è in corso: lascia la sessione in coda, la prende lei.
            if only:
                with open(QUEUE, "a", encoding="utf-8") as f:
                    f.writelines(f"{sid}\n" for sid in only)
            return 0
    try:
        if settle:
            time.sleep(settle)
        wanted = set(only)
        while True:
            state = load_state()
            gh = GitHub(cfg["repo"], cfg["token"], cfg.get("api") or API)
            try:
                check_repo(gh)
            except (GitHubError, OSError) as e:
                state["lastError"] = {"at": now_iso(), "message": str(e)}
                write_private(STATE, state)
                log(f"sync stopped: {e}")
                return 1
            todo = pending(cfg, state, root, wanted)
            for folder, meta in todo:
                try:
                    where, n = push_session(gh, cfg, state, folder, meta)
                    state["lastPush"] = {"at": now_iso(), "session": meta["sessionId"], "folder": where}
                    state.pop("lastError", None)
                    log(f"pushed {meta['sessionId']} to {where} ({n} files)")
                except (GitHubError, OSError, ValueError) as e:
                    state["lastError"] = {"at": now_iso(), "message": str(e), "session": meta["sessionId"]}
                    log(f"push of {meta['sessionId']} failed: {e}")
                write_private(STATE, state)
            write_private(STATE, state)
            more = take_queue()
            if not more:
                return 0
            wanted = more
    finally:
        lock.close()


def detach():
    """Si stacca dalla sessione: il genitore torna subito, il figlio lavora da solo."""
    if not hasattr(os, "fork"):
        import subprocess

        argv = [sys.executable, "-I", os.path.abspath(__file__)] + [a for a in sys.argv[1:] if a != "--detach"]
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen(argv, creationflags=flags, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        sys.exit(0)
    if os.fork() > 0:
        os._exit(0)
    # Le pipe del chiamante si chiudono qui: chi aspetta l'uscita non aspetta il lavoro.
    devnull = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(devnull, fd)
    os.setsid()
    if os.fork() > 0:
        os._exit(0)


# ---- i comandi --------------------------------------------------------------


def read_secret(prompt):
    if sys.stdin.isatty():
        return getpass.getpass(prompt).strip()
    return sys.stdin.readline().strip()


def ask(prompt, default):
    if not sys.stdin.isatty():
        return default
    got = input(f"{prompt} [{default}]: ").strip()
    return got or default


def default_handle():
    name = os.environ.get("USER") or os.environ.get("USERNAME") or "me"
    return slug(name, 39)


def scaffold_files():
    out = {}
    for top, dirs, names in os.walk(SCAFFOLD):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for name in names:
            path = os.path.join(top, name)
            rel = os.path.relpath(path, SCAFFOLD).replace(os.sep, "/")
            with open(path, "rb") as f:
                out[rel] = f.read()
    return out


def cmd_invite(args):
    if not REPO_RE.match(args.repo):
        raise SystemExit("--repo is <owner>/<repository>")
    token = read_secret("GitHub token (fine-grained: Contents read and write, this repository only): ")
    if not token:
        raise SystemExit("no token given")
    gh = GitHub(args.repo, token)
    info = check_repo(gh)
    branch = args.branch or info.get("default_branch") or "main"
    if gh.read("AGENTS.md", branch) is None:
        files = scaffold_files()
        try:
            commit_files(gh, branch, files, "Glassbox: lo scheletro della repo delle sessioni")
        except GitHubError as e:
            # Un token senza il permesso Workflows non scrive in .github/: si va senza la Action.
            if not any(p.startswith(".github/") for p in files):
                raise
            commit_files(gh, branch, {p: d for p, d in files.items() if not p.startswith(".github/")}, "Glassbox: lo scheletro della repo delle sessioni")
            print(f"note: .github/workflows/index.yml not written ({e}); add it by hand to rebuild members/_index.md on every push", file=sys.stderr)
        print(f"{args.repo}: the repository is ready", file=sys.stderr)
    print(encode_key(args.team, args.repo, branch, token))
    # Dato dal pannello il terminale torna a Claude Code, che ci ridisegna sopra: si aspetta che la chiave sia copiata.
    if sys.stdin.isatty() and sys.stdout.isatty():
        input("\nThe line above is the team key: it holds the token, so give it only to who joins. Copy it, then press Enter. ")
    return 0


def cmd_join(args):
    key = args.key or read_secret("Glassbox team key: ")
    data = decode_key(key)
    handle = (args.handle or ask("Your name in the team", default_handle())).strip().lower()
    if not HANDLE_RE.match(handle):
        raise SystemExit("the name: lowercase letters, digits and dashes, up to 39")
    gh = GitHub(data["repo"], data["token"])
    check_repo(gh)
    before = load_config() or {}
    same = before.get("repo") == data["repo"] and before.get("handle") == handle
    member_id = before.get("memberId") if same else str(uuid.uuid4())
    card = gh.read(f"members/{handle}/member.md", data["branch"])
    if card is not None and f"member_id: {member_id}" not in card.decode("utf-8", "replace"):
        # Lo stesso nome da un altro computer della stessa persona: lo dice lei.
        theirs = re.search(r"^member_id: (\S+)$", card.decode("utf-8", "replace"), re.M)
        if not theirs or ask(f"{handle} is already in {data['team']}: is it you, on another computer? (yes/no)", "no").lower() not in ("y", "yes", "s", "si", "sì"):
            raise SystemExit(f"{handle} is already taken in {data['repo']}: choose another name with --handle")
        member_id = theirs.group(1)
    joined = before.get("joinedAt") if same and before.get("joinedAt") else now_iso()
    cfg = {"format": FORMAT, **data, "handle": handle, "memberId": member_id, "joinedAt": joined, "exclude": before.get("exclude", []) if same else []}
    if card is None:
        body = f"---\ntype: member\nhandle: {handle}\nmember_id: {member_id}\njoined: {joined}\n---\n# {handle}\n\nNel gruppo {data['team']} dal {joined[:10]}. Le sue sessioni sono in [sessions/](sessions/), l'harness dell'ultima in [harness.json](harness.json).\n"
        commit_files(gh, data["branch"], {f"members/{handle}/member.md": body.encode()}, f"{handle} entra nel gruppo", author_of(handle))
    write_private(CONFIG, cfg)
    print(f"Joined {data['team']} ({data['repo']}) as {handle}: sessions started from now on are pushed when they end.")
    return 0


def public_status():
    cfg = load_config()
    state = load_state()
    if not cfg:
        return {"joined": False}
    sessions = state["sessions"].values()
    return {
        "joined": True,
        "team": cfg.get("team"),
        "repo": cfg.get("repo"),
        "branch": cfg.get("branch"),
        "handle": cfg.get("handle"),
        "joinedAt": cfg.get("joinedAt"),
        "exclude": cfg.get("exclude", []),
        "pushed": sum(1 for s in sessions if s.get("pushedAt")),
        "held": sum(1 for s in sessions if s.get("held")),
        "lastPush": state.get("lastPush"),
        "lastError": state.get("lastError"),
    }


def cmd_exclude(args, add):
    cfg = load_config()
    if not cfg:
        raise SystemExit("not in a team: join one first")
    path = os.path.normpath(os.path.abspath(args.path))
    rest = [p for p in cfg.get("exclude", []) if os.path.normpath(p) != path]
    cfg["exclude"] = rest + [path] if add else rest
    write_private(CONFIG, cfg)
    print(json.dumps(public_status()))
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(prog="share.py", description="Glassbox TEAM: push session records to the team's GitHub repository")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("invite", help="prepare the repository and print the team key (asks for the token)")
    s.add_argument("--repo", required=True)
    s.add_argument("--team", required=True)
    s.add_argument("--branch", default="")
    s = sub.add_parser("join", help="join a team (asks for the key)")
    s.add_argument("--handle", default="")
    s.add_argument("--key", default="", help=argparse.SUPPRESS)
    sub.add_parser("leave", help="leave the team: nothing more is pushed")
    sub.add_parser("status", help="the team and the last push, as JSON (never the token)")
    s = sub.add_parser("exclude", help="never push sessions of this project")
    s.add_argument("path")
    s = sub.add_parser("include", help="push sessions of this project again")
    s.add_argument("path")
    s = sub.add_parser("sync", help="push the sessions that are due")
    s.add_argument("--sessions", default=SESSIONS)
    s.add_argument("--only", action="append", default=[])
    s.add_argument("--detach", action="store_true")
    s.add_argument("--settle", type=float, default=None)
    args = p.parse_args(argv)
    try:
        if args.cmd == "invite":
            return cmd_invite(args)
        if args.cmd == "join":
            return cmd_join(args)
        if args.cmd == "leave":
            if os.path.exists(CONFIG):
                os.remove(CONFIG)
            print(json.dumps(public_status()))
            return 0
        if args.cmd == "status":
            print(json.dumps(public_status()))
            return 0
        if args.cmd in ("exclude", "include"):
            return cmd_exclude(args, args.cmd == "exclude")
        if args.cmd == "sync":
            only = [sid for sid in args.only if SID_RE.match(sid)]
            if not load_config():
                return 0
            if args.detach:
                detach()
            settle = args.settle if args.settle is not None else (SETTLE_S if only else 0.0)
            return sync(args.sessions, only, settle)
    except (GitHubError, ValueError, OSError) as e:
        print(f"share.py: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
