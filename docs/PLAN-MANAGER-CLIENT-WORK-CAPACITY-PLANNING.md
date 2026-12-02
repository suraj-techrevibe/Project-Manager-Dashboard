# Plan Manager: Client Work, Weekly Capacity and Budget Control

**Status:** Product/implementation plan only. No Plan Manager application behaviour is changed by this document.  
**Prepared:** 2 December 2026  
**Repository checkpoint:** `checkpoint/pre-client-work-capacity-planning-2026-12-02`  
**Checkpointed `main` commit:** `c637f5b3e36346714e898a7fc4c5c30f64ccf50a`  
**Related UI work:** PR #65 (centred Taskmandu task-import modal) is separate and remains independent of this plan.

## 1. Goal

Extend the existing Plan Manager so the operations manager can plan both:

1. **Internal work** for the company's own businesses (for example Techmandu, Adxps, AdEvents, AdTax and AdRemit).
2. **External client work** that may arrive at any point during a week, including after the weekly plan has been approved.

Both types of work use the same staff and the same capacity pool. The planner must show the impact of new client work before it becomes a commitment, protect already-approved work, and provide a clear explanation of any changes to hours, dates, budget and expected profit.

This is an extension of the existing Plan Manager, not a separate application or a replacement for Taskmandu.

## 2. Core planning rules

- A weekly plan is a time-boxed commitment, not a permanent task list.
- Staff capacity is calculated per person, not only as one company-wide number.
- Internal work and client work compete for the same available staff hours.
- A new client request starts as **Unassessed**. Capturing a request must not silently add it to an approved plan or create Taskmandu tasks.
- The full project estimate, the hours allocated to the current week, actual hours spent, and remaining effort are four different figures. They must not be treated as interchangeable.
- An approved weekly baseline is never overwritten. New work or changed estimates are recorded as a scope/capacity change against that baseline.
- Carry-over work is selected and re-estimated. The previous week's planned hours must never be copied automatically into the next week's capacity.
- Taskmandu remains the execution and task-status system. The PM Plan Manager owns planning, estimates, budget analysis, weekly allocation and approval history.

## 3. Work and project types

Add a project/work classification to the Plan Manager:

| Type | Meaning | Financial view |
|---|---|---|
| Internal | Work for an owned business or internal operations | Internal labour cost, internal budget, business priority |
| Client | Work delivered for an external customer | Client quote/revenue, labour cost, direct expenses, expected margin/profit |

Existing projects must default to **Internal** so current records keep their meaning.

A client project should capture at least:
- Client name and project name.
- Scope summary and expected deliverables.
- Requested delivery date and urgency.
- Agreed or proposed quote, currency, tax treatment (where applicable), and direct expenses.
- Linked Taskmandu project once the project is accepted and ready for execution.

Do not make a client project look like one of the company's internal businesses. Keep the client name visible in project lists, plans and reports.

## 4. New client request intake

Add a **New Work / Client Request** entry point in the Plan Manager.

A request moves through these states:

1. **Unassessed** — request captured; no delivery promise or weekly allocation.
2. **Estimating** — scope is being clarified and tasks/hours are being estimated.
3. **Capacity review** — staff availability, skills, timing and impact on current commitments are being checked.
4. **Proposed** — estimate, schedule options and quote are ready for decision.
5. **Approved** — authorised to proceed; create/link the Taskmandu project and add approved tasks to a weekly plan.
6. **Deferred / Declined** — not scheduled now; retain the request and its reason/history.

The intake form should be short enough to capture a request during a busy day. Detailed estimates can be added in the next step.

## 5. Estimation and project budget

For an accepted or proposed client project, allow the manager to break the scope into tasks and phases, assign an owner, and estimate effort.

Keep these measures separate:

| Measure | Definition |
|---|---|
| Original project estimate | Best current estimate for completing the whole project |
| Weekly allocation | Hours explicitly reserved for this task in one particular week's plan |
| Actual hours | Hours actually spent during that week |
| Remaining effort | Current estimate of work still needed to finish the task/project |

For every project, calculate and present:
- Estimated total labour cost using the relevant staff cost rates.
- Direct expenses.
- Suggested quote using the configured target margin.
- Proposed or agreed client revenue.
- Expected gross profit and margin.
- Variance when estimates, actuals, scope, expenses or revenue change.

The suggested quote is a planning aid, not an automatically agreed price. A quote must not be sent to a client without the manager's normal approval process.

Use the existing Plan Manager cost-rate and margin settings where applicable. Do not double-charge the same time as both a task estimate and an operational overhead allowance.

## 6. Weekly capacity review

Before accepting new work into the current week, show capacity by staff member:

