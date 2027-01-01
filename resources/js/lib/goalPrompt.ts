import { IMPORT_TEMPLATE } from './planImport';

/** Copy-paste prompt for asking Claude to write goals, plans and tasks. It carries the current import template. */
export const GOAL_PROMPT = `Write goals, plans and tasks for my PM app, ready for "Import from template".

BUSINESS: <business name>
WHAT I WANT: <what to build or achieve>
DEADLINE: <date, or how many weeks>
PROJECT: <Taskmandu project name, or blank>
BUDGET: <amount, or blank>

BEFORE WRITING (read only, do not change the database)
- Check Supabase project jvxgmaqkquzcnepdzloq: pm_businesses, pm_operation_goals, pm_operation_plans, pm_roadmap_items and pm_cards for this business.
- Never write a task that already exists in any goal, plan or Taskmandu card, even if it is completed, archived or worded differently. List what you skipped and where it already is.
- Websites and apps are improved continuously, so first look for an existing goal and plan that the new work belongs to. Write its GOAL and PLAN headings with the title copied exactly from the database, and put only the new tasks under them. The import adds them there.
- Make a new plan or goal only when nothing existing is relevant, and say why.
- Use the business name exactly as it is in the database.
- If you cannot reach Supabase, say so first.

TEAM (use these exact names)
- Barsha Karki: designer
- Ashim Thapa Magar: mid-level developer
- Sooraj Ydv: senior developer
Development is AI-assisted, so give realistic but lean hours. Put architecture, security, payments and release with Sooraj, screens and features with Ashim, and design with Barsha.

WRITING RULES
- Plain language that a business owner understands. No unexplained jargon.
- Fill every field of every new goal, plan and task. No placeholders left. An existing goal or plan needs only its heading.
- Each task Description has two parts, in this order:
  What this is: two or three plain sentences on what it is and why it matters.
  Developer instructions: screens, fields, rules, validation, permissions, edge cases and what to hand over.
- Success: a check anyone can answer yes or no. Notes: how to test it.
- Dependencies: what must be finished or decided first.
- 3 to 6 subtasks per task, each with an owner and a date.
- Dates in order, inside the deadline, with none on a Saturday. Estimate is effort in hours.
- Do not invent facts about the business. Put open questions in the goal Notes.
- Inside a field, never start a line with # or with another field name such as Notes:, Status:, Target: or Priority:.

OUTPUT
One code block in exactly the format below (repeat PLAN and TASK blocks as needed), then a short list of what you skipped, your assumptions and the total hours per person.

${IMPORT_TEMPLATE}`;
