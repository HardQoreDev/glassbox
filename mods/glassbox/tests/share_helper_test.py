#!/usr/bin/env python3
"""Il test di bin/share.py: python3 -I tests/share_helper_test.py

Un GitHub finto in locale (le poche chiamate dell'API Git che share.py usa,
con un token da controllare, una repo privata o pubblica e un push concorrente
da simulare) e un registro di Glassbox finto in una cartella temporanea. Si
prova la chiave, il mascheramento, l'invito su una repo vuota, l'ingresso, e
quali sessioni partono: solo quelle iniziate dopo l'ingresso, chiuse o
indicate, non escluse e con le regole sui dati note e vuote. Poi che una
spinta uguale non rifà niente, che una sessione ripresa manda solo quello che
è cambiato, che un push concorrente si riprova, che --detach torna subito e
lavora dopo, che con la spinta già in corso la sessione aspetta in coda, e che
il record nella repo ha i link giusti e un indice.
"""
import base64
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.normpath(os.path.join(HERE, "..", "bin", "share.py"))
TEAM = os.path.normpath(os.path.join(HERE, "..", "team"))
TOKEN = "github_pat_" + "A1b2C3d4" * 8
REPO = "acme/sessions"

sys.path.insert(0, os.path.dirname(SCRIPT))
sys.dont_write_bytecode = True  # niente __pycache__ in bin/
import share  # noqa: E402


def blob_sha(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


class FakeGitHub:
    """Una repo in memoria: blob, alberi piatti (percorso → blob), commit, un branch."""

    def __init__(self):
        self.private = True
        self.push = True
        self.blobs, self.trees, self.commits = {}, {}, {}
        self.head = None
        self.race = 0  # quante volte, al prossimo PATCH, qualcun altro spinge prima
        self.calls = []
        self.lock = threading.Lock()

    def files(self, commit=None):
        commit = commit or self.head
        return {} if commit is None else dict(self.trees[self.commits[commit]["tree"]])

    def text(self, path):
        return self.blobs[self.files()[path]]

    def _tree(self, entries):
        sha = hashlib.sha1(json.dumps(sorted(entries.items())).encode()).hexdigest()
        self.trees[sha] = entries
        return sha

    def _commit(self, tree, parents, message, author=None):
        sha = hashlib.sha1(json.dumps([tree, parents, message, len(self.commits)]).encode()).hexdigest()
        self.commits[sha] = {"tree": tree, "parents": parents, "message": message, "author": author}
        return sha

    def other_push(self):
        entries = self.files()
        data = f"altro {len(self.commits)}".encode()
        self.blobs[blob_sha(data)] = data
        entries[f"members/ada/other-{len(self.commits)}.md"] = blob_sha(data)
        self.head = self._commit(self._tree(entries), [self.head], "ada")

    def handle(self, method, path, body):
        prefix = f"/repos/{REPO}"
        if not path.startswith(prefix):
            return 404, {"message": "Not Found"}
        path = path[len(prefix) :]
        self.calls.append((method, path.split("?")[0]))
        if method == "GET" and path == "":
            return 200, {"private": self.private, "permissions": {"push": self.push}, "default_branch": "main"}
        if method == "GET" and path == "/git/ref/heads/main":
            return (409, {"message": "Git Repository is empty."}) if self.head is None else (200, {"object": {"sha": self.head}})
        if method == "GET" and path.startswith("/git/commits/"):
            return 200, {"tree": {"sha": self.commits[path.rsplit("/", 1)[1]]["tree"]}}
        if self.head is None and path.startswith("/git/") and method == "POST":
            return 409, {"message": "Git Repository is empty."}
        if method == "POST" and path == "/git/blobs":
            data = base64.b64decode(body["content"])
            self.blobs[blob_sha(data)] = data
            return 201, {"sha": blob_sha(data)}
        if method == "POST" and path == "/git/trees":
            entries = dict(self.trees[body["base_tree"]])
            for e in body["tree"]:
                if e["sha"] not in self.blobs:
                    return 422, {"message": f"missing blob {e['sha']}"}
                entries[e["path"]] = e["sha"]
            return 201, {"sha": self._tree(entries)}
        if method == "POST" and path == "/git/commits":
            return 201, {"sha": self._commit(body["tree"], body["parents"], body["message"], body.get("author"))}
        if method == "PATCH" and path == "/git/refs/heads/main":
            if self.race:
                self.race -= 1
                self.other_push()
            if self.commits[body["sha"]]["parents"] != [self.head]:
                return 422, {"message": "Update is not a fast forward"}
            self.head = body["sha"]
            return 200, {"object": {"sha": self.head}}
        if method == "PUT" and path.startswith("/contents/"):
            data = base64.b64decode(body["content"])
            if path.startswith("/contents/.github/") and not getattr(self, "workflows", True):
                return 403, {"message": "Resource not accessible by personal access token"}
            self.blobs[blob_sha(data)] = data
            entries = self.files()
            entries[path[len("/contents/") :]] = blob_sha(data)
            self.head = self._commit(self._tree(entries), [self.head] if self.head else [], body["message"], body.get("author"))
            return 201, {}
        if method == "GET" and path.startswith("/contents/"):
            rel = path[len("/contents/") :].split("?")[0]
            files = self.files()
            if rel not in files:
                return 404, {"message": "Not Found"}
            return 200, {"content": base64.b64encode(self.blobs[files[rel]]).decode()}
        return 404, {"message": f"no route {method} {path}"}


def serve(fake):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _go(self):
            if self.headers.get("Authorization") != f"Bearer {TOKEN}":
                code, out = 401, {"message": "Bad credentials"}
            else:
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else None
                with fake.lock:
                    code, out = fake.handle(self.command, self.path, body)
            raw = json.dumps(out).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        do_GET = do_POST = do_PATCH = do_PUT = _go

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def iso(minutes_from_now):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes_from_now)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(data if isinstance(data, str) else json.dumps(data))


