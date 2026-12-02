# Operations audit (Phase 0)

**Status:** audit only. No application code was changed. Waiting for approval before Phase 1.
**Repo state audited:** `main` at `857b394` (includes the Client work commits `62638b2`, `857b394`).
**Method:** read every file you listed, plus the controllers, models, routes and migrations behind them. Evidence is `file:line` as of that commit. The capacity example in section 4 was computed by running the real code (PHP `FlagService::workload()` and the real `calcPlan()` from `pmPlan.ts`) on the same sample data.

## Summary

| # | Claim | Verdict |
|---|-------|---------|
| 1 | Two request inboxes | CONFIRMED |
| 2 | Three capture forms | PARTLY (it is four forms plus one router) |
| 3 | Requests & Ideas rendered inside Records with its own header and refresh | CONFIRMED |
| 4 | Three capacity calculations | CONFIRMED, and there are two more server-side copies. Team Capacity differs from the other two. |
| 5 | Two Plans with approval flows | CONFIRMED (three, counting the retired weekly plan API) |
| 6 | Multiple routes that create Taskmandu tasks | PARTLY. Two real writers use the same function. One route is broken. "Minutes sync" does not create tasks. |
| 7 | Dead budget code | PARTLY. UI is dead, the API is still live, the `pm_project_plans` table has no code. |
| 8 | Other repeated Operations surfaces | CONFIRMED (four unused components, about 1,500 lines) |

---

## 1. Two request inboxes: CONFIRMED

| | Operations > Requests & Ideas | Plan Manager > Client work |
|---|---|---|
| Storage | Database table `pm_intakes` (`database/migrations/2026_11_04_000000_create_pm_operations_tables.php:32`) | One JSON document in `pm_plan_workspaces`, key `requests` (`lib/pmPlan.ts:34`) |
| Kinds | `request` and `idea` | client requests only |
| Statuses | requests: received, needs_clarification, in_review, approved, rejected, deferred, planned (`RequestsIdeasPanel.tsx:28`). Ideas: captured, under_review, accepted, rejected, deferred, planned (`:31`) | unassessed, estimating, capacity_review, proposed, approved, deferred, declined (`pmPlan.ts:30`) |
| Source | `source_type` + `source_name` (boss, client, team, self, other) (`RequestsIdeasPanel.tsx:22-23`, migration `:40-41`) | none. Has `client_name` only |
| Priority | `priority` low/medium/high/urgent | `urgency` low/normal/high/urgent (a different scale) |
| Deadline | `requested_due_at` | `deadline` |
| Taskmandu project | `linked_project_id` + `linked_project_name`, chosen from Taskmandu projects (`RequestsIdeasPanel.tsx:404`) | none. Free-text `project_name`. Approval creates a local project with `taskmandu_project_id: null` (`ClientWorkView.tsx:86-90`), so those tasks cannot be Sent until someone links a project |
| Hours | none | `estimate_hours`, `weekly_allocations` per person (`ClientWorkView.tsx:40`) |
| Approval effect | status change only. "Plan tasks" opens Brief to tickets (`RequestsIdeasPanel.tsx` button `visitPm('brief', { intake })`) | creates a local project, local tasks and plan allocations in one step (`ClientWorkView.tsx:78-116`) |
| History | `pm_intake_task_links` records which Taskmandu tasks came from the request | `approved_at` only |
| Capacity check | none | yes (`ClientWorkView.tsx:51-66`) |

**Keep:** the DB inbox (it has source, links to Taskmandu and a task trail) as the single front door.
**Merge:** move Client work's capacity review, estimate and allocation into the inbox (Phase 2). Migrate `doc.requests` into `pm_intakes`.
**Retire:** the Client work tab, after the migration is verified.

## 2. Three capture forms: PARTLY

There are four real forms and one router:

1. **Goals & Dates**: modal in `BossOperationsWorkspace.tsx` (goal editor, opened at `:142-157`). A goal is a boss objective with a target date, not incoming work.
2. **Requests & Ideas**: `RequestsIdeasPanel.tsx` (form at about `:490-520`, `createIntake` at `:333`).
3. **Client work**: `ClientWorkView.tsx:119-133` ("Capture a client request"). This is a fourth form that duplicates #2.
4. **Brief to tickets** can start from a request (`BriefDrafter.tsx:51-64`, `IntakePicker`), but it creates tasks, not requests.

