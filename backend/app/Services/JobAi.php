<?php

namespace App\Services;

use App\Models\JobPosting;

/** Claude calls for the AI Job Finder: analyse a posting, check fit with the profile, compare with a resume. */
class JobAi extends ClaudeService
{
    /** Structure the posting into the job-details sections. Only what the posting says. */
    public function analyze(JobPosting $job): array
    {
        return $this->ask(
            system: <<<'TXT'
                You read a job posting and organise it for a job seeker.
                Use only what the posting says. When it doesn't state something, use null or an empty list; never guess salaries, deadlines or requirements.
                Lists hold short items in the posting's own terms. required_qualifications are must-haves; preferred_qualifications are nice-to-haves ("bonus", "preferred", "plus").
                technical_skills are the specific technologies, languages and tools the posting names.
                experience_level is your reading of the level the posting asks for, from its requirements (years, scope): one of entry, junior, mid, senior, lead, or null.
                red_flags are concrete concerns a careful applicant would want to check (e.g. unpaid trial work, vague pay, unrealistic requirements); empty if none.
                TXT,
            content: [['type' => 'text', 'text' => $this->posting($job)."\n\nOrganise this posting."]],
            schema: self::object([
                'summary' => self::STR,
                'company_overview' => self::NSTR,
                'responsibilities' => self::STRS,
                'required_qualifications' => self::STRS,
                'preferred_qualifications' => self::STRS,
                'technical_skills' => self::STRS,
                'salary_and_benefits' => self::NSTR,
                'work_arrangement' => self::NSTR,
                'application_deadline' => self::NSTR,
                'experience_level' => self::NSTR, // entry | junior | mid | senior | lead (see prompt)
                'red_flags' => self::STRS,
            ]),
            effort: 'low',
        );
    }

    /** How well the job fits the candidate's Professional Profile, including their preferences. */
    public function compatibility(JobPosting $job, array $profile): array
    {
        return $this->ask(
            system: <<<'TXT'
                You judge how well a job fits a job seeker, from their professional profile. Be honest and specific; do not flatter.
                Base every point on the profile and the posting; never assume skills or experience the profile doesn't show.
                score is 0-100 for overall fit (qualifications matter most; location and salary adjust it).
                verdict is one sentence on the overall fit.
                skills: each skill or tool the posting asks for, marked matched (the profile shows it), partial (something close) or missing.
                breakdown: one entry for each area (skills, experience, education, years, responsibilities, location, salary): strong, partial, weak, or unknown when the posting or profile doesn't say; note is one short sentence.
                strengths are why the job suits them; concerns are why it may not; missing_qualifications are requirements the profile doesn't show; skills_to_improve are the few skills most worth building for this job.
                advice: apply (good fit), apply_with_changes (fit, but the resume should stress or add true things first), or skip (poor fit); recommendation explains it in one or two sentences.
                TXT,
            content: [['type' => 'text', 'text' => "<professional_profile>\n".json_encode($profile, JSON_PRETTY_PRINT)."\n</professional_profile>\n\n".$this->posting($job)."\n\nHow well does this job fit me?"]],
            schema: self::object([
                'score' => ['type' => 'integer'],
                'verdict' => self::STR,
                'skills' => ['type' => 'array', 'items' => self::object([
                    'skill' => self::STR,
                    'status' => ['type' => 'string', 'enum' => ['matched', 'partial', 'missing']],
                ])],
                'breakdown' => ['type' => 'array', 'items' => self::object([
                    'area' => ['type' => 'string', 'enum' => ['skills', 'experience', 'education', 'years', 'responsibilities', 'location', 'salary']],
                    'fit' => ['type' => 'string', 'enum' => ['strong', 'partial', 'weak', 'unknown']],
                    'note' => self::STR,
                ])],
                'strengths' => self::STRS,
                'concerns' => self::STRS,
                'missing_qualifications' => self::STRS,
                'skills_to_improve' => self::STRS,
                'advice' => ['type' => 'string', 'enum' => ['apply', 'apply_with_changes', 'skip']],
                'recommendation' => self::STR,
            ]),
        );
    }

