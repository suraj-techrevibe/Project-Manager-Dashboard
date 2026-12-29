/**
 * Plan document helpers: the blank PLAN.md template, the "paste into an AI" prompt,
 * and a parser/serialiser so a filled-in PLAN.md becomes editable fields (and back).
 * The template text mirrors docs/PLAN-TEMPLATE.md.
 */
export const PLAN_STATUSES = ['Draft', 'In progress', 'Live'] as const;

export type PlanSection = { heading: string; body: string };
export type ParsedPlan = { title: string; status: string; summary: string; meta: Record<string, string>; sections: PlanSection[] };

export const PLAN_TEMPLATE = `# <Project Name>

> One-line summary: <what it is, who it's for>

| Field | Value |
|---|---|
| Status | Draft |
| Owner | <name> |
| Repo | <org/repo> |
| Last updated | <YYYY-MM-DD> |

---

## 1. Problem & Context

- **Problem:** <what pain exists today>
- **Who has it:** <users / client>
- **Why now:** <trigger>

---

## 2. Goals

**Primary goal:** <single sentence>

| # | Goal | Success metric | Target |
|---|------|----------------|--------|
| G1 | <goal> | <how measured> | <number/date> |
| G2 | | | |

**Non-goals (out of scope):**
- <thing we are NOT doing>

---

## 3. Users & Key Flows

| Role | What they need to do |
|---|---|
| <role> | <flow> |

---

## 4. Requirements

**Must have (MVP)**
- [ ] <requirement>

**Should have**
- [ ] <requirement>

**Later**
- [ ] <requirement>

---

## 5. System Design

### 5.1 Architecture overview

\`\`\`mermaid
flowchart LR
  User --> Frontend --> API --> DB[(Database)]
  API --> Storage[(Object storage)]
  API --> Payments[Payment provider]
\`\`\`

### 5.2 Tech stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | | |
| Backend | | |
| Database | | |
| Storage | | |
| Payments / 3rd party | | |
| Hosting / CI | | |

### 5.3 Data model

| Entity | Key fields | Relations |
|---|---|---|
| <Entity> | <fields> | <belongs to / has many> |

### 5.4 API / Interfaces

| Endpoint / Event | Method | Purpose | Auth |
|---|---|---|---|
| \`/example\` | GET | | |

### 5.5 Non-functional

- **Security / auth:**
- **Performance / scale:**
- **Backups / reliability:**
- **Observability:**

---

## 6. Plan

| Phase | Scope | Deliverable | Est. | Status |
|---|---|---|---|---|
| 0. Setup | repo, env, CI | | | ☐ |
| 1. MVP | | | | ☐ |
| 2. Polish / QA | | | | ☐ |
| 3. Launch | | | | ☐ |

**Milestones**
- [ ] M1 – <date> – <outcome>
- [ ] M2 – <date> – <outcome>

---

## 7. Risks & Open Questions

| Risk / Question | Impact | Mitigation / Owner |
|---|---|---|
| | | |

---

## 8. Decisions Log

| Date | Decision | Reason |
|---|---|---|
| | | |

---

## 9. Testing & Rollout

- **Test plan:**
- **Rollout / migration:**
- **Rollback:**
`;

export const AI_PROMPT = `You are helping me fill a project planning template. Below is the template (PLAN.md) followed by my raw, messy notes.

Rules:
1. Parse my notes and fill EVERY field you can from them. Keep the template structure, headings and tables exactly as they are.
2. Do not invent facts. If something is not in my notes, write "TBD – <specific question I should answer>" instead of guessing.
3. Where my notes are vague, make a reasonable proposal but mark it "(proposed)" so I can review it.
4. Turn goals into measurable ones where possible.
5. For System Design, propose the architecture diagram (Mermaid), data model and API list based on my notes and stack.
6. At the end, add a short "Open questions" list of the most important gaps (as the last "##" section).
7. Output only the completed markdown, ready to paste back, in one code block.

--- TEMPLATE ---
`;

export const AI_PROMPT_NOTES_MARKER = `

--- MY NOTES ---
<paste everything here: ideas, voice-note text, requirements, chats, etc.>
`;

export const fullAiPrompt = () => AI_PROMPT + PLAN_TEMPLATE + AI_PROMPT_NOTES_MARKER;

/** Markdown -> fields. Sections are split on "## " headings (ignoring ones inside code fences). */
export function parsePlanMarkdown(input: string): ParsedPlan {
  let md = input.replace(/\r/g, '').trim();
  // AI answers are usually wrapped in one outer ```markdown fence: unwrap it.
  const outer = md.match(/^`{3,}[a-z]*\n([\s\S]*?)\n`{3,}$/i);
  if (outer) md = outer[1];

  let title = 'Untitled plan';
  let titleSet = false;
  let summary = '';
  const meta: Record<string, string> = {};
  const sections: PlanSection[] = [];
  let cur: PlanSection | null = null;
  let fence = false;

  for (const line of md.split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fence = !fence;

    if (!fence && /^## /.test(line)) {
      cur = { heading: line.slice(3).trim(), body: '' };
      sections.push(cur);
      continue;
    }
    if (cur) { cur.body += line + '\n'; continue; }

    if (!fence && !titleSet && /^# /.test(line)) { title = line.slice(2).trim(); titleSet = true; continue; }
    if (!summary && /^>\s?/.test(line)) {
      summary = line.replace(/^>\s?/, '').replace(/^One-line summary:\s*/i, '').trim();
      continue;
    }
    const m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*$/);
    if (m && !/^:?-+:?$/.test(m[1]) && m[1] !== 'Field') meta[m[1]] = m[2];
  }

  sections.forEach(s => { s.body = s.body.trim().replace(/\n*-{3,}\s*$/, '').trim(); });

  const status = PLAN_STATUSES.find(x => x.toLowerCase() === (meta['Status'] || '').toLowerCase()) ?? 'Draft';
  delete meta['Status'];
  return { title, status, summary, meta, sections };
}

/** Fields -> PLAN.md, in the same shape as the template. */
export function toPlanMarkdown(p: { title: string; status: string; summary: string; meta: Record<string, string>; sections: PlanSection[] }): string {
  const meta: Record<string, string> = { Status: p.status || 'Draft', ...p.meta };
  const rows = Object.entries(meta).map(([k, v]) => `| ${k} | ${v ?? ''} |`).join('\n');
  const head = [`# ${p.title || 'Untitled plan'}`, '', p.summary ? `> One-line summary: ${p.summary}` : '', '', '| Field | Value |', '|---|---|', rows, '', '---', ''].join('\n');
  const body = p.sections.map(s => `## ${s.heading}\n\n${s.body ?? ''}`.trimEnd()).join('\n\n---\n\n');
  return `${head}\n${body}\n`;
}