**Action List "Send to"** is not a third form. It is a router: it fills an existing form through `lib/pmPrefill.ts` and the user presses Create there (`MyActionListPanel.tsx:171-187`). Targets are task, goal, request, idea, minutes, brief, qa (`PmActionItemController.php:13-15`). `goal` opens form 1 (`BossOperationsWorkspace.tsx:86-101`). `request` and `idea` open form 2 (`RequestsIdeasPanel.tsx:191-210`). `task` opens an inline Taskmandu task form (`MyActionListPanel.tsx:173-179`, `createTask` at `:197`).

**Keep:** Goals form (different thing), Requests & Ideas form.
**Retire:** the Client work form (after migration).
**Change in Phase 4:** the Action List "request" target stays, but it should land on the single request flow. Today `BossOperationsWorkspace.tsx:91` forces the Records tab for request and idea prefills.

## 3. Requests & Ideas inside Records with its own header: CONFIRMED

- `BossOperationsWorkspace.tsx:316` renders `<h3>Existing boss requests & ideas</h3><RequestsIdeasPanel/>` inside the Records tab, under the section "Historical records".
- `RequestsIdeasPanel.tsx:420-434` then renders its own header ("Company operations" / "Requests & Ideas" / description) and its own Refresh button. So the page shows two headings and two refresh controls, and the workspace's own Refresh (`BossOperationsWorkspace.tsx` header) does not refresh requests.
- The nav item is called "Operations & Requests" (`lib/pmNav.ts:16`) but requests are reached via Operations > Records, below history. The default tab is Overview, which has no requests in it.

**Keep:** the panel. **Change in Phase 4:** make "Requests" its own tab, keep Records for history, and drop the duplicate header and refresh.

## 4. Capacity calculations: CONFIRMED, and they disagree

There are two independent implementations, used in five places.

**A. Server: `FlagService::workload()`** (`app/Services/Pm/FlagService.php:199-257`)
- Used by Team > Capacity (`team/CapacityView.tsx`, via `/pm/api/workload`, `routes/pm.php:79`), Today's team summary (`TeamWorkload.tsx`), the daily digest (`DigestService.php:40-56`), the assistant tool `team_workload` (`AssistantService.php:690`) and `PmController.php:636-651`.
- Capacity is a flat `config('pm.weekly_capacity_hours', 40)` (`config/pm.php:17`) for everyone. No utilisation, no leave, no plan allocations, no overhead.
- "This week" = due on or before `now()->endOfWeek()` (Sunday), overdue included (`:202`, `:254`). Tasks with no due date are never counted in `week_hours`, even when In Progress.
- Includes cards that are Completed but `review_status = PENDING` (`:227`), so finished work waiting for review still counts as load.
- A task with no estimate counts as 0 hours (`:251`, `:241`).

**B. Client (TypeScript): `lib/pmPlan.ts`**, `outside()` `:99-105`, `calcPlan()` `:111-141`, `paidCapacity` `:89`, `targetCapacity` `:90`.
- Used by Utilization (`UtilView.tsx`), the Plan report (`PlansView.tsx`), Client work (`ClientWorkView.tsx:51-66` calls `calcPlan`) and `capacityOverloads` (`:144`).
- Capacity is `hours per day (default 6) x working days (Sunday to Friday) - leave`, then x utilisation (default 70%) = target.
- Counts plan allocations plus other open Taskmandu work due by plan end, or In Progress / In Review / Blocked regardless of due date (`:101`). Excludes Completed and Cancelled.
- Adds an operational reservation (meetings, QA, coordination) per person (`:129`).
- No-estimate tasks count as 0 hours but are flagged (`:133`).

Utilization and Client work use the same `calcPlan`, so they agree with each other (Client work clamps "free" at 0). **Team > Capacity is the odd one out.**

### Real example (one person, same data)

Ashim Rai, monthly cost 20,000, 6 h/day, 70% utilisation. Today is Wed 2 Dec 2026. Taskmandu cards:

| Card | Status | Due | Hours |
|---|---|---|---|
| A | In Progress | Thu 3 Dec | 10 |
| B | In Progress | none | 6 |
| C | Assigned | Sun 29 Nov (overdue) | none |
| D | Assigned | Sat 5 Dec | 4 |
| E | Completed, review pending | Wed 2 Dec | 3 |
| F | Assigned | Wed 9 Dec | 9 |

