<?php

namespace Tests\Feature;

use App\Services\Pm\TaskmanduClient;
use App\Services\Pm\TeamCalendarService;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class PmTeamCalendarLeaveTest extends TestCase
{
    public function test_leave_is_mapped_to_the_staff_employee_code_by_internal_id_or_name(): void
    {
        Cache::flush();
        $client = $this->createMock(TaskmanduClient::class);
        $client->method('configured')->willReturn(true);
        $client->method('paginate')->willReturnCallback(fn (string $p) => match ($p) {
            '/leaves' => [['_id' => 'L1', 'employeeId' => 'mongo-1', 'employeeName' => 'Sooraj Yadav', 'leaveType' => 'Annual leave', 'startDate' => '2026-12-07', 'endDate' => '2026-12-07', 'status' => 'Approved']],
            '/employees' => [
                ['_id' => 'mongo-1', 'employeeId' => 'EMP1', 'firstName' => 'Sooraj', 'lastName' => 'Yadav'],
                ['_id' => 'mongo-2', 'employeeId' => 'EMP2', 'firstName' => 'Barsha', 'lastName' => 'Karki'],
            ],
            default => [],
        });
        $client->method('get')->willReturn(['data' => [
            ['id' => 'leave-L2', 'source' => 'LEAVE', 'title' => 'Barsha Karki · Sick leave', 'startDateAd' => '2026-12-06', 'endDateAd' => '2026-12-06'],
        ]]);

        $out = (new TeamCalendarService($client))->range('2026-12-06', '2026-12-12', true);
        $byName = collect($out['leaves'])->keyBy('name');

        $this->assertSame('EMP1', $byName['Sooraj Yadav']['employee_id']);
        $this->assertSame('EMP2', $byName['Barsha Karki']['employee_id']);
    }
}
