<?php

namespace App\Services;

/** Analytics: career insights from the user's own job-search numbers. */
class CareerAi extends ClaudeService
{
    /** $stats: the numbers the Analytics page shows (applications, responses, interviews, job matches). */
    public function insights(array $stats): array
    {
        return $this->ask(
            system: <<<'TXT'
                You are a career coach for a job seeker in the Philippines (any profession). From their job-search numbers, write insights they can act on.
                Use only the numbers given: name the positions, platforms or skills and quote the numbers (e.g. "3 of 5 Front-End Developer applications got a reply"). Never invent data, trends or reasons the numbers don't show.
                When a group is small (fewer than 3 applications), say the numbers are too few to be sure. A "response" is any reply beyond the application being received (under review, assessment, interview, offer, rejection).
                summary: two or three plain sentences on how the search is going.
                insights: 3-5 findings, each with a short title and a one- or two-sentence detail (what works best, what doesn't, which skills show up in good matches, which are missing most often).
                next_steps: 3-4 concrete things to do next.
                TXT,
            content: [['type' => 'text', 'text' => "<my_numbers>\n".json_encode($stats, JSON_PRETTY_PRINT)."\n</my_numbers>\n\nWhat do my numbers say?"]],
            schema: self::object([
                'summary' => self::STR,
                'insights' => ['type' => 'array', 'items' => self::object(['title' => self::STR, 'detail' => self::STR])],
                'next_steps' => self::STRS,
            ]),
            effort: 'low',
        );
    }
}
