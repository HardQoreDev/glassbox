#!/usr/bin/env python3
"""Rifà members/_index.md: una riga per sessione, dal frontmatter del suo CONTEXT.md.

    python -I _tools/index.py [ROOT]

ROOT è la cartella che tiene _tools/. Solo libreria standard. L'indice è
generato: non si modifica a mano. Lo rifà la Action in .github/workflows a
ogni push, o chiunque lo lanci; Glassbox non lo tocca, perché due persone che
spingono insieme non si scontrino su questo file.
"""
import os
import sys
from pathlib import Path

COLUMNS = [
    ("started", "Inizio"),
    ("member", "Persona"),
    ("project", "Progetto"),
    ("title", "Sessione"),
    ("status", "Stato"),
    ("requests", "Richieste"),
    ("prompts", "Prompt"),
    ("context_peak", "Picco contesto"),
    ("compactions", "Compattazioni"),
    ("tool_failed", "Strumenti falliti"),
]


def frontmatter(path):
    """Il frontmatter come dizionario di stringhe, e il primo titolo."""
    fields, title = {}, ""
    lines = path.read_text(encoding="utf-8").splitlines()
    if lines and lines[0].strip() == "---":
        for i, line in enumerate(lines[1:], 1):
            if line.strip() == "---":
                lines = lines[i + 1 :]
                break
            key, sep, value = line.partition(":")
            if sep:
                fields[key.strip()] = value.strip()
    for line in lines:
        if line.startswith("# "):
            title = line[2:].strip()
            break
    return fields, title


def cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def build(root):
    members = root / "members"
    rows = []
    for ctx in sorted(members.glob("*/sessions/*/*/CONTEXT.md")):
        fields, title = frontmatter(ctx)
        fields["title"] = f"[{cell(title or fields.get('session', '?'))}]({ctx.relative_to(members).as_posix()})"
        rows.append(fields)
    rows.sort(key=lambda r: r.get("started", ""), reverse=True)
    people = {}
    for r in rows:
        people[r.get("member", "?")] = people.get(r.get("member", "?"), 0) + 1
    out = [
        "# Indice delle sessioni",
        "",
        "Generato da `_tools/index.py`: non modificare a mano. Una riga per sessione, la più recente in cima.",
        "",
        f"{len(rows)} sessioni di {len(people)} persone: " + (", ".join(f"{p} {n}" for p, n in sorted(people.items())) or "nessuna ancora") + ".",
        "",
        "| " + " | ".join(name for _, name in COLUMNS) + " |",
        "|" + "---|" * len(COLUMNS),
    ]
    for r in rows:
        out.append("| " + " | ".join(r.get(key, "") if key == "title" else cell(r.get(key, "")) for key, _ in COLUMNS) + " |")
    return "\n".join(out) + "\n"


def main():
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    target = root / "members" / "_index.md"
    text = build(root)
    if not target.exists() or target.read_text(encoding="utf-8") != text:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        print(f"written {target.relative_to(root)}")
    else:
        print("index up to date")


if __name__ == "__main__":
    sys.exit(main())
