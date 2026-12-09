<?php

namespace App\Services\Pm;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Who is away, and which days the company is closed, read from Taskmandu's leave and calendar.
 * Read-only: nothing here changes Taskmandu. Cached for five minutes per window.
 */
class TeamCalendarService
{
    private const LEAVE_STATUSES = ['Approved', 'Pending', 'Pending Manager Approval', 'Pending HR Approval'];

    public function __construct(private TaskmanduClient $client) {}

    /**
     * @return array{from: string, to: string, leaves: array<int, array>, days_off: array<int, array>, events: array<int, array>, notes: array<int, string>}
     */
    public function range(string $from, string $to, bool $fresh = false): array
    {
        $key = "pm.team_calendar.{$from}.{$to}";
        if ($fresh) {
            Cache::forget($key);
        }
        if (! $this->client->configured()) {
            return ['from' => $from, 'to' => $to, 'leaves' => [], 'days_off' => [], 'events' => [], 'notes' => ['Taskmandu is not connected.']];
        }

        return Cache::remember($key, 300, fn () => $this->load($from, $to));
    }

    /** Leave days per person (Taskmandu employee id) inside a window, Saturday excluded (the team works Sunday to Friday). */
    public function leaveDaysByPerson(string $from, string $to): array
    {
        $out = [];
        try {
            $data = $this->range($from, $to);
        } catch (Throwable $e) {
            report($e);

            return [];
        }
        foreach ($data['leaves'] as $l) {
            if ($l['status'] !== 'Approved' || $l['employee_id'] === '') {
                continue;
            }
            $a = max($l['start'], $from);
            $b = min($l['end'], $to);
            for ($d = CarbonImmutable::parse($a); $d->lte(CarbonImmutable::parse($b)); $d = $d->addDay()) {
                if ($d->dayOfWeek !== 6) {
                    $out[$l['employee_id']][$d->toDateString()] = true;
                }
            }
        }

        return array_map(fn ($days) => count($days), $out);
    }

    private function load(string $from, string $to): array
    {
        $notes = [];
        $leaves = [];
        try {
            foreach ($this->client->paginate('/leaves', ['from' => $from, 'to' => $to]) as $l) {
                if (! is_array($l) || ! in_array((string) ($l['status'] ?? ''), self::LEAVE_STATUSES, true)) {
                    continue;
                }
                $leaves[] = [
                    'id' => (string) ($l['_id'] ?? ''),
                    'employee_id' => (string) ($l['employeeId'] ?? ''),
                    'name' => trim((string) ($l['employeeName'] ?? '')),
                    'type' => (string) ($l['leaveType'] ?? 'Leave'),
                    'start' => substr((string) ($l['startDate'] ?? ''), 0, 10),
                    'end' => substr((string) ($l['endDate'] ?? ''), 0, 10),
                    'status' => (string) $l['status'] === 'Approved' ? 'Approved' : 'Pending',
                    'reason' => trim((string) ($l['reason'] ?? '')),
                ];
            }
        } catch (Throwable $e) {
            report($e);
            $notes[] = 'Could not read leave requests from Taskmandu: '.$e->getMessage();
        }

        $daysOff = [];
        $events = [];
        try {
            $res = $this->client->get('/calendar/events', ['from' => $from, 'to' => $to]);
            foreach ($res['data'] ?? [] as $e) {
                if (! is_array($e)) {
                    continue;
                }
                $src = (string) ($e['source'] ?? '');
                if ($src === 'LEAVE') {
                    // /leaves only returns what this login may see; the company calendar lists every approved leave (name only).
                    $id = (string) ($e['id'] ?? '');
                    [$name, $type] = array_pad(explode(' · ', (string) ($e['title'] ?? ''), 2), 2, 'Leave');
                    $name = trim($name);
                    $start = substr((string) ($e['startDateAd'] ?? ''), 0, 10);
                    $end = substr((string) ($e['endDateAd'] ?? $e['startDateAd'] ?? ''), 0, 10);
                    $dup = false;
                    foreach ($leaves as $l) {
                        if (($id !== '' && str_contains($id, $l['id']) && $l['id'] !== '') || (strcasecmp($l['name'], $name) === 0 && $l['start'] === $start && $l['end'] === $end)) {
                            $dup = true;
                            break;
                        }
                    }
                    if (! $dup && $name !== '' && $start !== '') {
                        $leaves[] = ['id' => $id, 'employee_id' => $this->employeeIdByName($name), 'name' => $name, 'type' => trim($type), 'start' => $start, 'end' => $end, 'status' => 'Approved', 'reason' => ''];
                    }

                    continue;
                }
                if ($src === 'HOLIDAY') {
                    $daysOff[] = ['title' => (string) ($e['title'] ?? 'Holiday'), 'start' => (string) $e['startDateAd'], 'end' => (string) ($e['endDateAd'] ?? $e['startDateAd']), 'office_closed' => (bool) ($e['isOfficeClosed'] ?? true)];
                } elseif ($src === 'COMPANY_EVENT') {
                    $events[] = ['title' => (string) ($e['title'] ?? 'Event'), 'start' => (string) $e['startDateAd'], 'end' => (string) ($e['endDateAd'] ?? $e['startDateAd']), 'category' => (string) ($e['category'] ?? '')];
                }
            }
        } catch (Throwable $e) {
            report($e);
            $notes[] = 'Could not read the company calendar from Taskmandu: '.$e->getMessage();
        }

        usort($leaves, fn ($a, $b) => [$a['start'], $a['name']] <=> [$b['start'], $b['name']]);

        return ['from' => $from, 'to' => $to, 'leaves' => $leaves, 'days_off' => $daysOff, 'events' => $events, 'notes' => $notes];
    }

    private ?array $names = null;

    private function employeeIdByName(string $name): string
    {
        if ($this->names === null) {
            $this->names = [];
            try {
                foreach ($this->client->paginate('/employees') as $e) {
                    $n = mb_strtolower(trim(($e['firstName'] ?? '').' '.($e['lastName'] ?? '')));
                    if ($n !== '' && ! empty($e['employeeId'])) {
                        $this->names[$n] = (string) $e['employeeId'];
                    }
                }
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $this->names[mb_strtolower($name)] ?? '';
    }
}
