# Check-in page: source audit

Every row was checked in the code. "Person" and "Project" say which column links the item to a staff member and to a project.
Staff come from Taskmandu (`TaskmanduSync::listEmployees()`, cached 10 minutes as `pm.employees`, see `PmController::staff()`), not from an Eloquent `Employee` model.

| Source | Model / code | Person | Project | Due / activity | Verified in |
|---|---|---|---|---|---|
| Taskmandu tasks | `PmCard` + flags from `FlagService::all()` (overdue, due_today, due_soon, blocked, stuck, unverified, subtasks_incomplete, unassigned) | `assignee` (text, may hold several names separated by commas) | `project_name`, `project_id` | `due_at`, `estimated_hours`, `last_activity_at`, `last_nudged_at` (from `PmActivity` type `nudge`, via `FlagService::lastNudges()`) | `FlagService.php` lines 20-90, `taskFields()` |
| Workload per person | `FlagService::workload()` rows: open, overdue, blocked, due_today, week_hours, capacity, no_estimate, used/free/target hours | name key | n/a | capacity from `CapacityService::forWindow` | `FlagService.php` 195-330 |
| Subtasks | `PmSubtask`, issues from `FlagService::subtasks()` (only unassigned or blocked ones) | `assignee` | `project_name`, `project_id`, parent task in `parent_title` / `parent_assignee` | `parent_due_at`, `remote_created_at` | `FlagService.php` 110-160 |
| Action list | `PmActionItem` (per user, `user_id`) | `waiting_for` (free text) | `business`, `project_name` (both free text) | `follow_up_date`, `last_followed_up_at`, `status` (Open, Waiting, Done, ...) | `PmActionItem.php`, `PmActionItemController::followUp` |
| Meeting follow-ups | `MeetingFollowUpService::latest()` items | `owner` (text from the minutes) and `assignee` (from the matched card) | `project` | state per item | `MeetingFollowUpService.php` evaluate() |
| Investigations | `PmInvestigation` | `developer_name`, `developer_employee_id` | `project_id`, `project_name` | `due_date`, `status` (not_started, in_progress, awaiting_review, reviewed, completed, returned), `submitted_at` | migration `2026_11_27_100000` |
| QA task reviews | `PmQaTaskReview` | **Yes: `assignee`** (the task's developer) | `project_id`, `project_name`, `business` | `qa_stage` (Queue, Testing, Failed, Passed), `triggered_at` | migration `2026_11_21_000000`, `QaStage.php` |
| QA findings | `PmQaIssue` | **Yes: `assignee`** | `project_id`, `project_name`, `business` | `qa_stage`, `severity`, `status` | `PmQaIssue.php` fillable |
| Requests | `PmIntake` where `kind = 'request'` | none (only `source_name`, who asked) | `linked_project_name` / `linked_project_id`, else `business` relation | `requested_due_at`, `status` (received, needs_clarification, in_review, approved, rejected, deferred, planned) | `PmIntake.php`, `PmOperationsController` statuses |

## Findings that shape the design

1. QA does name a person (`assignee`), so QA items appear under the developer as well as the project.
2. Meeting follow-up items are matched to a `PmCard` by project and title, so a pushed item is already a task. Check-in only takes the ones that are **not pushed** (`state = not_pushed`), to avoid listing the same work twice.
3. Taskmandu task assignees can be a comma list. One item is created per named person; the item key stays the same so a tick shows everywhere.
4. Subtasks only carry issues when unassigned or blocked (that is what the app already surfaces). Check-in reuses that, it does not recompute.
5. Action items are per user. Check-in shows the signed-in user's own items only.
6. Requests have no assignee, so they appear in "By project" only.
7. No contradiction with the brief. The brief's `PmFlag severities` do not exist as a class: `FlagService` uses `danger / warning / neutral` strings. Check-in keeps its own numeric weights in one config class and does not touch FlagService.

## Excluded on purpose

Operation goals and plans, git, daily checklist, reports.

## Logic reused, not duplicated

- Task flags: `FlagService::all()` (overdue, blocked, stuck, due soon, unassigned, unverified), one call.
- Capacity and hours: `FlagService::workload()` (week_hours, target_hours, no_estimate).
- Last nudge: `FlagService::tasks()` already returns `last_nudged_at`; `PmNudgeBatch` is a generated list of nudge text and holds nothing per person that is not already in `PmActivity`.
- Follow-up log for action items: `PmActionItemController::followUp`.
