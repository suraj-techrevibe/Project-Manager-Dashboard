export const QA_TASK_EVENT = 'pm:qa-task';

/** Open this Taskmandu task's QA details in a modal, without leaving the screen. */
export const openQaTask = (taskId: string) => window.dispatchEvent(new CustomEvent(QA_TASK_EVENT, { detail: taskId }));
