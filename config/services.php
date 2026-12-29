<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'resend' => [
        'key' => env('RESEND_KEY'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ANTHROPIC_MODEL', 'claude-sonnet-5'),
    ],
    'gemini' => [
        'key' => env('GEMINI_API_KEY'),
        'model' => env('GEMINI_MODEL', 'gemini-3.8-flash'),
    ],
    'groq' => [
        'key' => env('GROQ_API_KEY'),
        'model' => env('GROQ_MODEL', 'openai/gpt-oss-120b'),
        'endpoint' => 'https://api.groq.com/openai/v1/chat/completions',
    ],
    'openrouter' => [
        'key' => env('OPENROUTER_API_KEY'),
        'model' => env('OPENROUTER_MODEL', 'openrouter/free'),
        'endpoint' => 'https://openrouter.ai/api/v1/chat/completions',
    ],
    'github' => [
        'token' => env('GITHUB_TOKEN'), // Git tab (read PRs) and plan documents (Contents: read & write to commit PLAN.md)
    ],
    'taskmandu' => [
    'base_url' => env('TASKMANDU_BASE_URL'),
    'email' => env('TASKMANDU_EMAIL'),
    'password' => env('TASKMANDU_PASSWORD'),
    'frontend_url' => env('TASKMANDU_FRONTEND_URL'),
],

// Cloudflare R2 (S3-compatible). Media attached to tasks/sub-tasks is stored here;
// Taskmandu only keeps the {name, size, url} pointer.
'r2' => [
    'account_id' => env('R2_ACCOUNT_ID'),
    'access_key_id' => env('R2_ACCESS_KEY_ID'),
    'secret_access_key' => env('R2_SECRET_ACCESS_KEY'),
    'bucket' => env('R2_BUCKET'),
    // Public base URL of the bucket: the r2.dev URL or your custom domain, no trailing slash.
    'public_url' => env('R2_PUBLIC_URL'),
    // Override only for tests / non-default endpoints.
    'endpoint' => env('R2_ENDPOINT'),
    'max_mb' => (int) env('R2_MAX_MB', 10),
],

];