Plan Sun 29 Nov to Fri 4 Dec, one planned task of 8 h, and 8 h of leave entered for Ashim.

| | Team > Capacity (A) | Utilization / Client work (B) |
|---|---|---|
| Capacity | 40 h | paid 28 h (6 x 6 - 8 leave), target 19.6 h |
| Counted work | 17 h = A 10 + D 4 + E 3 | 24 h = plan 8 + A 10 + B 6 + C 0 |
| Excluded | B (no due date), C (no estimate), F (next week) | D (due Saturday, after Friday), E (completed), F |
| Result | free 23 h, "balanced" | **4.4 h over target**, warning "no estimate on 1 task" |

The same person is "23 h free" in one place and "over target" in another. Causes: 40 h flat vs 6 h/day x 70%, Sunday vs Friday cutoff, plan allocation ignored in A, leave ignored in A, In Progress with no due date ignored in A, review-pending completed work counted in A.

## 5. Two Plans with approval flows: CONFIRMED (three counting the old one)

- **Operations > Plans**: boss planning documents (objective, approach, tasks, milestones). Table `pm_operation_plans` plus revisions. Status draft, submitted_for_approval, changes_requested, approved, rejected, in_progress, completed, archived (`BossOperationsWorkspace.tsx:19`). Not tied to hours or people.
- **Plan Manager > Plans**: weekly capacity plans. Stored in the JSON workspace. Status draft, approved, closed (`lib/pmPlan.ts:24`). Has baseline, scope-change log, carry-over review (`PlansView.tsx:43-48`).
- **Old weekly plans**: `pm_weekly_plans` with its own submit/approve/release flow. No UI, but the API is live (`routes/pm.php:60-71`).

They are different jobs with the same name. **Keep both**, but rename in Phase 4 (for example "Proposals" for Operations, "Weekly plans" for Plan Manager). Operations Plans stay unless you decide otherwise.

## 6. Routes that create Taskmandu tasks: PARTLY

| Route | What it does | Status |
|---|---|---|
| `POST brief/push` -> `PmMeetingTicketController::push` (`routes/pm.php:107`, `PmMeetingTicketController.php:41`) | Brief to tickets. Calls `publishTickets` (`:94`). Writes `pm_intake_task_links` and marks the request "planned" (`:45-58`) | Real writer |
| `POST plan-manager/send` -> `PmPlanManagerController::send` (`:145`) | Plan Manager Send. Calls the same `publishTickets` | Real writer |
| Operations Plans "Copy tasks to Brief" (`BossOperationsWorkspace.tsx:275`) | Copies text to the clipboard and opens Brief. Creates nothing itself | Feeds Brief by paste |
| Meeting minutes "sync" | `TaskmanduActivityMinutesService` and `MeetingFollowUpService` only read Taskmandu. **No task is created.** | NOT TRUE as stated |
| `POST minutes/{minute}/push` (`routes/pm.php:218`) | Points to `MeetingMinutesController::pushToTaskmandu`, **which does not exist** (method list of the controller). The client `pmApi.minutesPush` (`pmApi.ts:331`) is never called | Broken, unused route |
| `PmWeeklyPlanController` release routes (`routes/pm.php:60-71`, `:379`) | Old weekly plan release, also calls `publishTickets` | Live API, no UI |
| `PmController::push` / `pushTicket` (`PmController.php:503`, `:557`) | An older copy of the same writer | Unrouted (route 107 goes to `PmMeetingTicketController`) |
| Projects workspace `ProjectController::addTask` (`routes/pm.php:246`), Action List task form (`MyActionListPanel.tsx:197`), QA Center subtask routes | Manual single task creation by the user | Legitimate manual paths |

The two real batch writers share `publishTickets`, which is good. For Phase 3 and the "explicit confirm" rule, route every Taskmandu write from requests through that one function.

## 7. Dead budget code: PARTLY

