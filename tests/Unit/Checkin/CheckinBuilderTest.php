<?php

namespace Tests\Unit\Checkin;

use App\Services\Pm\Checkin\CheckinBuilder;
use PHPUnit\Framework\TestCase;

class CheckinBuilderTest extends TestCase
{
    private function item(string $id, array $o = []): array
    {
        return $o + ['source' => 'task', 'source_id' => $id, 'title' => 'T'.$id, 'people' => ['Sooraj Yadav'], 'project' => 'AdRemit', 'due' => null, 'since' => null, 'facts' => [], 'hint' => 'other'];
    }

    private function build(array $raw, array $workload = [], array $counts = []): array
    {
        return CheckinBuilder::build($raw, ['Sooraj Yadav', 'Ashim Rai'], ['AdRemit', 'Beta'], $workload, $counts);
    }

    public function test_unmatched_items_go_to_unlinked_and_are_counted(): void
    {
        $r = $this->build([
            $this->item('1'),
            $this->item('2', ['people' => ['Nobody Known'], 'project' => 'Ghost']),
            $this->item('3', ['people' => [], 'project' => null]),
        ]);
        $this->assertSame(2, $r['unlinked']['count']);
        $this->assertSame('Nobody Known', $r['unlinked']['items'][0]['person_raw'] ?? $r['unlinked']['items'][1]['person_raw']);
    }

    public function test_item_with_only_a_project_still_shows_by_project(): void
    {
        $r = $this->build([$this->item('1', ['people' => [], 'facts' => ['unassigned' => true]])]);
        $this->assertSame(0, $r['unlinked']['count']);
        $this->assertCount(0, $r['team']);
        $this->assertSame('AdRemit', $r['projects'][0]['name']);
        $this->assertSame(1, $r['projects'][0]['snapshot']['unassigned']);
    }

    public function test_people_and_projects_are_sorted_by_total_risk(): void
    {
        $r = $this->build([
            $this->item('1', ['people' => ['Ashim Rai'], 'project' => 'Beta', 'facts' => ['blocked' => true, 'due_in_days' => 1]]),
            $this->item('2', ['facts' => ['blocked' => true, 'overdue_days' => 4]]),
            $this->item('3', ['facts' => ['qa_failed' => true, 'blocked' => true]]),
        ]);
        $this->assertSame(['Sooraj Yadav', 'Ashim Rai'], array_column($r['team'], 'name'));
        $this->assertSame(['AdRemit', 'Beta'], array_column($r['projects'], 'name'));
        $this->assertSame(14.0, $r['team'][0]['weight']);
        $this->assertSame('High', $r['team'][0]['level']);
        $this->assertSame('Medium', $r['team'][1]['level']);
    }

    public function test_items_sorted_by_weight_then_oldest(): void
    {
        $r = $this->build([
            $this->item('a', ['facts' => ['blocked' => true], 'since' => '2026-12-05']),
            $this->item('b', ['facts' => ['blocked' => true], 'since' => '2026-12-01']),
            $this->item('c', ['facts' => ['blocked' => true, 'qa_failed' => true]]),
        ]);
        $this->assertSame(['c', 'b', 'a'], array_column($r['team'][0]['risky'], 'source_id'));
    }

    public function test_risky_in_progress_waiting_and_other_groups(): void
    {
        $r = $this->build([
            $this->item('1', ['facts' => ['blocked' => true]]),
            $this->item('2', ['hint' => 'in_progress']),
            $this->item('3', ['hint' => 'waiting', 'facts' => ['waiting_days' => 4]]),
            $this->item('4'),
        ]);
        $t = $r['team'][0];
        $this->assertCount(1, $t['risky']);
        $this->assertCount(1, $t['in_progress']);
        $this->assertCount(1, $t['waiting']);
        $this->assertSame(1, $t['other_count']);
    }

    public function test_over_capacity_adds_points_to_the_person_only(): void
    {
        $r = $this->build([$this->item('1')], ['Sooraj Yadav' => ['open' => 5, 'week_hours' => 50, 'capacity' => 38]]);
        $this->assertSame(5.0, $r['team'][0]['weight']); // 12h over: 3 + 2
        $this->assertSame(12.0, $r['team'][0]['snapshot']['over_hours']);
        $this->assertSame('over_capacity', $r['team'][0]['reasons'][0]['code']);
        $this->assertSame(0.0, $r['projects'][0]['weight']);
    }

    public function test_involved_lists_link_people_and_projects(): void
    {
        $r = $this->build([
            $this->item('1', ['facts' => ['blocked' => true]]),
            $this->item('2', ['people' => ['Ashim Rai']]),
        ]);
        $this->assertSame('Sooraj Yadav', $r['projects'][0]['involved'][0]['name']);
        $this->assertSame(1, $r['projects'][0]['involved'][0]['risky']);
        $this->assertSame('AdRemit', $r['team'][0]['involved'][0]['name']);
    }

    public function test_one_item_shared_by_two_people_appears_on_both(): void
    {
        $r = $this->build([$this->item('1', ['people' => ['Sooraj Yadav, Ashim Rai'], 'facts' => ['blocked' => true]])]);
        $this->assertCount(2, $r['team']);
        $this->assertSame(3.0, $r['projects'][0]['weight']);
    }

    public function test_project_snapshot_uses_counts(): void
    {
        $r = $this->build([$this->item('1')], [], ['AdRemit' => ['open' => 4, 'done' => 6, 'total' => 10]]);
        $this->assertSame(6, $r['projects'][0]['snapshot']['done']);
        $this->assertSame(10, $r['projects'][0]['snapshot']['total']);
    }

    public function test_qa_hint_items_get_their_own_group_unless_they_failed_qa(): void
    {
        $r = $this->build([
            $this->item('1', ['hint' => 'qa']),
            $this->item('2', ['hint' => 'qa', 'facts' => ['qa_failed' => true]]),
        ]);
        $this->assertSame(['1'], array_column($r['team'][0]['qa'], 'source_id'));
        $this->assertSame(['2'], array_column($r['team'][0]['risky'], 'source_id'));
    }
}