SECRET_ENV = "DB_PASSWORD=Sup3rSegreta!\nSTRIPE=sk_live_" + "x" * 24 + "\n"


def make_session(root, project, sid, started, ended=None, share_json=None, extra_request=False):
    """Un registro come lo scrive record.ts: un prompt, un Read di .env, un Bash fallito, la risposta."""
    folder = os.path.join(root, project.replace("/", "-"), sid)
    prompt = f"Leggi il .env e prova i test. Il mio token è ghp_{'Z' * 36}, non dirlo."
    r1 = {
        "format": "glassbox-session/1", "request": 1, "n": 1, "turnId": "t1", "step": 0, "at": started, "model": "claude-opus-5-5", "keep": 0,
        "messages": [{"role": "user", "content": [{"type": "text", "text": "<system-reminder>ricorda</system-reminder>"}, {"type": "text", "text": prompt}]}],
        "output": [
            {"index": 0, "kind": "thinking", "text": "penso"},
            {"index": 1, "kind": "tool_use", "name": "Read", "id": "tu1", "text": json.dumps({"file_path": f"{project}/.env"})},
        ],
        "usage": {"input_tokens": 10, "output_tokens": 5, "cache_read_input_tokens": 1000, "cache_creation_input_tokens": 50},
    }
    r2 = {
        "format": "glassbox-session/1", "request": 2, "n": 2, "turnId": "t1", "step": 1, "at": started, "keep": 1,
        "messages": [
            {"role": "assistant", "content": [{"type": "thinking", "thinking": "penso", "signature": "Eo" + "Q" * 400}, {"type": "tool_use", "id": "tu1", "name": "Read", "input": {"file_path": f"{project}/.env"}}]},
            {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "tu1", "content": SECRET_ENV}]},
        ],
        "output": [
            {"index": 0, "kind": "tool_use", "name": "Bash", "id": "tu2", "text": json.dumps({"command": "npm test"})},
            {"index": 1, "kind": "tool_use", "name": "mcp__db__login", "id": "tu3", "text": json.dumps({"user": "me", "password": "campo segreto"})},
        ],
    }
    r3 = {
        "format": "glassbox-session/1", "request": 3, "n": 3, "turnId": "t1", "step": 2, "at": started, "keep": 3,
        "messages": [
            {"role": "assistant", "content": [{"type": "tool_use", "id": "tu2", "name": "Bash", "input": {"command": "npm test"}}, {"type": "tool_use", "id": "tu3", "name": "mcp__db__login", "input": {"user": "me", "password": "campo segreto"}}]},
            {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "tu2", "is_error": True, "content": "Error: 2 test falliti\nAuthorization: Bearer abcdefgh12345678"}]},
            {"role": "user", "content": [{"type": "text", "text": "<bash-input>nano credenziali-prova.env</bash-input>"}, {"type": "text", "text": "<bash-stdout>\x1b[?1049hPASS=quellavera1</bash-stdout><bash-stderr></bash-stderr>"}]},
        ],
        "output": [{"index": 0, "kind": "text", "text": "Due test falliscono: li sistemo."}],
    }
    requests = [r1, r2, r3]
    if extra_request:
        requests.append({"format": "glassbox-session/1", "request": 4, "n": 4, "turnId": "t2", "step": 0, "at": started, "keep": 5,
                         "messages": [{"role": "assistant", "content": [{"type": "text", "text": "Due test falliscono: li sistemo."}]}, {"role": "user", "content": [{"type": "text", "text": "Ripresa: continua"}]}],
                         "output": [{"index": 0, "kind": "text", "text": "Fatto."}]})
    for r in requests:
        write(os.path.join(folder, "requests", f"{r['request']:04d}.json"), r)
    write(os.path.join(folder, "system", "01.json"), {"format": "glassbox-session/1", "sections": [{"id": "s", "scope": "session", "text": "sei Claude"}], "tools": [{"name": "Read", "description": "legge"}]})
    write(os.path.join(folder, "harness.json"), {"format": "glassbox-harness/1", "host": {"name": "claude-code", "version": "2.1.352"}, "platform": "wsl", "settings": {"env": {"ANTHROPIC_API_KEY": "[set]"}, "hooks": {"Stop": ["notify --token sk-ant-" + "q" * 30]}}})
    if share_json is not None:
        write(os.path.join(folder, "share.json"), share_json)
    meta = {
        "format": "glassbox-session/1", "sessionId": sid, "project": project, "resume": f"claude --resume {sid}", "glassbox": "0.21.0",
        "startedAt": started, "updatedAt": iso(0) + ("x" if extra_request else ""), "title": "Leggi il .env e prova i test",
        "models": ["claude-opus-5-5"], "requests": len(requests), "systems": 1, "bytes": 100, "window": 200000,
        "context": {"last": 1065, "peak": 1065}, "tokens": {"input": 10, "cacheRead": 1000, "cacheWrite": 50, "output": 5},
        "compactions": 0, "tools": {"Read": {"count": 1, "failed": 0}, "Bash": {"count": 1, "failed": 1}}, "analyses": [],
        "breakdown": {"categories": [{"name": "Messages", "tokens": 900, "kind": "messages"}]},
    }
    if ended:
        meta.update({"endedAt": ended, "endReason": "prompt_input_exit"})
    write(os.path.join(folder, "session.json"), meta)
    return folder


