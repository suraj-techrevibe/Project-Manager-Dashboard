# Check-in: risk rules

The Check-in page (sidebar, Work group, after Meetings & follow-ups) is a read-only briefing. Its name is the constant `CHECKIN_NAME` in `resources/js/lib/pmNav.ts`.
Sources and how each links to a person and a project: `docs/CHECKIN-SOURCES.md`.

## Where to change numbers

**One file: `app/Services/Pm/Checkin/CheckinRules.php`.** Weights, day thresholds, capacity points and the High / Medium cut-offs are constants at the top. Tests that pin them: `tests/Unit/Checkin/CheckinRulesTest.php` (update the expected numbers when you change a constant).

## Points per reason (an item's weight is the sum)

| Reason | Points | Where it comes from |
|---|---|---|
| Overdue | 3, plus 0.5 per day late, extra capped at 2 (so 3 to 5) | task `due_at`, investigation `due_date` |
| Blocked | 3 | task or sub-task status Blocked |
| Failed QA | 3 | QA task review or finding in stage Failed |
| Request past its due date | 3 | `PmIntake.requested_due_at` for open requests |
| Unassigned | 2 | task or sub-task with no assignee |
| No update for 3+ days | 2 | in progress / in review / pending task (the existing "stuck" flag) |
| Awaiting verification | 2 | marked done, not verified (existing flag); investigation awaiting review |
| Open sub-tasks | 2 | **added**: marked done with sub-tasks left (existing flag) |
| Action follow-up date reached | 2 | `PmActionItem.follow_up_date` today or earlier |
| Action waiting 6+ days | 2 | days since last follow-up (or last edit) |
| Action waiting 4 to 5 days | 1 | same |
| Due within 2 days | 1 | open task due today, tomorrow or the day after |
| No hour estimate | 1 | open, assigned task with no estimate |
| Not in Taskmandu | 1 | **added**: last meeting's action never pushed as a task |
| Over weekly capacity | 3, plus 1 per full 5 h over | per person, not per item. Hours due this week vs capacity from `FlagService::workload()` (capacity already accounts for leave) |

Rows marked **added** are not in the original brief. They reuse flags the app already raises; remove the constant entry if you do not want them.

## Levels

Level is the sum of the weights for that person or project.

| View | High | Medium | Low |
|---|---|---|---|
| By team | 12 or more | 4 or more | under 4 |
| By project | 14 or more | 4 or more | under 4 |

An item with weight 2 or more is "risky". Under that it goes to Working on now (in progress), Waiting on them, or the collapsed Other list. Change `RISKY_MIN` to move that line.

## Ordering

People and projects: total risk, highest first. Items inside a card: weight, then oldest first (due date, or last activity when there is no due date).

## What is and is not included

- Tasks: open tasks, plus done tasks flagged unverified or with open sub-tasks. Snoozed tasks get no risk reasons (same as the rest of the app) and sit under Other.
- Action list: only your own Action and Follow-up items that are waiting on someone or have a follow-up date. Notes and ideas are left out.
- Meetings: only the last meeting's items that are not yet tasks (pushed ones are already tasks).
- Requests: By project only (they have no assignee).
- Items matching no person and no project are counted on the "could not be linked" line and listed there.
- Excluded on purpose: operation goals and plans, git, daily checklist, reports.

## Ticks

Table `pm_checkins`, keyed by user, source and item id (tasks use the Taskmandu task id, so a sync does not lose a tick). A tick in By team shows in By project.

- Tasks, sub-tasks, investigations, QA, requests, meetings: the tick is stored here only. Taskmandu is never written to.
- Action-list items: **Discussed** also adds one entry to the item's own follow-up log (the same call as POST `/pm/api/action-items/{id}/follow-ups`, keeping its follow-up date). **Fixed** marks the item Done after a confirm. Un-ticking only clears the tick here; the follow-up entry and Done status stay (change them in My Action List).

## Matching

Names are compared ignoring case, spacing and punctuation. A first name matches when exactly one person has it; a spelling slip within 2 letters matches when exactly one person is that close. Project names match exactly or when one contains the other and only one project does. Anything else is unlinked. Code: `app/Services/Pm/Checkin/CheckinMatcher.php`.

## Changes, notes and check-in rounds

- **Mark as checked** stores a snapshot of the card (table `pm_checkin_seen`). Next time the card shows how many items are new, worse (gained a risk reason) or resolved, a New / Worse tag on those rows, and the risk-score change (up or down arrow).
- **Agreed last time** lists the notes you wrote on this card's items, with their age. Notes stay when a new round starts.
- **New check-in** clears only the Discussed ticks for the card. Fixed ticks and notes stay.
- **Meeting summary** copies what was discussed, fixed and agreed as plain text.
- The leave line on a person shows approved leave days this week (from the capacity service).
