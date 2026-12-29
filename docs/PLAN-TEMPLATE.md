# <Project Name>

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

```mermaid
flowchart LR
  User --> Frontend --> API --> DB[(Database)]
  API --> Storage[(Object storage)]
  API --> Payments[Payment provider]
```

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
| `/example` | GET | | |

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
