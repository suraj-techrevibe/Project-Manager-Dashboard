<?php

namespace Tests\Unit\Checkin;

use App\Services\Pm\Checkin\CheckinMatcher;
use PHPUnit\Framework\TestCase;

class CheckinMatcherTest extends TestCase
{
    private function m(): CheckinMatcher
    {
        return new CheckinMatcher(['Sooraj Yadav', 'Ashim Rai', 'Ashim Karki'], ['AdRemit', 'Tech Revibe Website']);
    }

    public function test_case_spacing_and_punctuation_are_ignored(): void
    {
        $this->assertSame('Sooraj Yadav', $this->m()->person('  sooraj   YADAV '));
        $this->assertSame('Sooraj Yadav', $this->m()->person('Sooraj, Yadav.'));
        $this->assertSame('AdRemit', $this->m()->project('adremit '));
    }

    public function test_first_name_matches_only_when_unique(): void
    {
        $this->assertSame('Sooraj Yadav', $this->m()->person('Sooraj'));
        $this->assertNull($this->m()->person('Ashim'));
    }

    public function test_small_spelling_slip_matches_one_person(): void
    {
        $this->assertSame('Sooraj Yadav', $this->m()->person('Suraj Yadav'));
    }

    public function test_no_match_returns_null(): void
    {
        $this->assertNull($this->m()->person('Priya Sharma'));
        $this->assertNull($this->m()->project('Unknown Client'));
        $this->assertNull($this->m()->person(''));
        $this->assertNull($this->m()->project(null));
    }

    public function test_comma_list_splits_into_matched_and_unmatched(): void
    {
        $r = $this->m()->people('Sooraj Yadav, Ashim Rai, Stranger');
        $this->assertSame(['Sooraj Yadav', 'Ashim Rai'], $r['matched']);
        $this->assertSame(['Stranger'], $r['unmatched']);
    }

    public function test_project_containment_when_unambiguous(): void
    {
        $this->assertSame('Tech Revibe Website', $this->m()->project('Tech Revibe Website redesign'));
        $this->assertSame('AdRemit', $this->m()->project('AdRemit NPR'));
    }
}
