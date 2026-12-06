<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Signals that the old assignment-release API is retained for compatibility only.
 * The supported weekly planning experience is /pm/plan-manager.
 */
class DeprecateLegacyWeeklyPlans
{
    public function handle(Request $request, Closure $next): Response
    {
        /** @var Response $response */
        $response = $next($request);
        $response->headers->set('Deprecation', 'true');
        $response->headers->set('Link', '</pm/plan-manager>; rel="successor-version"');
        $response->headers->set('X-PM-Legacy-Weekly-Plan', 'true');

        return $response;
    }
}
