<?php

use App\Http\Controllers\EmailController;
use App\Http\Controllers\MeetingMinutesController;
use App\Http\Controllers\PmController;
use App\Http\Controllers\PmDictionaryController;
use App\Http\Controllers\PmPageController;
use App\Http\Controllers\PmInvestigationController;
use App\Http\Controllers\PmOperationsController;
use App\Http\Controllers\PmOperationWorkspaceController;
use App\Http\Controllers\PmPromptController;
use App\Http\Controllers\PmOperationDiscoveryController;
use App\Http\Controllers\PmSystemSpecificationController;
use App\Http\Controllers\PmProposalController;
use App\Http\Controllers\PmAssistantController;
use App\Http\Controllers\PmAutomationController;
use App\Http\Controllers\PmDraftController;
use App\Http\Controllers\PmMeetingTicketController;
use App\Http\Controllers\PmPlanManagerController;
use App\Http\Controllers\PmRoadmapController;
use App\Http\Controllers\PmWeeklyPlanController;
use App\Http\Middleware\DeprecateLegacyWeeklyPlans;
use App\Http\Controllers\PmBudgetController;
use App\Http\Controllers\PmCapacityController;
use App\Http\Controllers\PmCheckinController;
use App\Http\Controllers\PmTeamCalendarController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\PmQaController;
use App\Http\Controllers\PmQaCenterController;
use App\Http\Controllers\PmActionItemController;
use App\Http\Controllers\PmRoutineController;
use Illuminate\Support\Facades\Route;

// Pages: one real URL per tab, so each opens on its own and Back/Forward/bookmarks work.
Route::middleware('auth')->prefix('pm')->name('pm.')->group(function () {
    Route::get('/', [PmController::class, 'index'])->name('index');
    Route::get('assistant', [PmAssistantController::class, 'page'])->name('page.assistant');
    Route::get('tasks', [PmPageController::class, 'tasks'])->name('page.tasks');
    Route::get('archive', [PmPageController::class, 'archive'])->name('page.archive');
    Route::get('team', [PmPageController::class, 'team'])->name('page.team');
    Route::get('operations', [PmPageController::class, 'operations'])->name('page.operations');
    Route::get('projects', [PmPageController::class, 'projects'])->name('page.projects');
    Route::get('minutes', [PmPageController::class, 'minutes'])->name('page.minutes');
    Route::get('checkin', [PmPageController::class, 'checkin'])->name('page.checkin');
    Route::get('brief', [PmPageController::class, 'brief'])->name('page.brief');
    Route::get('plan-manager', [PmPageController::class, 'planManager'])->name('page.plan-manager');
    Route::redirect('weekly-plan', '/pm/plan-manager');
    Route::get('reports', [PmPageController::class, 'reports'])->name('page.reports');
    Route::get('scope', [PmPageController::class, 'scope'])->name('page.scope');
    Route::get('git', [PmPageController::class, 'git'])->name('page.git');
    Route::get('qa', [PmPageController::class, 'qa'])->name('page.qa');
    Route::get('qa-reports', [PmPageController::class, 'qaReports'])->name('page.qa-reports');
    Route::get('checklist', [PmPageController::class, 'checklist'])->name('page.checklist');
    Route::get('action-list', [PmPageController::class, 'actionList'])->name('page.action-list');
    Route::get('dictionary', [PmPageController::class, 'dictionary'])->name('page.dictionary');
    Route::get('more', [PmPageController::class, 'more'])->name('page.more');
});

// JSON API used by those pages.
// Owner discovery links are protected by a random, expiring token.
Route::get('/owner-discovery/{token}', [PmOperationDiscoveryController::class, 'page'])->where('token', '[A-Za-z0-9]{40,80}')->name('owner-discovery.page');
Route::middleware('throttle:30,1')->prefix('pm/api/public')->group(function () {
    Route::get('discovery/{token}', [PmOperationDiscoveryController::class, 'publicShow'])->where('token', '[A-Za-z0-9]{40,80}');
    Route::put('discovery/{token}', [PmOperationDiscoveryController::class, 'publicUpdate'])->where('token', '[A-Za-z0-9]{40,80}');
    Route::post('discovery/{token}/documents', [PmOperationDiscoveryController::class, 'publicUploadDocument'])->where('token', '[A-Za-z0-9]{40,80}')->middleware('throttle:10,1');
});

