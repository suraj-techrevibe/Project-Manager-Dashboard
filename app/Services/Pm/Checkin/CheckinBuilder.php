<?php

namespace App\Services\Pm\Checkin;

/**
 * Pure logic: raw items in, the Check-in payload out. No database, so it is fully unit tested.
 *
 * A raw item is: source, source_id, title, people (raw names), project (raw text or null), due (Y-m-d or null),
 * since (Y-m-d, used for "oldest first"), facts (see CheckinRules::reasons), hint (in_progress|waiting|other),
 * nudged_at, followed_up_at, url, detail.
 */
final class CheckinBuilder
{
    private const OTHER_CAP = 500;

    /**
     * @param  array<int, array<string, mixed>>  $raw
     * @param  array<int, string>  $people  every known person name
     * @param  array<int, string>  $projects  every known project / business name
     * @param  array<string, array<string, mixed>>  $workload  by person name: open, overdue, blocked, no_estimate, week_hours, capacity
     * @param  array<string, array{open: int, done: int, total: int}>  $projectCounts  by project name
     */
    public static function build(array $raw, array $people, array $projects, array $workload = [], array $projectCounts = []): array
    {
        $m = new CheckinMatcher($people, $projects);
        $items = [];
        $unlinked = [];

        foreach ($raw as $r) {
            $reasons = CheckinRules::reasons($r['facts'] ?? []);
            $weight = round(array_sum(array_column($reasons, 'weight')), 2);
            $matchedPeople = [];
            $unmatchedPeople = [];
            foreach ((array) ($r['people'] ?? []) as $name) {
                $x = $m->people($name);
                $matchedPeople = array_merge($matchedPeople, $x['matched']);
                $unmatchedPeople = array_merge($unmatchedPeople, $x['unmatched']);
            }
            $matchedPeople = array_values(array_unique($matchedPeople));
            $project = $m->project($r['project'] ?? null);

            $item = [
                'key' => $r['source'].':'.$r['source_id'],
                'source' => $r['source'],
                'source_id' => (string) $r['source_id'],
                'title' => (string) $r['title'],
                'person' => $matchedPeople[0] ?? null,
                'people' => $matchedPeople,
                'project' => $project,
                'due' => $r['due'] ?? null,
                'since' => $r['since'] ?? null,
                'reasons' => $reasons,
                'weight' => $weight,
                'status' => ($r['hint'] ?? 'other') === 'qa' && empty($r['facts']['qa_failed']) ? 'qa' : ($weight >= CheckinRules::RISKY_MIN ? 'risky' : ($r['hint'] ?? 'other')),
                'nudged_at' => $r['nudged_at'] ?? null,
                'followed_up_at' => $r['followed_up_at'] ?? null,
                'url' => $r['url'] ?? null,
                'detail' => $r['detail'] ?? null,
                'task_ref' => $r['task_ref'] ?? null,
            ];
            $items[] = $item;

            if (! $matchedPeople && ! $project) {
                $unlinked[] = $item + [
                    'person_raw' => implode(', ', array_filter(array_map('trim', (array) ($r['people'] ?? [])))) ?: null,
                    'project_raw' => trim((string) ($r['project'] ?? '')) ?: null,
                ];
            }
        }

        $byPerson = [];
        $byProject = [];
        foreach ($items as $i) {
            foreach ($i['people'] as $p) {
                $byPerson[$p][] = $i;
            }
            if ($i['project']) {
                $byProject[$i['project']][] = $i;
            }
        }
        foreach ($workload as $name => $w) {
            if (($w['open'] ?? 0) > 0) {
                $byPerson[$name] ??= [];
            }
        }

        $teamCards = [];
        foreach ($byPerson as $name => $list) {
            $w = $workload[$name] ?? [];
            $over = max(0.0, (float) ($w['week_hours'] ?? 0) - (float) ($w['capacity'] ?? 0));
            $over = ($w['capacity'] ?? 0) > 0 ? $over : 0.0;
            $capW = CheckinRules::capacityWeight($over);
            $total = round(array_sum(array_column($list, 'weight')) + $capW, 2);
            $groups = self::groups($list);
            $teamCards[] = [
                'name' => $name,
                'level' => CheckinRules::level($total, 'team'),
                'weight' => $total,
                'reasons' => self::summary($list, $capW > 0 ? [['code' => 'over_capacity', 'label' => CheckinRules::LABELS['over_capacity'], 'count' => 1]] : []),
                'snapshot' => [
                    'open' => (int) ($w['open'] ?? 0),
                    // The same counts as the lists below (clicking a tile filters to exactly these items).
                    'overdue' => self::count($list, 'overdue'),
                    'blocked' => self::count($list, 'blocked'),
                    'in_qa' => count(array_filter($list, fn ($i) => $i['status'] === 'qa' && in_array($i['source'], ['task', 'subtask'], true))),
                    'due_soon' => self::count($list, 'due_soon'),
                    'no_estimate' => self::count($list, 'no_estimate'),
                    'week_hours' => round((float) ($w['week_hours'] ?? 0), 1),
                    'capacity' => round((float) ($w['capacity'] ?? 0), 1),
                    'over_hours' => round($over, 1),
                    'leave_days' => round((float) ($w['leave_hours'] ?? 0) / max(1.0, CheckinRules::LEAVE_HOURS_PER_DAY), 1),
                ],
                'over_capacity' => $over > 0 ? ['hours' => round($over, 1), 'weight' => $capW] : null,
                'involved' => self::involved($list, 'project'),
            ] + $groups;
        }

        $projectCards = [];
        foreach ($byProject as $name => $list) {
            $total = round(array_sum(array_column($list, 'weight')), 2);
            $c = $projectCounts[$name] ?? ['open' => 0, 'done' => 0, 'total' => 0];
            $projectCards[] = [
                'name' => $name,
                'level' => CheckinRules::level($total, 'project'),
                'weight' => $total,
                'reasons' => self::summary($list),
                'snapshot' => [
                    'open' => (int) $c['open'],
                    'done' => (int) $c['done'],
                    'total' => (int) $c['total'],
                    'overdue' => self::count($list, 'overdue'),
                    'blocked' => self::count($list, 'blocked'),
                    'due_soon' => self::count($list, 'due_soon'),
                    'unassigned' => self::count($list, 'unassigned'),
                ],
                'involved' => self::involved($list, 'people'),
            ] + self::groups($list);
        }

        usort($teamCards, fn ($a, $b) => [$b['weight'], $a['name']] <=> [$a['weight'], $b['name']]);
        usort($projectCards, fn ($a, $b) => [$b['weight'], $a['name']] <=> [$a['weight'], $b['name']]);

        return ['team' => $teamCards, 'projects' => $projectCards, 'unlinked' => ['count' => count($unlinked), 'items' => self::sorted($unlinked)]];
    }

