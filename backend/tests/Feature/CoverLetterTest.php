<?php

namespace Tests\Feature;

use App\Models\Application;
use App\Models\CoverLetter;
use App\Models\JobPosting;
use App\Models\UserJob;
use App\Services\JobAi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CoverLetterTest extends TestCase
{
    use RefreshDatabase;

    public function test_write_for_an_application_edit_and_rewrite(): void
    {
        $app = Application::create(['company' => 'Acme', 'position' => 'Designer', 'job_description' => 'Figma', 'status' => 'submitted', 'method' => 'email', 'source' => 'manual']);
        $ai = $this->mock(JobAi::class);
        $ai->shouldReceive('letter')->once()
            ->withArgs(fn ($job, $resume, $tone, $length) => str_contains($job, 'Title: Designer') && str_contains($job, 'Figma') && $tone === 'formal' && $length === 'short')
            ->andReturn(['letter' => 'Dear Acme team', 'add_if_true' => ['Portfolio link']]);

        $id = $this->postJson('/api/cover-letters', ['application_id' => $app->id, 'tone' => 'formal', 'length' => 'short', 'paper' => 'letter'])
            ->assertCreated()->assertJsonPath('company', 'Acme')->assertJsonPath('body', 'Dear Acme team')->assertJsonPath('application.id', $app->id)
            ->json('id');
        $this->assertSame('Dear Acme team', $app->fresh()->cover_letter); // the application gets it
        $this->assertSame('Cover letter written', $app->events()->sole()->title);

        $this->putJson("/api/cover-letters/{$id}", ['body' => 'Dear Acme hiring team', 'paper' => 'legal'])->assertJsonPath('paper', 'legal');

        $ai->shouldReceive('letter')->once()->withArgs(fn ($job, $r, $t, $l, $instruction) => str_contains($instruction, 'shorter') && str_contains($instruction, 'Dear Acme hiring team'))
            ->andReturn(['letter' => 'Shorter letter', 'add_if_true' => []]);
        $this->postJson("/api/cover-letters/{$id}/rewrite", ['instruction' => 'shorter'])->assertJsonPath('body', 'Shorter letter');
    }

    public function test_job_finder_letters_show_up_once_and_validation(): void
    {
        $job = JobPosting::create(['source' => 'remotive', 'external_id' => '1', 'title' => 'Web Developer', 'company' => 'Beta', 'url' => 'https://x.test/1', 'description' => 'React']);
        UserJob::create(['job_posting_id' => $job->id, 'cover_letter' => ['letter' => 'Dear Beta', 'add_if_true' => []]]);

        $this->getJson('/api/cover-letters')->assertJsonCount(1)->assertJsonPath('0.position', 'Web Developer');
        $this->getJson('/api/cover-letters')->assertJsonCount(1); // not imported twice
        $this->assertSame(1, CoverLetter::count());

        $this->postJson('/api/cover-letters', ['tone' => 'loud', 'length' => 'short', 'paper' => 'letter'])->assertJsonValidationErrors('tone');
        $this->mock(JobAi::class)->shouldNotReceive('letter');
        $this->postJson('/api/cover-letters', ['tone' => 'warm', 'length' => 'short', 'paper' => 'letter'])->assertStatus(422); // no job title
    }
}
