<?php

return [
    // Done tasks are archived (hidden from lists, still counted) after this many days.
    'archive' => ['days' => (int) env('PM_ARCHIVE_DAYS', 14)],

    'assistant' => [
        // Groq is primary; OpenRouter is used when Groq is temporarily unavailable.
        'provider' => env('PM_AI_PROVIDER', 'groq'),
        'fallback_provider' => env('PM_AI_FALLBACK_PROVIDER', 'openrouter'),
    ],
    'investigation' => [
        // A project counts as "due for investigation" when it has none active and its last one is older than this.
        'review_every_days' => (int) env('PM_INVESTIGATION_EVERY_DAYS', 90),
    ],
    'routine' => [
        'timezone' => env('PM_ROUTINE_TIMEZONE', 'Australia/Sydney'),
        'nudge_time' => env('PM_ROUTINE_NUDGE_TIME', '17:30'),
    ],
    // Paid hours per person per week (6 working days, Sunday to Friday).
    'weekly_capacity_hours' => (float) env('PM_WEEKLY_CAPACITY_HOURS', 40),
    // Share of paid hours that can be booked with task work; the rest is meetings, QA and coordination.
    'default_utilization' => (float) env('PM_DEFAULT_UTILIZATION', 100),
    // Hours assumed for an open Taskmandu task that has no estimate (it is flagged "assumed", never counted as 0).
    'default_task_hours' => (float) env('PM_DEFAULT_TASK_HOURS', 2),
    'automation' => [
        'idle_days' => (int) env('PM_NUDGE_IDLE_DAYS', 3),
        'block_over_capacity' => filter_var(env('PM_BLOCK_OVER_CAPACITY', false), FILTER_VALIDATE_BOOL),
    ],
    'digest' => [
        'time' => env('PM_DIGEST_TIME', '09:00'),
        'slack_webhook' => env('PM_DIGEST_SLACK_WEBHOOK'),
        'email' => env('PM_DIGEST_EMAIL'),
        'max_items' => (int) env('PM_DIGEST_MAX_ITEMS', 5),
    ],
    'followup' => [
        // Meetings older than this are no longer followed up in the digest / Today.
        'max_age_days' => (int) env('PM_FOLLOWUP_MAX_AGE_DAYS', 14),
        // Overdue / blocked / stuck board tasks added when carrying work into a new meeting.
        'carry_board_limit' => (int) env('PM_CARRY_BOARD_LIMIT', 12),
    ],
    'capacity' => [
        // Hours taken off a person's week for each approved leave day (Sunday to Friday).
        'leave_hours_per_day' => (float) env('PM_LEAVE_HOURS_PER_DAY', 6),
    ],
    'qa' => [
        // A Taskmandu task joins the QA queue while its status (or one of its tags) is in these lists.
        // Taskmandu uses In Review as its review status; optional trigger tags are configured separately.
        'trigger_statuses' => array_values(array_filter(array_map('trim', explode(',', (string) env('PM_QA_TRIGGER_STATUSES', 'In Review'))))),
        'trigger_tags' => array_values(array_filter(array_map('trim', explode(',', (string) env('PM_QA_TRIGGER_TAGS', 'Awaiting Review'))))),
        // The Taskmandu status a task gets when QA passes it.
        'pass_status' => env('PM_QA_PASS_STATUS', 'Completed'),
        // The Taskmandu status a failed task goes back to. Taskmandu accepts only Assigned or In Progress here.
        'fail_status' => env('PM_QA_FAIL_STATUS', 'Assigned'),
    ],
    'mail' => [
        'reply_to' => env('PM_REPLY_TO'),
    ],
];