Route::middleware(['auth', 'throttle:120,1'])->prefix('pm/api')->name('pm.')->group(function () {
    Route::get('budgets', [PmBudgetController::class, 'index'])->name('budgets.index');
    Route::put('budgets/rates', [PmBudgetController::class, 'saveRates'])->name('budgets.rates');
    Route::post('budgets', [PmBudgetController::class, 'store'])->name('budgets.store');
    Route::patch('budgets/{budget}', [PmBudgetController::class, 'update'])->name('budgets.update');
    Route::post('budgets/{budget}/approve', [PmBudgetController::class, 'approve'])->name('budgets.approve');
    Route::delete('budgets/{budget}', [PmBudgetController::class, 'destroy'])->name('budgets.destroy');
    Route::get('plan-manager', [PmPlanManagerController::class, 'show'])->name('plan-manager.show');
    Route::get('plan-manager/external', [PmPlanManagerController::class, 'external'])->name('plan-manager.external');
    Route::put('plan-manager', [PmPlanManagerController::class, 'save'])->name('plan-manager.save');
    Route::post('plan-manager/send', [PmPlanManagerController::class, 'send'])->name('plan-manager.send');
    Route::post('plan-manager/delete-tasks', [PmPlanManagerController::class, 'deleteTasks'])->name('plan-manager.delete-tasks');
    // Legacy assignment-release API; keep for compatibility, not for new Plan Manager workflows.
    Route::middleware(DeprecateLegacyWeeklyPlans::class)->group(function () {
        Route::get('weekly-plans', [PmWeeklyPlanController::class, 'index'])->name('weekly-plans.index');
        Route::post('weekly-plans', [PmWeeklyPlanController::class, 'store'])->name('weekly-plans.store');
        Route::get('weekly-plans/{plan}', [PmWeeklyPlanController::class, 'show'])->name('weekly-plans.show');
        Route::get('weekly-plans/{plan}/unfinished', [PmWeeklyPlanController::class, 'unfinished'])->name('weekly-plans.unfinished');
        Route::patch('weekly-plans/{plan}', [PmWeeklyPlanController::class, 'update'])->name('weekly-plans.update');
        Route::post('weekly-plans/{plan}/submit', [PmWeeklyPlanController::class, 'submit'])->name('weekly-plans.submit');
        Route::post('weekly-plans/{plan}/request-changes', [PmWeeklyPlanController::class, 'requestChanges'])->name('weekly-plans.request-changes');
        Route::post('weekly-plans/{plan}/approve-release', [PmWeeklyPlanController::class, 'approveAndRelease'])->name('weekly-plans.approve-release');
        Route::post('weekly-plans/{plan}/release-queued', [PmWeeklyPlanController::class, 'releaseQueued'])->name('weekly-plans.release-queued');
        Route::post('weekly-plans/{plan}/retry-failed', [PmWeeklyPlanController::class, 'retryFailed'])->name('weekly-plans.retry-failed');
        Route::post('weekly-plans/{plan}/recover-release', [PmWeeklyPlanController::class, 'recoverInterruptedRelease'])->name('weekly-plans.recover-release');
        Route::delete('weekly-plans/{plan}', [PmWeeklyPlanController::class, 'destroy'])->name('weekly-plans.destroy');
    });
    Route::get('media/status', [\App\Http\Controllers\PmMediaController::class, 'status'])->name('media.status');
    Route::post('media', [\App\Http\Controllers\PmMediaController::class, 'store'])->middleware('throttle:60,1')->name('media.store');
    Route::get('recent-pushes', [PmController::class, 'recentPushes'])->name('recent-pushes');
    Route::post('ask', [PmController::class, 'ask'])->name('ask');
    Route::get('assistant/status', [PmAssistantController::class, 'status'])->name('assistant.status');
    Route::post('assistant/chat', [PmAssistantController::class, 'chat'])->middleware('throttle:20,1')->name('assistant.chat');
    Route::post('assistant/actions/{action}/confirm', [PmAssistantController::class, 'confirm'])->whereUuid('action')->name('assistant.confirm');
    Route::post('assistant/actions/{action}/cancel', [PmAssistantController::class, 'cancel'])->whereUuid('action')->name('assistant.cancel');
    Route::get('today', [PmController::class, 'today'])->name('today');
    Route::get('checkin', [PmCheckinController::class, 'show'])->name('checkin');
    Route::post('checkin/seen', [PmCheckinController::class, 'seen'])->name('checkin.seen');
    Route::post('checkin/reset', [PmCheckinController::class, 'reset'])->name('checkin.reset');
    Route::patch('checkin/ticks', [PmCheckinController::class, 'tick'])->name('checkin.tick');
    Route::get('workload', [PmController::class, 'workload'])->name('workload');
    Route::post('capacity', [PmCapacityController::class, 'show'])->name('capacity');
    Route::get('team-calendar', [PmTeamCalendarController::class, 'show'])->name('team-calendar');
    Route::get('workload/unestimated', [PmController::class, 'unestimated'])->name('workload.unestimated');
    // Private dictionary of keywords that sort tasks into categories (and can serve other features later).
    Route::prefix('dictionary')->name('dictionary.')->group(function () {
        Route::get('/', [PmDictionaryController::class, 'index'])->name('index');
        Route::post('terms', [PmDictionaryController::class, 'store'])->name('terms.store');
        Route::patch('terms/{term}', [PmDictionaryController::class, 'update'])->name('terms.update');
        Route::delete('terms/{term}', [PmDictionaryController::class, 'destroy'])->name('terms.destroy');
        Route::post('preview', [PmDictionaryController::class, 'preview'])->name('preview');
        Route::post('test', [PmDictionaryController::class, 'test'])->name('test');
        Route::get('review', [PmDictionaryController::class, 'review'])->name('review');
        Route::put('cards/{card}/category', [PmDictionaryController::class, 'setOverride'])->name('override.set');
        Route::delete('cards/{card}/category', [PmDictionaryController::class, 'clearOverride'])->name('override.clear');
    });
    Route::get('routine', [PmRoutineController::class, 'show'])->name('routine.show');
    Route::put('routine', [PmRoutineController::class, 'save'])->name('routine.save');
    Route::post('routine/{day}/catch-up', [PmRoutineController::class, 'catchUp'])->where('day', '\\d{4}-\\d{2}-\\d{2}')->name('routine.catch-up');
    Route::post('sync', [PmController::class, 'sync'])->name('sync');
    Route::get('sync-status', [PmController::class, 'syncStatus'])->name('sync-status');
    Route::get('digest', [PmController::class, 'digest'])->name('digest');
    Route::post('digest/send', [PmController::class, 'digestSend'])->name('digest.send');
    Route::post('cards/{card}/nudged', [PmController::class, 'nudged'])->name('nudged');
    Route::post('cards/{card}/nudge', [PmController::class, 'nudge'])->name('nudge');
    Route::post('cards/{card}/snooze', [PmController::class, 'snooze'])->name('snooze');
    Route::post('cards/{card}/verify', [PmController::class, 'verify'])->name('verify');
    Route::post('subtasks/{subtask}/assign', [PmController::class, 'assignSubtask'])->name('subtasks.assign');
    Route::post('subtasks/{subtask}/snooze', [PmController::class, 'snoozeSubtask'])->name('subtasks.snooze');
    Route::post('brief', [PmController::class, 'brief'])->name('brief');
    Route::get('brief/context', [PmController::class, 'briefContext'])->name('brief.context');
    Route::post('brief/push', [PmMeetingTicketController::class, 'push'])->name('brief.push');
    Route::get('brief/pushes', [PmController::class, 'recentPushes'])->name('brief.pushes');
    Route::post('brief/pushes/{activity}/undo', [PmController::class, 'undoPush'])->name('brief.pushes.undo');
    Route::get('automation/health', [PmAutomationController::class, 'health'])->name('automation.health');
    // Team Workload → Investigation: project investigation assignments, findings, review and coverage.
    Route::prefix('investigations')->name('investigations.')->where(['investigation' => '[0-9]+'])->group(function () {
        Route::get('/', [PmInvestigationController::class, 'index'])->name('index');
        Route::post('/', [PmInvestigationController::class, 'store'])->name('store');
        Route::get('options', [PmInvestigationController::class, 'options'])->name('options');
        Route::get('coverage', [PmInvestigationController::class, 'coverage'])->name('coverage');
        Route::get('by-developer', [PmInvestigationController::class, 'byDeveloper'])->name('by-developer');
        Route::get('{investigation}', [PmInvestigationController::class, 'show'])->name('show');
        Route::patch('{investigation}', [PmInvestigationController::class, 'update'])->name('update');
        Route::post('{investigation}/reassign', [PmInvestigationController::class, 'reassign'])->name('reassign');
        Route::patch('{investigation}/findings', [PmInvestigationController::class, 'findings'])->name('findings');
        Route::patch('{investigation}/review', [PmInvestigationController::class, 'review'])->name('review');
        Route::post('{investigation}/transition', [PmInvestigationController::class, 'transition'])->name('transition');
    });

    Route::prefix('proposals')->name('proposals.')->group(function () {
        Route::get('/', [PmProposalController::class, 'index'])->name('index');
        Route::post('/', [PmProposalController::class, 'store'])->name('store');
        Route::patch('{proposal}', [PmProposalController::class, 'update'])->name('update');
        Route::delete('{proposal}', [PmProposalController::class, 'destroy'])->name('destroy');
        Route::post('{proposal}/action', [PmProposalController::class, 'act'])->name('act');
    });

    Route::prefix('archive')->group(function () {
        Route::post('completed', [\App\Http\Controllers\PmArchiveController::class, 'archiveCompleted']);
        Route::post('restore', [\App\Http\Controllers\PmArchiveController::class, 'restore']);
        Route::get('list', [\App\Http\Controllers\PmArchiveController::class, 'list']);
        Route::post('run', [\App\Http\Controllers\PmArchiveController::class, 'run']);
        Route::post('actions/{item}/restore', [\App\Http\Controllers\PmArchiveController::class, 'restoreAction']);
        Route::post('restore-all', [\App\Http\Controllers\PmArchiveController::class, 'restoreAll']);
        Route::get('search', [\App\Http\Controllers\PmArchiveController::class, 'search']);
    });

    Route::prefix('system-specifications')->name('system-specifications.')->group(function () {
        Route::get('/', [PmSystemSpecificationController::class, 'index'])->name('index');
        Route::post('/', [PmSystemSpecificationController::class, 'store'])->name('store');
        Route::post('{specification}/convert', [PmSystemSpecificationController::class, 'convert'])->name('convert');
        Route::patch('{specification}', [PmSystemSpecificationController::class, 'update'])->name('update');
        Route::delete('{specification}', [PmSystemSpecificationController::class, 'destroy'])->name('destroy');
    });

    Route::prefix('operation')->name('operation.')->group(function () {
        Route::get('prompts', [PmPromptController::class, 'index'])->name('prompts.index');
        Route::post('prompts', [PmPromptController::class, 'store'])->name('prompts.store');
        Route::patch('prompts/{prompt}', [PmPromptController::class, 'update'])->name('prompts.update');
        Route::delete('prompts/{prompt}', [PmPromptController::class, 'destroy'])->name('prompts.destroy');
        Route::get('goals', [PmOperationWorkspaceController::class, 'goals'])->name('goals.index');
        Route::post('goals/reorder', [PmOperationWorkspaceController::class, 'reorderGoals'])->name('goals.reorder');
        Route::post('goals', [PmOperationWorkspaceController::class, 'storeGoal'])->name('goals.store');
        Route::patch('goals/{goal}', [PmOperationWorkspaceController::class, 'updateGoal'])->name('goals.update');
        Route::delete('goals/{goal}', [PmOperationWorkspaceController::class, 'deleteGoal'])->name('goals.destroy');
        Route::get('plans/{plan}/discovery', [PmOperationDiscoveryController::class, 'show'])->name('plans.discovery.show');
        Route::patch('plans/{plan}/discovery', [PmOperationDiscoveryController::class, 'update'])->name('plans.discovery.update');
        Route::post('plans/{plan}/discovery/share-link', [PmOperationDiscoveryController::class, 'shareLink'])->name('plans.discovery.share');
        Route::post('plans/{plan}/discovery/documents', [PmOperationDiscoveryController::class, 'uploadDocument'])->middleware('throttle:10,1')->name('plans.discovery.documents');
        Route::post('plans/{plan}/generate-ai-draft', [PmOperationDiscoveryController::class, 'generate'])->middleware('throttle:8,1')->name('plans.ai.generate');
        Route::post('plans/{plan}/apply-ai-draft', [PmOperationDiscoveryController::class, 'applyDraft'])->name('plans.ai.apply');
        Route::post('plans/{plan}/revisions/{revision}/restore', [PmOperationDiscoveryController::class, 'restoreRevision'])->name('plans.revisions.restore');
        Route::post('plans/reorder', [PmOperationWorkspaceController::class, 'reorderPlans'])->name('plans.reorder');
        Route::get('archived', [PmOperationWorkspaceController::class, 'archived'])->name('archived');
        Route::post('archive-completed', [PmOperationWorkspaceController::class, 'archiveCompletedOperations'])->name('archive-completed');
        Route::post('plans/{plan}/archive', [PmOperationWorkspaceController::class, 'archivePlan'])->name('plans.archive');
        Route::post('plans/{plan}/restore', [PmOperationWorkspaceController::class, 'restorePlan'])->name('plans.restore');
        Route::post('goals/{goal}/archive', [PmOperationWorkspaceController::class, 'archiveGoal'])->name('goals.archive');
        Route::post('goals/{goal}/restore', [PmOperationWorkspaceController::class, 'restoreGoal'])->name('goals.restore');
        Route::get('plans', [PmOperationWorkspaceController::class, 'plans'])->name('plans.index');
        Route::get('plans/{plan}/roadmap-items', [PmOperationWorkspaceController::class, 'roadmapItems'])->name('plans.roadmap-items.index');
        Route::post('plans/{plan}/roadmap-items', [PmOperationWorkspaceController::class, 'storeRoadmapItem'])->name('plans.roadmap-items.store');
        Route::post('plans/{plan}/roadmap-items/reorder', [PmRoadmapController::class, 'reorder'])->name('plans.roadmap-items.reorder');
        Route::get('roadmap-week', [PmRoadmapController::class, 'weeks'])->name('roadmap-week.index');
        Route::post('roadmap-week', [PmRoadmapController::class, 'addToWeek'])->name('roadmap-week.store');
        Route::patch('plans/{plan}/roadmap-items/{item}', [PmOperationWorkspaceController::class, 'updateRoadmapItem'])->name('plans.roadmap-items.update');
        Route::delete('plans/{plan}/roadmap-items/{item}', [PmOperationWorkspaceController::class, 'deleteRoadmapItem'])->name('plans.roadmap-items.destroy');
        Route::post('plans', [PmOperationWorkspaceController::class, 'storePlan'])->name('plans.store');
        Route::patch('plans/{plan}', [PmOperationWorkspaceController::class, 'updatePlan'])->name('plans.update');
        Route::patch('plans/{plan}/tick', [PmOperationWorkspaceController::class, 'tickPlan'])->name('plans.tick');
        Route::post('plans/{plan}/phases/{phase}/tasks', [PmOperationWorkspaceController::class, 'linkPhaseTask'])->whereNumber('phase')->name('plans.phases.tasks.store');
        Route::post('plans/{plan}/transition', [PmOperationWorkspaceController::class, 'transitionPlan'])->name('plans.transition');
        Route::post('plans/{plan}/duplicate', [PmOperationWorkspaceController::class, 'duplicatePlan'])->name('plans.duplicate');
        Route::delete('plans/{plan}', [PmOperationWorkspaceController::class, 'deletePlan'])->name('plans.destroy');
    });
    Route::get('businesses', [PmOperationsController::class, 'businesses'])->name('businesses.index');
    Route::post('businesses', [PmOperationsController::class, 'storeBusiness'])->name('businesses.store');
    Route::patch('businesses/{business}', [PmOperationsController::class, 'updateBusiness'])->name('businesses.update');
    Route::delete('businesses/{business}', [PmOperationsController::class, 'destroyBusiness'])->name('businesses.destroy');
    Route::post('businesses/{business}/projects', [PmOperationsController::class, 'attachProject'])->name('businesses.projects.store');
    Route::delete('businesses/{business}/projects/{projectId}', [PmOperationsController::class, 'removeProject'])->where('projectId', '[0-9a-fA-F]{24}')->name('businesses.projects.destroy');
    Route::get('intakes', [PmOperationsController::class, 'intakes'])->name('intakes.index');
    Route::post('intakes', [PmOperationsController::class, 'storeIntake'])->name('intakes.store');
    Route::post('intake-free', [PmOperationsController::class, 'freeHours'])->name('intakes.free');
    Route::post('intakes/{intake}/room', [PmOperationsController::class, 'intakeRoom'])->name('intakes.room');
    Route::post('intakes/{intake}/fit', [PmOperationsController::class, 'fitIntake'])->name('intakes.fit');
    Route::patch('intakes/{intake}', [PmOperationsController::class, 'updateIntake'])->name('intakes.update');
    Route::delete('intakes/{intake}', [PmOperationsController::class, 'deleteIntake'])->name('intakes.destroy');
    Route::get('employees', [PmController::class, 'employees'])->name('employees');
    Route::get('drafts', [PmDraftController::class, 'index'])->name('drafts.index');
    Route::post('drafts', [PmDraftController::class, 'store'])->name('drafts.store');
    Route::get('drafts/{draft}', [PmDraftController::class, 'show'])->name('drafts.show');
    Route::patch('drafts/{draft}', [PmDraftController::class, 'update'])->name('drafts.update');
    Route::post('drafts/{draft}/verify', [PmDraftController::class, 'verify'])->name('drafts.verify');
    Route::delete('drafts/{draft}', [PmDraftController::class, 'destroy'])->name('drafts.destroy');
    Route::post('action-items/archive-done', [PmActionItemController::class, 'archiveDone'])->name('action-items.archive-done');
    Route::post('action-items/reorder', [PmActionItemController::class, 'reorder'])->name('action-items.reorder');
    Route::get('action-items', [PmActionItemController::class, 'index'])->name('action-items.index');
    Route::post('action-items', [PmActionItemController::class, 'store'])->name('action-items.store');
    Route::patch('action-items/{item}', [PmActionItemController::class, 'update'])->name('action-items.update');
    Route::delete('action-items/{item}', [PmActionItemController::class, 'destroy'])->name('action-items.destroy');
    Route::post('action-items/{item}/follow-ups', [PmActionItemController::class, 'followUp'])->name('action-items.follow-up');
    Route::get('action-items/{item}/events', [PmActionItemController::class, 'events'])->name('action-items.events');
    Route::post('action-items/{item}/send', [PmActionItemController::class, 'send'])->name('action-items.send');
    Route::get('qa', [PmQaController::class, 'index'])->name('qa.index');
    // QA Center tab: Queue -> Testing -> Failed / Passed over site checks and Taskmandu task reviews.
    Route::prefix('qa-center')->name('qa-center.')->where(['kind' => 'issue|task', 'id' => '[0-9]+', 'check' => '[0-9]+'])->group(function () {
        Route::get('/', [PmQaCenterController::class, 'index'])->name('index');
        Route::post('apply-verdicts', [PmQaCenterController::class, 'applyVerdicts'])->name('apply-verdicts');
        Route::post('requeue-decided', [PmQaCenterController::class, 'requeueDecided'])->name('requeue-decided'); // temporary
        Route::post('projects', [PmQaCenterController::class, 'storeProject'])->name('projects.store');
        Route::post('items', [PmQaCenterController::class, 'store'])->name('items.store');
        Route::patch('items/{kind}/{id}', [PmQaCenterController::class, 'update'])->name('items.update');
        Route::delete('items/{kind}/{id}', [PmQaCenterController::class, 'destroy'])->name('items.destroy');
        Route::post('items/{kind}/{id}/checks', [PmQaCenterController::class, 'storeChecks'])->name('items.checks.store');
        Route::patch('items/{kind}/{id}/checks/{check}', [PmQaCenterController::class, 'updateCheck'])->name('items.checks.update');
        Route::delete('items/{kind}/{id}/checks/{check}', [PmQaCenterController::class, 'destroyCheck'])->name('items.checks.destroy');
        Route::post('items/{kind}/{id}/screenshots', [PmQaCenterController::class, 'storeScreenshot'])->name('items.screenshots.store');
        Route::post('items/{kind}/{id}/subtasks', [PmQaCenterController::class, 'importSubtasks'])->name('items.subtasks.import');
        // Live Taskmandu data for a task item: subtasks (the checklist) and comments, written back through the Taskmandu API.
        Route::prefix('tasks/{id}/taskmandu')->where(['subtask' => '[A-Za-z0-9]+'])->name('taskmandu.')->group(function () {
            Route::get('/', [PmQaCenterController::class, 'taskmandu'])->name('show');
            Route::patch('task', [PmQaCenterController::class, 'renameTask'])->name('task');
            Route::post('subtasks', [PmQaCenterController::class, 'addSubtask'])->name('subtasks.store');
            Route::patch('subtasks/{subtask}', [PmQaCenterController::class, 'renameSubtask'])->name('subtasks.update');
            Route::delete('subtasks/{subtask}', [PmQaCenterController::class, 'deleteSubtask'])->name('subtasks.destroy');
            Route::post('comments', [PmQaCenterController::class, 'addComment'])->name('comments.store');
        });
        Route::post('reports', [PmQaCenterController::class, 'storeReport'])->name('reports.store');
        Route::patch('reports/{report}', [PmQaCenterController::class, 'updateReport'])->name('reports.update');
        Route::delete('items/{kind}/{id}/screenshots/{screenshot}', [PmQaCenterController::class, 'destroyScreenshot'])->name('items.screenshots.destroy');
    });
    Route::post('qa/websites', [PmQaController::class, 'storeWebsite'])->name('qa.websites.store');
    Route::patch('qa/websites/{website}', [PmQaController::class, 'updateWebsite'])->name('qa.websites.update');
    Route::delete('qa/websites/{website}', [PmQaController::class, 'destroyWebsite'])->name('qa.websites.destroy');
    Route::post('qa/quick-capture/draft', [PmQaController::class, 'draftQuickCapture'])->middleware('throttle:10,1')->name('qa.quick-capture.draft');
    Route::post('qa/quick-capture/save', [PmQaController::class, 'saveQuickCapture'])->name('qa.quick-capture.save');
    Route::get('qa/reports', [PmQaController::class, 'reports'])->name('qa.reports.index');
    Route::post('qa/reports', [PmQaController::class, 'storeReport'])->name('qa.reports.store');
    Route::patch('qa/reports/{report}', [PmQaController::class, 'updateReport'])->name('qa.reports.update');
    Route::patch('qa/reports/{report}/handover', [PmQaController::class, 'handoverReport'])->name('qa.reports.handover');
    Route::get('qa/task-inbox', [PmQaController::class, 'taskInbox'])->name('qa.task-inbox');
    Route::patch('qa/task-inbox/{review}', [PmQaController::class, 'updateTaskReview'])->name('qa.task-inbox.update');
    Route::post('qa', [PmQaController::class, 'store'])->name('qa.store');
    Route::patch('qa/{issue}', [PmQaController::class, 'update'])->name('qa.update');
    Route::delete('qa/{issue}', [PmQaController::class, 'destroy'])->name('qa.destroy');
    Route::get('reports/period', [ReportController::class, 'period'])->name('reports.period');
    Route::get('reports/overview', [ReportController::class, 'overview'])->name('reports.overview');
    Route::get('reports', [ReportController::class, 'index'])->name('reports.index');
    Route::post('reports', [ReportController::class, 'store'])->name('reports.store');
    Route::post('reports/pack', [ReportController::class, 'storePack'])->name('reports.pack');
    Route::patch('reports/{report}', [ReportController::class, 'update'])->name('reports.update');
    Route::get('reports/{report}/docx', [ReportController::class, 'exportDocx'])->name('reports.docx');
    Route::delete('reports/{report}', [ReportController::class, 'destroy'])->name('reports.destroy');
    Route::post('scope', [PmController::class, 'scope'])->name('scope');
    Route::post('scope/email', [PmController::class, 'scopeEmail'])->name('scope.email');
    Route::get('minutes', [MeetingMinutesController::class, 'index'])->name('minutes.index');
    Route::post('minutes', [MeetingMinutesController::class, 'store'])->name('minutes.store');
    Route::post('minutes/draft', [MeetingMinutesController::class, 'draft'])->name('minutes.draft');
    Route::get('minutes/carry-over', [MeetingMinutesController::class, 'carryOver'])->name('minutes.carry-over');
    Route::post('minutes/activity-draft', [MeetingMinutesController::class, 'activityDraft'])->name('minutes.activity-draft');
    Route::get('minutes/{minute}', [MeetingMinutesController::class, 'show'])->name('minutes.show');
    Route::patch('minutes/{minute}', [MeetingMinutesController::class, 'update'])->name('minutes.update');
    Route::delete('minutes/{minute}', [MeetingMinutesController::class, 'destroy'])->name('minutes.destroy');
    Route::get('contacts', [EmailController::class, 'contacts'])->name('contacts.index');
    Route::put('contacts', [EmailController::class, 'saveContacts'])->name('contacts.save');
    Route::post('email', [EmailController::class, 'send'])->name('email.send');
    Route::get('git/status', [PmController::class, 'gitStatus'])->name('git.status');
    Route::post('git/fetch', [PmController::class, 'gitFetch'])->name('git.fetch');
    Route::post('git/pull', [PmController::class, 'gitPull'])->name('git.pull');
    Route::post('git/push', [PmController::class, 'gitPush'])->name('git.push');
    Route::post('git/checkout', [PmController::class, 'gitCheckout'])->name('git.checkout');
});

