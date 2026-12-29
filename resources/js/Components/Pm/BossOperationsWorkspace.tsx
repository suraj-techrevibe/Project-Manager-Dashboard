import StrategicRoadmapWorkspace from './Operations/StrategicRoadmapWorkspace';
import SystemPlanningWorkspace from './Operations/SystemPlanningWorkspace';

/**
 * Strategic roadmap and independent system planning.
 * Delivery tasks, weekly capacity planning and QA remain in their existing workspaces.
 */
export default function BossOperationsWorkspace() {
  return <div className="space-y-6">
    <StrategicRoadmapWorkspace />
    <SystemPlanningWorkspace />
  </div>;
}