    /** Requirement-by-requirement check against one resume version. */
    public function compareResume(JobPosting $job, array $resume): array
    {
        return $this->ask(
            system: <<<'TXT'
                You compare a resume with a job posting, requirement by requirement.
                For each requirement in the posting, mark it met, partial or missing, and quote or name the resume evidence (null when missing). Never count something the resume doesn't show.
                coverage is the percentage of requirements met (partial counts half).
                missing_keywords are terms from the posting the resume lacks; suggestions say how to present real experience better, never to add experience the candidate may not have.
                TXT,
            content: [['type' => 'text', 'text' => "<resume>\n".json_encode($resume, JSON_PRETTY_PRINT)."\n</resume>\n\n".$this->posting($job)."\n\nCompare my resume with this job."]],
            schema: self::object([
                'coverage' => ['type' => 'integer'],
                'summary' => self::STR,
                'requirements' => ['type' => 'array', 'items' => self::object([
                    'requirement' => self::STR,
                    'status' => ['type' => 'string', 'enum' => ['met', 'partial', 'missing']],
                    'evidence' => self::NSTR,
                ])],
                'missing_keywords' => self::STRS,
                'suggestions' => self::STRS,
            ]),
        );
    }

    /** A cover letter for this job posting from one resume version (AI Job Finder), in the user's saved style. */
    public function coverLetter(JobPosting $job, array $resume): array
    {
        $w = AiSettings::for()['writing'];

        return $this->letter($this->posting($job), $resume, $w['letter_tone'], $w['letter_length']);
    }

    /**
     * A cover letter for any job (Cover Letters page, AI Job Finder). $job: the posting as text. Only facts the
     * resume shows. $tone: formal | warm | direct; $length: short | standard | long; $instruction: the user's change.
     */
    public function letter(string $job, array $resume, string $tone, string $length, ?string $instruction = null): array
    {
        $tones = ['formal' => 'formal and respectful', 'warm' => 'warm, friendly but professional', 'direct' => 'direct and confident, no filler'];
        $words = ['short' => 'about 150-200 words', 'standard' => 'about 250-300 words', 'long' => 'about 350-400 words'];

        return $this->ask(
            system: <<<TXT
                You write a cover letter for a job seeker in the Philippines, for the job given. It must fit on one page.
                Tone: {$tones[$tone]}. Length: {$words[$length]}.
                Use only facts from the resume: never invent experience, numbers, skills, employers or dates. The letter must be ready to send: never write placeholders or square brackets. If the company isn't named, write to "the hiring team".
                Open with the role, show two or three real, relevant points from the resume, close with availability for an interview. Sign with the resume's name, phone and email.
                add_if_true lists facts that would strengthen the letter but the resume doesn't show (the candidate adds them only if they're true).
                TXT,
            content: [['type' => 'text', 'text' => "<resume>\n".json_encode($resume, JSON_PRETTY_PRINT)."\n</resume>\n\n{$job}"
                .($instruction ? "\n\n<my_instruction>\n{$instruction}\n</my_instruction>" : '')."\n\nWrite my cover letter for this job."]],
            schema: self::object([
                'letter' => self::STR,
                'add_if_true' => self::STRS,
            ]),
            effort: 'low',
        );
    }

    private function posting(JobPosting $job): string
    {
        $facts = array_filter([
            'Title' => $job->title, 'Company' => $job->company, 'Location' => $job->location,
            'Work setup' => $job->work_setup, 'Employment type' => $job->employment_type,
            'Salary' => $job->salary_text, 'Deadline' => $job->deadline?->toDateString(),
        ]);
        $head = collect($facts)->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n");

        return "<job_posting>\n{$head}\n\n{$job->description}\n</job_posting>";
    }
}