- Available paid hours for the plan period, taking working days and each person's configured hours/day into account.
- Target productive hours based on their utilisation setting.
- Existing task allocations for the week.
- Reserved meetings, QA, coordination and other operational work, where these are not already represented as tasks.
- Remaining capacity and overload warnings.
- Skill/owner suitability where the relevant information is available.

The manager must be able to see both individual staff impact and the total team view. A positive team-wide balance must not hide an overloaded individual.

Capacity should be expressed as:
- **Paid capacity** — contractual/configured hours available.
- **Target delivery capacity** — productive hours after the configured utilisation allowance.
- **Allocated hours** — approved weekly task allocations.
- **Unallocated hours** — target delivery capacity not yet committed.

Leave, public holidays, part-time schedules and one-off availability reductions should be accounted for when those data are available. Until they are available, allow an explicit period adjustment rather than inventing availability.

## 7. Mid-week client request: decision workflow

When a new client request arrives after the weekly plan is approved:

1. Capture it as Unassessed. Do not alter the approved plan.
2. Clarify the deliverables, deadline, dependencies and urgency.
3. Estimate the whole project effort and identify the portion realistically required this week.
4. Check staff-by-staff capacity and skill fit.
5. Present the options:
   - Use available capacity.
   - Move selected lower-priority internal work to a later plan.
   - Add confirmed extra staff capacity.
   - Schedule the client work for a future week.
   - Negotiate the client deadline or scope.
   - Decline/defer the request.
6. Show the effect of each option on the weekly allocation, staff utilisation, delivery dates, internal commitments and project budget/profit.
7. Require an explicit manager approval before changing the approved plan.
8. Record who approved the change, when, why, and which tasks/hours were added, moved or changed.

If the allocation exceeds capacity, show a clear overload warning and prevent the change from being marked approved until the overload has been resolved or explicitly handled through an authorised exception. Do not quietly overbook staff.

## 8. Weekly allocations and carry-over

This is the key protection against double-counting.

A task can exist across multiple weekly plans, but each plan must have its own allocation record. Do not use the task's full project estimate as the hours for every week in which the task appears.

Recommended plan-task allocation fields:
- Task ID.
- Planned hours for this plan/week.
- Actual hours recorded during this plan/week.
- Remaining effort estimate at the end of the period (or a manager-confirmed revised estimate).
- Allocation origin: new work, existing commitment or carry-over.
- Notes/reason for a material estimate change.

At week close:
- Completed and cancelled tasks are not carried forward.
- In Progress, In Review and Blocked tasks are shown as carry-over candidates.
- Backlog/not-started tasks remain in backlog unless the manager actively selects them.
- For each selected task, ask the manager to confirm the remaining hours and next-week priority.
- If actual time data is unavailable, do not infer remaining effort from status alone; ask for a fresh estimate.
- Only the confirmed next-week allocation consumes next week's capacity.
- Preserve the old week's original allocation, actuals, baseline and report as historical data.

Example:
- Original task estimate: 20 hours.
- Actual hours spent this week: 7 hours.
- Newly assessed remaining effort: 13 hours.
- Next week's allocation: manager selects 13 hours (or a smaller portion if the task is split across more weeks).

The new week must not automatically allocate the original 20 hours again.

## 9. Approved baseline and scope-change history

The current Plan Manager already distinguishes Draft, Approved and Closed weekly plans and keeps a baseline task ID list. Extend this carefully rather than replacing the existing behaviour.

When a plan is approved, snapshot enough information to compare later:
- Task/project membership.
- Weekly allocated hours by task and staff member.
- Planned labour cost and other budget figures.
- Capacity totals and warnings.
- Plan dates and approval timestamp.

When a client request or other scope change is approved mid-week, preserve:
- Baseline before the change.
- Revised allocation after the change.
- Added/removed/moved tasks and hours.
- Reason and approval details.

Reports should show **Original approved plan**, **Approved changes**, **Current revised plan**, **Actuals**, and **Carry-over** distinctly.

## 10. Suggested user interface

Keep it within the existing Plan Manager and its current navigation.

### A. Plans overview
Show the current week, next week, internal/client split, staff capacity, allocated hours, remaining capacity, budget/cost summary and open requests.

### B. New Work / Client Request
A simple request capture and assessment flow with a client/project identity, scope, urgency, deadline and notes.

### C. Capacity impact review
A centred review panel or page showing each affected staff member, available hours, existing allocation, proposed new allocation, overload warnings and the options listed in Section 7.

### D. Weekly plan editor
Show Internal and Client project labels; distinguish whole-task estimate from this-week allocation. Allow a selected request to be added only after approval.

### E. Close-week / carry-over review
A dedicated close-week step listing completed work, unfinished work, carry-over candidates and remaining-effort confirmation. The manager chooses what enters the next plan.

