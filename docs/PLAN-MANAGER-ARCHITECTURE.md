# Plan Manager: single weekly planning source

**Decision date:** 7 December 2026  
**Status:** Active architecture decision

## Canonical ownership

The Plan Manager is the only supported weekly planning experience.

| Concern | Canonical source | Responsibility |
|---|---|---|
| Projects, tasks, subtasks, staff rates and weekly plans | `pm_plan_workspaces.data` via `PmPlanWorkspace` | Planning, task estimates, weekly allocations, approved baselines, actuals, scope-change history and carry-over |
| Incoming client/internal requests | `pm_intakes` via `PmOperationsController` | Work Inbox, assessment, estimate, capacity fit and request approval |
| Capacity calculations | `CapacityService` | Combines active Plan Manager allocations, open Taskmandu work, approved intake reservations, availability and operational reservations |
| Request capacity validation | `IntakeFitService` | Uses `CapacityService`; approved requests reserve the requested staff/week hours |
| Execution status and task IDs | Taskmandu, mirrored in `pm_cards` | Actual task execution, assignees, status and links |
| Task publication from Plan Manager | `PmPlanManagerController::send` | Sends selected, linked project tasks and subtasks to Taskmandu and stores returned task IDs on the workspace task |

## Weekly plan lifecycle

1. Create or select a Plan Manager workspace plan.
2. Select existing project tasks and set the hours allocated to this period. Whole-task estimate and this-week allocation are different values.
3. Check staff capacity using `CapacityService`.
4. Approve the plan. The workspace snapshots task membership, weekly allocations, overhead and availability into its baseline fields.
5. Send eligible tasks to Taskmandu when ready. Existing imported Taskmandu tasks are never sent back as new tasks.
6. Record approved-plan changes in the workspace change history.
7. Close the period and explicitly select carry-over tasks with confirmed remaining effort and a separate next-period allocation.

A task can appear in more than one period, but each period has its own allocation. Capacity must not multiply the whole-task estimate across weeks.

## Incoming work lifecycle

New work is captured in the Work Inbox as an intake record. It does not consume capacity or create Taskmandu tasks while unassessed. During assessment, the manager chooses a project, estimates the work, allocates hours by person and week, and checks fit. Approval reserves those hours. Once execution tasks are created and linked, the intake moves to delivery and its reservation is no longer counted separately; Taskmandu work becomes the execution source.

## Legacy weekly assignment API

The former `pm_weekly_plans` table and `/pm/api/weekly-plans` endpoints implement a separate assignment-ticket approval/release workflow. The current Plan Manager UI does not use those endpoints. Keeping both workflows active created two places to create, approve and release a weekly commitment.

The old API is therefore **deprecated, not deleted**:

- Existing records and release/retry behaviour are preserved.
- Responses include `Deprecation: true`, a successor `Link` header to `/pm/plan-manager`, and `X-PM-Legacy-Weekly-Plan: true`.
- The old `/pm/weekly-plan` page URL redirects to `/pm/plan-manager`.
- The Plan Manager frontend no longer exposes client methods for creating or approving a second weekly plan.
- Do not add new Plan Manager screens or workflows to `PmWeeklyPlanController`.
- Do not delete or migrate historical `pm_weekly_plans` rows as part of this deprecation.

If legacy release records must later be migrated, do so as a separate, audited data migration after mapping every ticket to its existing Taskmandu task ID and the corresponding workspace plan. Never recreate a Taskmandu task just to migrate a plan record.

## Important invariants

- Workspace plans are the only source for weekly Plan Manager commitments.
- Approved intake reservations and workspace plan allocations are distinct sources in the capacity ledger; an intake must leave the approved-reservation state when its work becomes linked execution work.
- A Taskmandu task already included in a workspace plan is counted once in capacity, not once as a plan task and again as a mirrored Taskmandu task.
- A workspace task with `imported: true` is never sent back to Taskmandu.
- Closed plans remain historical and do not consume current capacity.
- Carry-over is opt-in and uses manager-confirmed remaining effort, not the original task estimate.
- The legacy `pm_weekly_plans` table is compatibility history, not a second active plan.

## Validation

The architecture test suite should cover:
- The legacy page redirect and deprecation headers.
- Workspace optimistic concurrency and backwards-compatible defaults.
- Plan capacity and Taskmandu de-duplication.
- Approved intake reservations and transition to linked execution work.
- Carry-over using a new allocation without changing the prior period's baseline.
