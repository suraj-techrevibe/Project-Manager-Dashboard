<?php

namespace App\Services\Pm\Checkin;

/** Matches free text (assignee, waiting_for, business, project) to the known people and project names. */
final class CheckinMatcher
{
    /** @var array<string, string> normalised => canonical */
    private array $people = [];
    private array $projects = [];

    /**
     * @param  array<int, string>  $people
     * @param  array<int, string>  $projects
     */
    public function __construct(array $people, array $projects)
    {
        foreach ($people as $n) {
            if (($k = self::norm($n)) !== '') {
                $this->people[$k] ??= trim($n);
            }
        }
        foreach ($projects as $n) {
            if (($k = self::norm($n)) !== '') {
                $this->projects[$k] ??= trim($n);
            }
        }
    }

    public static function norm(?string $s): string
    {
        $s = mb_strtolower(trim((string) $s));
        $s = preg_replace('/[^\p{L}\p{N}\s]+/u', ' ', $s) ?? '';

        return trim(preg_replace('/\s+/u', ' ', $s) ?? '');
    }

    public function person(?string $raw): ?string
    {
        $k = self::norm($raw);
        if ($k === '') {
            return null;
        }
        if (isset($this->people[$k])) {
            return $this->people[$k];
        }
        // "Sooraj" for "Sooraj Yadav": every word of the text is a word of exactly one person.
        $words = explode(' ', $k);
        $hits = array_keys(array_filter($this->people, fn ($c, $n) => ! array_diff($words, explode(' ', $n)), ARRAY_FILTER_USE_BOTH));
        if (count($hits) === 1) {
            return $this->people[$hits[0]];
        }
        // A small spelling slip: exactly one person within two edits.
        if (mb_strlen($k) >= 5) {
            $near = array_keys(array_filter($this->people, fn ($c, $n) => levenshtein($k, $n) <= 2, ARRAY_FILTER_USE_BOTH));
            if (count($near) === 1) {
                return $this->people[$near[0]];
            }
        }

        return null;
    }

    /** Splits "A, B" and matches each. @return array{matched: array<int,string>, unmatched: array<int,string>} */
    public function people(?string $raw): array
    {
        $matched = [];
        $unmatched = [];
        foreach (array_filter(array_map('trim', preg_split('/[,;&]|\band\b/iu', (string) $raw) ?: [])) as $part) {
            $m = $this->person($part);
            if ($m) {
                $matched[$m] = $m;
            } else {
                $unmatched[] = $part;
            }
        }

        return ['matched' => array_values($matched), 'unmatched' => $unmatched];
    }

    public function project(?string $raw): ?string
    {
        $k = self::norm($raw);
        if ($k === '') {
            return null;
        }
        if (isset($this->projects[$k])) {
            return $this->projects[$k];
        }
        // One name contains the other ("AdRemit" / "AdRemit NPR"), only when that is unambiguous.
        $hits = array_keys(array_filter($this->projects, fn ($c, $n) => min(mb_strlen($n), mb_strlen($k)) >= 4 && (str_contains($n, $k) || str_contains($k, $n)), ARRAY_FILTER_USE_BOTH));

        return count($hits) === 1 ? $this->projects[$hits[0]] : null;
    }
}
