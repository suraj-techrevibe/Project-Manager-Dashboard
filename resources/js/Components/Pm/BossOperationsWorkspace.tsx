import SystemPlanningWorkspace from './Operations/SystemPlanningWorkspace';

/**
 * Independent planning workspace.
 *
 * Legacy goal/plan records and APIs remain available for historical compatibility,
 * but this screen does not load or render them. New planning data is stored in
 * pm_system_specifications and is intentionally separate from delivery tracking.
 */
export default function BossOperationsWorkspace() {
  return <SystemPlanningWorkspace />;
}