    /** Highest weight first, then oldest first (earliest since/due), then title. */
    public static function sorted(array $list): array
    {
        usort($list, fn ($a, $b) => [$b['weight'], $a['since'] ?? '9999-12-31', $a['title']] <=> [$a['weight'], $b['since'] ?? '9999-12-31', $b['title']]);

        return $list;
    }

    private static function groups(array $list): array
    {
        $list = self::sorted($list);
        $by = fn (string $s) => array_values(array_filter($list, fn ($i) => $i['status'] === $s));
        $other = $by('other');

        return [
            'risky' => $by('risky'),
            'in_progress' => $by('in_progress'),
            'qa' => $by('qa'),
            'waiting' => $by('waiting'),
            'other_count' => count($other),
            'other' => array_slice($other, 0, self::OTHER_CAP),
        ];
    }

    private static function count(array $list, string $code): int
    {
        return count(array_filter($list, fn ($i) => in_array($code, array_column($i['reasons'], 'code'), true)));
    }

    /** @return array<int, array{code: string, label: string, count: int}> biggest first */
    private static function summary(array $list, array $extra = []): array
    {
        $n = [];
        foreach ($list as $i) {
            foreach ($i['reasons'] as $r) {
                $n[$r['code']] = ($n[$r['code']] ?? 0) + 1;
            }
        }
        $out = [];
        foreach ($n as $code => $count) {
            if ($code === 'no_estimate' || $code === 'due_soon' || CheckinRules::WEIGHTS[$code] >= CheckinRules::RISKY_MIN) {
                $out[] = ['code' => $code, 'label' => CheckinRules::LABELS[$code], 'count' => $count];
            }
        }
        $out = array_merge($extra, $out);
        usort($out, fn ($a, $b) => [CheckinRules::WEIGHTS[$b['code']] ?? CheckinRules::CAPACITY_BASE, $b['count']] <=> [CheckinRules::WEIGHTS[$a['code']] ?? CheckinRules::CAPACITY_BASE, $a['count']]);

        return $out;
    }

    /** People (or projects) that share these items, with how many are risky, riskiest first. */
    private static function involved(array $list, string $by): array
    {
        $n = [];
        foreach ($list as $i) {
            foreach ($by === 'people' ? $i['people'] : array_filter([$i['project']]) as $name) {
                $n[$name]['name'] = $name;
                $n[$name]['total'] = ($n[$name]['total'] ?? 0) + 1;
                $n[$name]['risky'] = ($n[$name]['risky'] ?? 0) + ($i['status'] === 'risky' ? 1 : 0);
            }
        }
        usort($n, fn ($a, $b) => [$b['risky'], $b['total'], $a['name']] <=> [$a['risky'], $a['total'], $b['name']]);

        return array_values($n);
    }
}