- `Components/Pm/Budget/*` (8 files: BudgetEditor, BudgetManager, CostRates, QuoteWhatIf, WeekBudget, WeekLenses, useBudgets, printEstimate): **no file outside the folder imports them.** UI dead. `lib/pmBudget.ts` is still used (`hr`, `money` in `pmPlan.ts:3`, types in `pmApi.ts:2`), so keep it.
- `WeeklyAssignmentPlanner.tsx`: already removed (commit `d6cc3d8`). Not present.
- `BudgetService.php`, `PmBudgetController`, `PmWeeklyPlanController` and their routes (`routes/pm.php:50-71`, `pmApi.ts:139-156`): **still routed and registered** (`AppServiceProvider.php:17`), no UI. `tests/Feature/PmBudgetTest.php` covers them.
- `pm_project_plans` table: created by `2026_12_01_000001_create_pm_project_plans_table.php`; **no code references it** (no model, no query).
- Old tables `pm_project_budgets`, `pm_weekly_plans` and rates remain with data.

**Retire later (after your approval):** the Budget components folder and the unrouted PHP. **Do not delete tables or data.** The live routes would be removed only if you say so.

## 8. Other repeated surfaces: CONFIRMED

- **Not imported anywhere:** `OperationsTodayPanel.tsx` (162 lines), `OperationsChecklist.tsx` (174), `TodayDashboard.tsx` (1,150), `PmCommandCenter.tsx` (168), `PmDraftsPanel.tsx` (+ `PmDraftsPanelV2.tsx` imported only by it). The live Today page is `TodayCommandCenter`. About 1,700 lines of unused UI.
- **Overview vs Today:** Operations > Overview (`BossOperationsWorkspace.tsx:215-236`) shows awaiting approval, changes requested, urgent goals and upcoming commitments. Today's NeedsYouList shows request/idea counts from `operationsTodaySummary` (`PmController.php:219`). The two overlap on "what needs a decision". Keep both for now. Revisit in Phase 4 after requests have their own tab.
- `ScopeCheck.tsx` and `BriefDrafter.tsx` are separate jobs (scope vs ticket drafting). No overlap with capacity. Keep.
- `TeamWorkload.tsx` is live (Today, Flags, Team tabs) and defines the load levels (`levelOf` `:33`, 30% / 80% / 100% of 40 h). It will need to read the shared capacity function in Phase 1.

---

## Single source of truth for "free hours this week"

**Recommendation:** one PHP service, `App\Services\Pm\CapacityService`, with one method:

```
CapacityService::forPerson(Staff $person, CarbonImmutable $from, CarbonImmutable $to): array
  -> [
       'paid_hours', 'target_hours', 'leave_hours', 'overhead_hours',
       'plan_hours', 'taskmandu_hours', 'assumed_hours', 'assumed_count',
       'used_hours', 'free_hours', 'items' => [...]
     ]
```

Why server-side:
- The server already owns `PmCard` and the workspace JSON, and Phase 3 needs to enforce "cannot assign beyond free hours" at approval time, which cannot depend on the browser.
- Team > Capacity, the digest and the assistant already run on the server and would call it directly. The React side (Utilization, Fit into plan) fetches one `GET /pm/api/capacity?from=&to=` endpoint.
- The "what-if" in Phase 3 is the server result plus a staged delta computed in the browser (staged moves and deferrals only subtract or add hours), so the numbers update live and still match the server on Approve.

**It must handle:**
1. **Plan allocations:** hours from tasks in the plans overlapping the window (`planHours`), counted once even when a task also exists in Taskmandu (match on `tmid`, as `outside()` does today).
2. **Taskmandu work due this week including overdue:** open cards (not Completed/Cancelled, and not "Completed, review pending"), due on or before the window end; plus In Progress / In Review / Blocked with no due date.
3. **Utilisation and overhead:** target = paid x utilisation; meetings, QA, coordination reservations deducted.
4. **Leave:** the existing `availabilityAdjustments` per person per plan.
5. **Missing estimates:** assumed at a configurable default (proposed 2 h, `pm.default_task_hours`), returned as `assumed_hours` / `assumed_count`, shown as "assumed" in the UI. They no longer count as 0 and no longer block everything.
6. **Window:** one definition of a week for everyone (see questions below).

`calcPlan` and `outside()` in `pmPlan.ts` then become display helpers over this result, and `FlagService::workload()` stops computing capacity on its own.

---

## Questions I need you to answer before Phase 1