// Project passthrough to Taskmandu: each call fans out to the Taskmandu API and the UI
// re-fetches projects often (open, task polling every 15s), so it gets its own, higher limit.
Route::middleware(['auth', 'throttle:240,1'])->prefix('pm/api')->name('pm.')->group(function () {
Route::prefix('projects')->name('projects.')->where(['project'=>'[0-9a-fA-F]{24}','task'=>'[0-9a-fA-F]{24}','subTask'=>'[0-9a-fA-F]{24}','document'=>'[0-9a-fA-F]{24}','variable'=>'[0-9a-fA-F]{24}','member'=>'[0-9a-fA-F]{24}'])->group(function () {
    Route::get('/', [ProjectController::class, 'index'])->name('index');
    Route::post('/', [ProjectController::class, 'store'])->name('store');
    Route::get('{project}', [ProjectController::class, 'show'])->name('show');
    Route::patch('{project}', [ProjectController::class, 'update'])->name('update');
    Route::delete('{project}', [ProjectController::class, 'destroy'])->name('destroy');
    Route::post('{project}/documents', [ProjectController::class, 'addDocument'])->name('documents.store');
    Route::patch('{project}/documents/{document}', [ProjectController::class, 'updateDocument'])->name('documents.update');
    Route::delete('{project}/documents/{document}', [ProjectController::class, 'deleteDocument'])->name('documents.destroy');
    Route::post('{project}/variables', [ProjectController::class, 'addVariable'])->name('variables.store');
    Route::patch('{project}/variables/{variable}', [ProjectController::class, 'updateVariable'])->name('variables.update');
    Route::delete('{project}/variables/{variable}', [ProjectController::class, 'deleteVariable'])->name('variables.destroy');
    Route::post('{project}/tasks', [ProjectController::class, 'addTask'])->name('tasks.store');
    Route::patch('{project}/tasks/{task}', [ProjectController::class, 'updateTask'])->name('tasks.update');
    Route::delete('{project}/tasks/{task}', [ProjectController::class, 'deleteTask'])->name('tasks.destroy');
    Route::post('{project}/tasks/{task}/comments', [ProjectController::class, 'addTaskComment'])->name('tasks.comments.store');
    Route::post('{project}/tasks/{task}/subtasks', [ProjectController::class, 'addSubTask'])->name('subtasks.store');
    Route::patch('{project}/tasks/{task}/subtasks/{subTask}', [ProjectController::class, 'updateSubTask'])->name('subtasks.update');
    Route::delete('{project}/tasks/{task}/subtasks/{subTask}', [ProjectController::class, 'deleteSubTask'])->name('subtasks.destroy');
    Route::post('{project}/tasks/{task}/subtasks/{subTask}/comments', [ProjectController::class, 'addSubTaskComment'])->name('subtasks.comments.store');
    Route::get('{project}/members', [ProjectController::class, 'members'])->name('members.index');
    Route::post('{project}/members', [ProjectController::class, 'addMember'])->name('members.store');
    Route::delete('{project}/members/{member}', [ProjectController::class, 'removeMember'])->name('members.destroy');
});
});
