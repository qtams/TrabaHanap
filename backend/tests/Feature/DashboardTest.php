<?php

namespace Tests\Feature;

use App\Models\Application;
use App\Models\EmailThread;
use App\Models\Interview;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DashboardTest extends TestCase
{
    use RefreshDatabase;

    public function test_summary_from_every_module(): void
    {
        $this->getJson('/api/dashboard')->assertOk()
            ->assertJsonPath('stats.applications', 0)->assertJsonPath('attention', [])
            ->assertJsonPath('setup.resume', false)->assertJsonPath('setup.ai_settings', false);

        Application::create(['company' => 'Acme', 'position' => 'Designer', 'status' => 'interview', 'method' => 'email', 'source' => 'manual', 'applied_at' => now()->toDateString()]);
        Interview::create(['company' => 'Acme', 'status' => 'invited']);
        Interview::create(['company' => 'Old', 'status' => 'confirmed', 'starts_at' => now()->subDay()]); // past: completed, not upcoming
        EmailThread::create(['thread_id' => 't', 'relevant' => true, 'needs_reply' => true, 'draft' => 'Hi']);

        $this->getJson('/api/dashboard')
            ->assertJsonPath('stats.applications', 1)->assertJsonPath('stats.this_week', 1)
            ->assertJsonPath('stats.interviews', 1)->assertJsonPath('upcoming.0.company', 'Acme')
            ->assertJsonPath('attention.0.key', 'invites')->assertJsonPath('attention.1.key', 'drafts')
            ->assertJsonPath('attention.2.key', 'new_apps') // the reply has a draft, so it isn't counted twice
            ->assertJsonPath('statuses.interview', 1)
            ->assertJsonCount(30, 'daily')->assertJsonPath('daily.29.n', 1) // today
            ->assertJsonPath('funnel.replied', 1)->assertJsonPath('funnel.interview', 1)
            ->assertJsonPath('platforms.0.method', 'email')->assertJsonPath('positions.0.position', 'Designer')
            ->assertJsonPath('messages.0.thread_id', null) // only the listed fields
            ->assertJsonPath('ai.calls', 0)->assertJsonPath('matching.best', null);
    }
}
