<?php

namespace Tests\Feature;

use App\Models\Application;
use App\Models\Interview;
use App\Services\CareerAi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AnalyticsTest extends TestCase
{
    use RefreshDatabase;

    private function app(string $company, string $position, string $method, string $status, string $applied): Application
    {
        return Application::create(compact('company', 'position', 'method', 'status') + ['applied_at' => $applied, 'source' => 'manual']);
    }

    public function test_numbers_and_filters(): void
    {
        $this->travelTo('2026-11-15 10:00:00'); // a Sunday: its week starts Mon Nov 9
        $a = $this->app('Acme', 'Front-End Developer', 'jobstreet', 'interview', '2026-11-10');
        $this->app('Beta', 'front-end developer', 'jobstreet', 'rejected', '2026-11-03');
        $this->app('Gamma', 'Data Analyst', 'indeed', 'submitted', '2026-10-20');
        Interview::create(['company' => 'Acme', 'application_id' => $a->id, 'status' => 'completed', 'starts_at' => now()->subDay()]);

        $r = $this->getJson('/api/analytics')->assertOk();
        $r->assertJsonPath('applications.total', 3)->assertJsonPath('applications.responses', 2)
            ->assertJsonPath('applications.by_position.0.n', 2) // same position, different letter case
            ->assertJsonPath('applications.by_position.0.position', 'Front-End Developer')
            ->assertJsonPath('applications.by_platform.0.method', 'jobstreet')
            ->assertJsonPath('statuses.rejected', 1)
            ->assertJsonPath('interviews.completed', 1)
            ->assertJsonPath('interviews.conversion_rate', 0.333);
        $this->assertSame(['start' => '2026-11-09', 'n' => 1], last($r->json('applications.weekly')));
        $this->assertCount(12, $r->json('applications.monthly'));

        $this->getJson('/api/analytics?methods[]=indeed')->assertJsonPath('applications.total', 1)->assertJsonPath('interviews.total', 0);
        $this->getJson('/api/analytics?company=acme&from=2026-11-01')->assertJsonPath('applications.total', 1)->assertJsonPath('interviews.total', 1);
        $this->getJson('/api/analytics?methods[]=myspace')->assertJsonValidationErrors('methods.0');
    }

    public function test_insights_are_kept_until_asked_again(): void
    {
        $this->postJson('/api/analytics/insights')->assertStatus(422); // too few applications

        foreach (range(1, 3) as $n) {
            $this->app("Co {$n}", 'Designer', 'email', 'submitted', '2026-11-01');
        }
        $this->mock(CareerAi::class)->shouldReceive('insights')->once()->andReturn(['summary' => 'Early days.', 'insights' => [], 'next_steps' => []]);

        $this->postJson('/api/analytics/insights')->assertOk()->assertJsonPath('summary', 'Early days.');
        $this->getJson('/api/analytics')->assertJsonPath('insights.summary', 'Early days.');
    }
}