### F. Reports
Provide internal operations and client-project views, plus an overall weekly capacity view. Client reporting should include quote/revenue, labour cost, direct expenses, expected/actual profit and scope changes. Internal reporting should focus on operating cost, business priority and delivery.

## 11. Taskmandu integration rules

- Continue using Taskmandu as the source of truth for task execution status, assignees and task links.
- Do not create or send a Taskmandu task when a client request is merely captured or being estimated.
- After a request is approved, ensure its client project exists in Taskmandu and link it before sending tasks.
- Imported Taskmandu tasks must remain linked to their existing IDs; never create duplicates.
- When importing an existing task into a weekly plan, set a plan-specific allocation. Do not assume its current Taskmandu estimate is automatically the remaining hours for the week.
- Refresh live Taskmandu statuses before a carry-over review, but require manual remaining-effort confirmation where actual time tracking is unavailable.
- Preserve the Taskmandu status mapping already implemented in the PM dashboard.

## 12. Data and implementation approach

Keep the existing Laravel + Inertia/React Plan Manager architecture and its current workspace API.

Likely additions to the existing workspace document:
- Project classification and client details.
- A separate list of client work requests and their assessment/approval state.
- Plan-specific task allocations.
- A richer approved-baseline snapshot and scope-change history.

The workspace is currently persisted as structured JSON in `PmPlanWorkspace`. Prefer a versioned, backward-compatible JSON shape/defaulting strategy for these planning records unless implementation evidence shows that a relational table is needed for query volume, concurrency or audit requirements. Do not create a database migration just to add a field to the JSON document.

Existing records must load safely:
- Projects with no classification default to Internal.
- Existing approved/closed plans keep their dates, task IDs, reports and historical figures.
- Existing task estimates must not silently become weekly allocations for every week.
- Existing plan baseline and actual-hour fields must not be reinterpreted without a migration/compatibility strategy.

## 13. Delivery sequence

Implement as small, testable slices:

### Phase 1 — Safe foundations
- Add internal/client classification with backward-compatible defaults.
- Add New Work / Client Request capture and statuses.
- Keep new requests out of weekly totals and Taskmandu until approved.
- Add pure-logic tests for defaults and request transitions.

### Phase 2 — Weekly allocation and staff capacity
- Introduce plan-specific allocations separate from whole-task estimates.
- Update capacity calculations and staff load views to use weekly allocations.
- Show remaining hours by staff member and clear overload warnings.
- Test multiple weeks referencing the same task without duplicating hours or cost.

### Phase 3 — Mid-week scope changes
- Add capacity impact review and explicit approval.
- Snapshot the original approved plan and record change history.
- Recalculate only the revised plan view, never overwrite the baseline.
- Test a new client request arriving after plan approval.

### Phase 4 — Close-week and carry-over
- Add a guided close-week review.
- Offer unfinished work as carry-over candidates.
- Require confirmed remaining effort before adding a task to next week's allocation.
- Test that carry-over uses remaining hours, not original hours.

### Phase 5 — Financial reporting and polish
- Show client quote, labour cost, expenses, revenue, expected/actual profit and margin.
- Keep internal cost reporting separate from client revenue/profit reporting.
- Validate calculations and existing historical reports.

Each phase should be delivered through a focused branch and PR, with focused tests and a safe checkpoint. Do not push unreviewed application changes directly to `main` as part of this planning document.

## 14. Acceptance criteria

The feature is ready when all of the following are true:

1. Existing internal business projects and weekly plans continue to load unchanged.
2. An external client request can be captured without creating Taskmandu tasks or consuming weekly capacity.
3. A proposed client project shows whole-project estimate, expected cost, suggested quote and likely profit.
4. The manager can see individual staff capacity before adding work.
5. An approved mid-week change preserves the original weekly baseline and shows the revised plan separately.
6. Over-capacity allocation is visible and cannot be silently approved.
7. A task allocated in two weeks counts only the hours allocated to each respective week.
8. Carry-over requires task selection and a remaining-effort confirmation; original estimate is not duplicated.
9. Taskmandu tasks remain linked by their existing IDs and execution statuses remain authoritative.
10. Automated tests cover backward compatibility, capacity, budget, scope changes, carry-over and Taskmandu linking.

## 15. Non-goals for the first version

- Automatic acceptance of client work.
- Automatically promising delivery dates or sending quotes to clients.
- AI-generated estimates being treated as approved estimates.
- Automatically moving every overdue or In Progress task into next week's plan.
- Replacing Taskmandu task management, employee records or execution workflows.
- Complex invoicing, accounting or payroll.

## 16. Operating principle

**Capture quickly, estimate properly, check staff capacity, decide the trade-off, approve the change, then execute.**

The Plan Manager should help the operations manager answer three questions before committing to new work:

1. Can the team do it?
2. What existing work or deadline will be affected?
3. Is the project financially and operationally worthwhile?
