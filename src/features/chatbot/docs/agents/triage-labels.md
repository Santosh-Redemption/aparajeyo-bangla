# Triage labels

Default label set. Applied in the `labels:` frontmatter of each ticket in `issues/` (see `issue-tracker.md`).

| Label | Meaning |
| --- | --- |
| `needs-triage` | New; nobody has assessed it yet. Default on creation. |
| `needs-info` | Blocked on an answer from the reporter/user. Say what is missing in a comment. |
| `ready-for-agent` | Fully specified; an agent can pick it up with no further input. |
| `ready-for-human` | Needs human judgement, credentials, or work an agent cannot do. |
| `wontfix` | Will not be done. Close it with a comment saying why. |

Category labels (optional, combine with one state label above): `bug`, `enhancement`.

Exactly one state label (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) per open ticket.