1. **40 h or 6 h/day?** You said staff work 40 h/week. The Plan Manager today assumes 6 h/day x 6 days = 36 h paid, x 70% = 25.2 h bookable. Proposed: paid = 40 h, bookable = 40 x utilisation, utilisation defaults to 70% (28 h) but you can set 100% per person. Is that right, or should bookable simply be 40 minus meetings/QA?
2. **Cost:** "hours x hourly rate". Today rate is grossed up for utilisation (`rate()` divides by 70%, `pmPlan.ts:63`). Proposed: hourly rate = monthly cost / (40 x 52 / 12) with no gross-up, so cost is exactly hours x rate. Okay?
3. **Week:** Plan Manager uses Sunday to Friday. Team > Capacity uses Monday to Sunday. Proposed: Sunday to Friday everywhere.
4. **Client work without a Taskmandu project yet:** Phase 2 requires every request to link to a Taskmandu project. Real clients may not have a project yet. Proposed: allow "project to be created", which stays local and is only created in Taskmandu through an explicit confirm step that shows exactly what will be created.
5. **Migration of existing Client work requests:** proposed an artisan command `php artisan pm:migrate-client-requests` that copies each `doc.requests` entry into `pm_intakes` (source = client) and leaves the JSON in place, read-only. Okay?

---

## Proposed plan for Phases 1 to 4

**Phase 1: one capacity number.** Add `CapacityService` + `GET /pm/api/capacity`. Switch `FlagService::workload()` (Team > Capacity, Today, digest, assistant) and the React Utilization / Client work views to it. Add the `assumed` flag and the default-hours setting. Tests for: plan allocations, overdue, In Progress with no due date, leave, review-pending exclusion, assumed hours, the example above. No migrations needed.

**Phase 2: one front door.** Migration adds to `pm_intakes`: `estimate_hours`, `plan_id`, `allocations` (JSON), `fit_status`, `fit_checked_at`. "Fit into plan" panel on each approved request. Approval blocked server-side when anyone exceeds free hours. Run `php artisan migrate` and, if you approve, `php artisan pm:migrate-client-requests`. Client work stays visible until the migration is verified.

**Phase 3: make room.** Open a person to see their tasks this week. "Move to..." and "Defer to next week" staged on the request. Suggest lowest-priority first, never High or Critical. Approve applies local changes in one transaction and logs them. Taskmandu changes (assignee, due date) shown in a confirmation list first, then applied through `TaskmanduSync::updateProjectTask` (`TaskmanduSync.php:217`).

**Phase 4: tidy.** Only what you approve below.

### What would be hidden or retired (nothing is done until you approve)

| Item | Action | When |
|---|---|---|
| Plan Manager > Client work tab | hide from navigation | Phase 2, after migration is verified |
| Requests inside Records (duplicate header and refresh) | move to its own Requests tab, Records keeps history | Phase 4 |
| Action List "request" target landing on Records | point at the Requests tab | Phase 4 |
| `Components/Pm/Budget/*` (8 files) | remove (unused) | Phase 4 |
| `OperationsTodayPanel`, `OperationsChecklist`, `TodayDashboard`, `PmCommandCenter`, `PmDraftsPanel`, `PmDraftsPanelV2` | remove (unused) | Phase 4 |
| `PmController::push` and `pushTicket` (unrouted) | remove | Phase 4 |
| Broken route `minutes/{minute}/push` and `pmApi.minutesPush` | remove | Phase 4 |
| `PmBudgetController`, `PmWeeklyPlanController`, `BudgetService` and their routes and tests | **ask first** (they are live API) | Phase 4, only on your yes |
| Tables `pm_project_plans`, `pm_project_budgets`, `pm_weekly_plans`, rates | **kept, never deleted** | - |
| Operations > Plans, Goals & Dates | kept (rename suggested) | - |

**Visible-feature removals needing your explicit yes:** the Client work tab, the duplicate refresh button, and any of the live budget/weekly-plan API routes.

## Notes

- The repo you pushed contains an unrelated plan document, `docs/PLAN-MANAGER-CLIENT-WORK-CAPACITY-PLANNING.md`. This audit is consistent with it but does not change it.
- Test commands for each phase: `php artisan test`, then `npm run build`. Known baseline: a few existing tests (`PmBudgetTest`, `PmPagesTest` undo, `PmQaCenterTest`) were already failing on this repo before my changes; I will report exact counts per phase.