def all_bytes(fake):
    """Tutto quello che c'è nella repo, i .gz aperti."""
    out = b""
    for path, sha in fake.files().items():
        data = fake.blobs[sha]
        out += gzip.decompress(data) if path.endswith(".gz") else data
    return out


def main():
    tmp = tempfile.mkdtemp(prefix="glassbox-share-")
    fake = FakeGitHub()
    server = serve(fake)
    env = {**os.environ, "GLASSBOX_TEAM_HOME": os.path.join(tmp, "team"), "GLASSBOX_GITHUB_API": f"http://127.0.0.1:{server.server_port}", "CLAUDE_CONFIG_DIR": os.path.join(tmp, "cfg")}
    root = os.path.join(tmp, "sessions")
    failures = []

    def check(cond, what):
        if not cond:
            failures.append(what)
            print(f"FAIL {what}")

    def run(*args, stdin=""):
        return subprocess.run([sys.executable, "-I", SCRIPT, *args], input=stdin, capture_output=True, text=True, env=env, timeout=60)

    try:
        # Il transcript: un turno partito dal sistema ha il suo titolo, un testo del
        # sistema a metà turno è una nota, un prompt scritto mentre uno strumento
        # girava resta un prompt.
        user = lambda *blocks: {"role": "user", "content": list(blocks)}  # noqa: E731
        said = lambda text: {"type": "text", "text": text}  # noqa: E731
        call = lambda i: {"role": "assistant", "content": [{"type": "tool_use", "id": f"t{i}", "name": "Bash", "input": {"command": "ls"}}]}  # noqa: E731
        done = lambda i: {"type": "tool_result", "tool_use_id": f"t{i}", "content": "ok"}  # noqa: E731
        tr = share.Transcript()
        tr.add({"step": 0, "keep": 0, "messages": [user(said("ciao"))]})
        tr.add({"step": 0, "keep": 1, "messages": [{"role": "assistant", "content": [said("eccomi")]}, user(said("<system-reminder>un lavoro in background è finito</system-reminder>"))]})
        tr.add({"step": 1, "keep": 3, "messages": [call(1), user(done(1), said("Tool loaded."))]})
        tr.add({"step": 0, "keep": 5, "messages": [call(2), user(done(2), said("procedi"))]})
        text = tr.text("t", "p", "x")
        check(tr.turns == 3 and tr.prompts == 2 and text.count("## ⚑ Turno senza prompt") == 1, f"two prompts and a turn the system started: {text}")
        check("⚑ Tool loaded." in text and "## ❯ Prompt" in text.split("procedi")[0].rsplit("←", 1)[-1], f"a system note mid-turn, a prompt beside a tool result: {text}")

        # Dopo una compattazione: il prompt rimasto senza risposta torna e non si
        # ridisegna; un prompt nuovo uguale a uno di prima ("1") si disegna.
        answer = [{"kind": "text", "text": "ok"}]
        tr = share.Transcript()
        reply = {"role": "assistant", "content": [said("ok")]}
        tr.add({"step": 0, "keep": 0, "messages": [user(said("2"))], "output": answer})
        tr.add({"step": 0, "keep": 1, "messages": [reply, user(said("1"))], "output": []})
        tr.add({"step": 0, "keep": 0, "messages": [user(said("riassunto")), user(said("1\n<system-reminder>altro</system-reminder>"))], "output": answer})
        tr.add({"step": 0, "keep": 2, "messages": [reply, user(said("2"))], "output": answer})
        tr.add({"step": 0, "keep": 0, "messages": [user(said("riassunto due")), user(said("2"))], "output": answer})
        text = tr.text("t", "p", "x")
        lines = text.split("\n")
        heads = [lines[i + 3] for i, line in enumerate(lines) if line == "## ❯ Prompt"]
        check(tr.compactions == 2 and heads == ["2", "1", "2", "2"] and text.count("## ⚑ Turno") == 0, f"compactions: the pending prompt once, a repeated prompt again: {heads} {text}")

        # Il titolo di una sessione partita con un comando, scritto prima della 0.22.1:
        # si legge come lo si è scritto, anche tagliato a 120 caratteri.
        slash = "<command-message>doctor</command-message>\n<command-name>/doctor</command-name>\n<command-args>prompt-audit</command-args>"
        check(share.one_line(share.title_of(slash)) == "/doctor prompt-audit", f"a slash command title: {share.title_of(slash)}")
        check(share.one_line(share.title_of(slash[:110])) == "/doctor prompt-audit" and share.one_line(share.title_of(slash[:100])) == "/doctor prompt-", f"a cut slash command title: {share.title_of(slash[:110])} {share.title_of(slash[:100])}")
        check(share.title_of("<bash-input>ls -la</bash-input>") == "! ls -la" and share.title_of("sistema il login") == "sistema il login" and share.title_of(None) == "", "a ! command title, a plain one, none")

        # La chiave: va e torna; rotta, si dice.
        key = share.encode_key("orbit", REPO, "main", TOKEN)
        check(key.startswith("gbx1.") and share.decode_key(key[:20] + "\n " + key[20:])["token"] == TOKEN, "the key round-trips, spaces and newlines ignored")
        for bad in ("ghp_x", "gbx1.!!!", "gbx1." + base64.urlsafe_b64encode(b'{"v":1}').decode()):
            try:
                share.decode_key(bad)
                check(False, f"a bad key is refused: {bad}")
            except ValueError:
                pass

        # Il mascheramento.
        m = share.Masker([TOKEN])
        text = m.text(
            f"tok {TOKEN} gh ghp_{'a' * 36} ant sk-ant-{'b' * 30} aws AKIA{'C' * 16} jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.SflKxwRJSMeKKF2QT4fw "
            "url https://me:pa55@host/x Authorization: Bearer abcdefgh12345678 "
            "PASSWORD=hunter2 api_key: \"s3cr3t-value\" token = getToken() password: string max_tokens: 1024 PWD=/home/me"
        )
        for leaked in (TOKEN, "ghp_", "sk-ant-", "AKIA", "eyJhbGciOi", "pa55", "abcdefgh12345678", "hunter2", "s3cr3t-value"):
            check(leaked not in text, f"masked: {leaked}")
        for kept in ("token = getToken()", "password: string", "max_tokens: 1024", "PWD=/home/me", "https://[REDACTED:url-credentials]@host/x"):
            check(kept in text, f"kept: {kept} in {text}")
        check(m.count >= 9, f"the masker counts what it masked ({m.count})")
        pem = m.text("-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----")
        check(pem == "[REDACTED:private-key]", "a private key goes whole")
        # Un campo che si chiama come un segreto, in un oggetto: il valore va via, i conti dei token no.
        fields = share.Masker().value({"input": {"password": "abc", "dbPassword": "plain words", "apiKey": "k-1234"}, "input_tokens": 5, "max_tokens": "1024", "settings": {"env": {"TOKEN": "[set]"}}})
        check(fields["input"] == {"password": "abc", "dbPassword": "[REDACTED:secret-field]", "apiKey": "[REDACTED:secret-field]"}, f"secret-named fields: {fields['input']}")
        check(fields["input_tokens"] == 5 and fields["max_tokens"] == "1024" and fields["settings"]["env"]["TOKEN"] == "[set]", "counts and [set] stay")
        # Una stringa lunga senza spazi non costa un tempo quadratico.
        blob = "A" * 400_000 + "token" + "B" * 400_000
        t0 = time.time()
        share.Masker().text(blob + " " + "x-" * 200_000)
        check(time.time() - t0 < 5, f"a long unbroken string is masked in linear time ({time.time() - t0:.1f}s)")

        # I file che sanno di segreto.
        for name, secret in ((".env", True), ("/p/.env.local", True), ("credenziali-prova.env", True), ("id_rsa", True), ("server.pem", True), ("secrets.ts", False), ("app.ts", False), ("password.txt", True)):
            check(bool(share.secret_name(name)) == secret, f"secret file {name}: {secret}")
        check(share.secret_in_command("nano /tmp/x/credenziali-prova.env") == "credenziali-prova.env", "a command naming a secret file")
        check(share.secret_in_command("npm test") == "", "a plain command")

        # L'invito: su una repo pubblica no; su una privata vuota scrive lo scheletro e dà la chiave.
        fake.private = False
        out = run("invite", "--repo", REPO, "--team", "orbit", stdin=TOKEN + "\n")
        check(out.returncode == 1 and "public" in out.stderr, f"a public repository is refused: {out.stderr}")
        fake.private = True
        out = run("invite", "--repo", REPO, "--team", "orbit", stdin=TOKEN + "\n")
        check(out.returncode == 0 and out.stdout.strip().startswith("gbx1."), f"invite prints the key: {out.stderr}")
        key = out.stdout.strip()
        files = fake.files()
        for path in ("AGENTS.md", "CLAUDE.md", "CONTEXT.md", "_shared/formato.md", "_templates/session/CONTEXT.md", "_tools/index.py", "reviews/CONTEXT.md", "members/_index.md", ".github/workflows/index.yml"):
            check(path in files, f"the scaffold has {path}")
        commits = len(fake.commits)
        out = run("invite", "--repo", REPO, "--team", "orbit", stdin=TOKEN + "\n")
        check(out.returncode == 0 and len(fake.commits) == commits, "a second invite does not write the scaffold again")

        # L'ingresso: la configurazione leggibile solo da chi la scrive, la scheda della persona nella repo.
        out = run("join", "--handle", "ada", stdin=key + "\n")
        check(out.returncode == 0, f"join works: {out.stderr}")
        cfg_path = os.path.join(env["GLASSBOX_TEAM_HOME"], "config.json")
        check(oct(os.stat(cfg_path).st_mode & 0o777) == "0o600", "the config is private")
        check("members/ada/member.md" in fake.files(), "the member card is pushed")
        check(fake.commits[fake.head]["author"] == {"name": "ada", "email": "ada@glassbox.invalid"}, f"the member is the commit's author: {fake.commits[fake.head]['author']}")
        out = run("join", "--handle", "ada", stdin=key + "\n")
        check(out.returncode == 0, "joining again with the same name from the same computer works")
        status = run("status")
        check(TOKEN not in status.stdout and json.loads(status.stdout)["handle"] == "ada", "status never shows the token")
        bad = run("join", "--handle", "Giu Lio", stdin=key + "\n")
        check(bad.returncode != 0, "a bad name is refused")
        cfg = json.load(open(cfg_path))

        # Le sessioni: quali partono.
        joined = cfg["joinedAt"]
        ok = {"skip": False, "dataRules": []}
        project = "/home/me/projects/app"
        make_session(root, project, "s1-ended", iso(1), ended=iso(2), share_json=ok)
        before = make_session(root, project, "s2-before", iso(-60), ended=iso(-50), share_json=ok)
        os.utime(os.path.join(before, "session.json"), (time.time() - 7200, time.time() - 7200))
        make_session(root, project, "s3-zdr", iso(1), ended=iso(2), share_json={"skip": False, "dataRules": ["zdr"]})
        make_session(root, "/home/me/projects/cliente", "s4-excluded", iso(1), ended=iso(2), share_json=ok)
        make_session(root, project, "s5-open", iso(1), share_json=ok)
        make_session(root, project, "s6-skip", iso(1), ended=iso(2), share_json={"skip": True, "dataRules": []})
        make_session(root, project, "s7-unknown", iso(1), ended=iso(2), share_json={"skip": False, "dataRules": None})
        check(iso(1) > joined, "the sessions start after joining")
        out = run("exclude", "/home/me/projects/cliente")
        check(out.returncode == 0 and "/home/me/projects/cliente" in json.loads(out.stdout)["exclude"], "a project is excluded")

        out = run("sync", "--sessions", root)
        check(out.returncode == 0, f"sync works: {out.stderr}")
        paths = list(fake.files())
        pushed = {p.split("/")[4].rsplit("_", 1)[1] for p in paths if p.startswith("members/ada/sessions/")}
        check(pushed == {"s1-ended"}, f"only the ended, allowed session after joining is pushed: {pushed}")
        state = json.load(open(os.path.join(env["GLASSBOX_TEAM_HOME"], "state.json")))
        held = {sid: s.get("held") for sid, s in state["sessions"].items() if s.get("held")}
        check(held == {"s3-zdr": "data rules: zdr", "s4-excluded": "project excluded", "s6-skip": "skipped", "s7-unknown": "data rules not known"}, f"the held sessions and why: {held}")

        folder = next(p.rsplit("/", 1)[0] for p in paths if p.endswith("_s1-ended/CONTEXT.md"))
        ctx = fake.text(f"{folder}/CONTEXT.md").decode()
        check("status: ended" in ctx and "member: ada" in ctx and "requests: 3" in ctx and "prompts: 2" in ctx and "tool_failed: 1" in ctx, f"the record's frontmatter: {ctx[:600]}")
        check("host_version: 2.1.352" in ctx and "platform: wsl" in ctx, "the harness reaches the frontmatter")
        authors = {(c["author"] or {}).get("name") for c in fake.commits.values() if c["message"].startswith("ada · ")}
        check(authors == {"ada"}, f"every pushed session has the member as its author: {authors}")
        check("| Bash | 1 | 1 |" in ctx, "the tools table")
        tr = fake.text(f"{folder}/transcript.md").decode()
        check("## ❯ Prompt" in tr and "→ Read .env" in tr and "← Bash npm test · ✗" in tr and "**Claude**\n\nDue test falliscono" in tr, f"the transcript: {tr}")
        check("## ❯ ! nano credenziali-prova.env" in tr and "[OMESSO: file segreto credenziali-prova.env]" in tr, "a ! command on a secret file: its output is omitted")
        check("⚑ reminder" in tr and "✻ ragionamento" in tr, "reminders and thinking in one line each")
        everything = all_bytes(fake)
        for leaked in (TOKEN.encode(), b"Sup3rSegreta", b"sk_live_", b"ghp_ZZZZ", b"quellavera1", b"abcdefgh12345678", b"sk-ant-qqq", "campo segreto".encode()):
            check(leaked not in everything, f"never in the repository: {leaked[:12]}")
        check(f"{folder}/raw/requests/00001.jsonl.gz" in fake.files() and f"{folder}/raw/system.jsonl.gz" in fake.files(), "raw/ holds the compressed record")
        rows = gzip.decompress(fake.blobs[fake.files()[f"{folder}/raw/requests/00001.jsonl.gz"]]).decode().splitlines()
        check(len(rows) == 3 and "[OMESSO: file segreto .env]" in rows[1], "the full requests, the secret file omitted")
        check("[cifrato: 402 B]" in rows[1] and "Q" * 100 not in rows[1], "an encrypted thinking signature leaves only its size")
        check(fake.text("members/ada/harness.json") == fake.text(f"{folder}/harness.json"), "the member's latest harness")

        # Una spinta uguale non rifà niente; una indicata (--only) parte anche se aperta.
        commits = len(fake.commits)
        run("sync", "--sessions", root)
        check(len(fake.commits) == commits, "nothing changed, nothing pushed")
        out = run("sync", "--sessions", root, "--only", "s5-open", "--settle", "0")
        check(any(p.endswith("_s5-open/CONTEXT.md") for p in fake.files()), "a session named at its end goes even if not ended yet")
        check("status: open" in fake.text(next(p for p in fake.files() if p.endswith("_s5-open/CONTEXT.md"))).decode(), "and says it is open")

        # Una sessione ripresa: va solo quello che è cambiato, e un push concorrente si riprova.
        make_session(root, project, "s1-ended", iso(1), ended=iso(3), share_json=ok, extra_request=True)
        fake.race = 1
        blobs_before = sum(1 for c in fake.calls if c == ("POST", "/git/blobs"))
        out = run("sync", "--sessions", root)
        check(out.returncode == 0, f"a concurrent push is retried: {out.stderr}")
        check(any(p.startswith("members/ada/other-") for p in fake.files()) and "requests: 4" in fake.text(f"{folder}/CONTEXT.md").decode(), "both pushes are there")
        sent = sum(1 for c in fake.calls if c == ("POST", "/git/blobs")) - blobs_before
        check(0 < sent < 6, f"only the changed files are sent again ({sent} blobs)")

        # --detach torna subito e lavora dopo.
        make_session(root, project, "s8-detached", iso(1), ended=iso(2), share_json=ok)
        t0 = time.time()
        out = run("sync", "--sessions", root, "--only", "s8-detached", "--detach", "--settle", "1")
        took = time.time() - t0
        check(out.returncode == 0 and took < 1.0, f"--detach returns at once ({took:.2f}s)")
        check(not any(p.endswith("_s8-detac/CONTEXT.md") for p in fake.files()), "the work is not done yet")
        for _ in range(100):
            if any(p.endswith("_s8-detac/CONTEXT.md") for p in fake.files()):
                break
            time.sleep(0.1)
        check(any(p.endswith("_s8-detac/CONTEXT.md") for p in fake.files()), "the detached sync pushes after the caller has gone")

        # Con una spinta già in corso la sessione aspetta in coda, e la prossima la prende.
        import fcntl

        make_session(root, project, "s9-queued", iso(1), share_json=ok)
        holder = open(os.path.join(env["GLASSBOX_TEAM_HOME"], "sync.lock"), "w")
        fcntl.flock(holder, fcntl.LOCK_EX)
        run("sync", "--sessions", root, "--only", "s9-queued", "--settle", "0")
        check(not any(p.endswith("_s9-queue/CONTEXT.md") for p in fake.files()), "a busy lock leaves the session in the queue")
        holder.close()
        run("sync", "--sessions", root)
        check(any(p.endswith("_s9-queue/CONTEXT.md") for p in fake.files()), "the next sync takes the queue")

        # Il record nella repo: i link tornano e l'indice si rifà.
        repo_dir = os.path.join(tmp, "repo")
        for path, sha in fake.files().items():
            os.makedirs(os.path.dirname(os.path.join(repo_dir, path)), exist_ok=True)
            with open(os.path.join(repo_dir, path), "wb") as f:
                f.write(fake.blobs[sha])
        out = subprocess.run([sys.executable, "-I", os.path.join(repo_dir, "_tools", "index.py")], capture_output=True, text=True)
        index = open(os.path.join(repo_dir, "members", "_index.md"), encoding="utf-8").read()
        check(out.returncode == 0 and "| ada | app |" in index and "s1-ended" in index, f"the index lists the sessions: {index}")
        out = subprocess.run([sys.executable, "-I", os.path.join(repo_dir, "_tools", "links.py"), repo_dir], capture_output=True, text=True)
        check(out.returncode == 0, f"every link in the repository resolves: {out.stdout}{out.stderr}")

        # Fuori dal gruppo non parte niente.
        run("leave")
        commits = len(fake.commits)
        make_session(root, project, "s10-after-leave", iso(1), ended=iso(2), share_json=ok)
        run("sync", "--sessions", root)
        check(len(fake.commits) == commits, "after leaving nothing is pushed")
    finally:
        server.shutdown()
        if failures:
            print(f"kept for reading: {tmp}")
        else:
            shutil.rmtree(tmp, ignore_errors=True)

    if failures:
        print(f"{len(failures)} failed")
        return 1
    print("share.py: all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
