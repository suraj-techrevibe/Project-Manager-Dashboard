<?php

namespace Tests\Unit;

use App\Support\PmAssignedBy;
use Illuminate\Http\Request;
use PHPUnit\Framework\TestCase;

class PmAssignedByTest extends TestCase
{
    public function test_uses_the_picked_name_else_the_fallback(): void
    {
        $r = Request::create('/x');
        $r->headers->set('X-Pm-Assigned-By', rawurlencode('Sooraj  Yadav'));
        $this->assertSame('Sooraj Yadav', PmAssignedBy::name($r, 'PM'));
        $this->assertSame('PM', PmAssignedBy::name(Request::create('/x'), 'PM'));
    }
}
