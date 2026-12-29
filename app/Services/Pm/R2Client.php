<?php

namespace App\Services\Pm;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Minimal Cloudflare R2 client (S3 API, AWS Signature V4, region "auto").
 * Only PUT and DELETE of a single object — no SDK needed.
 */
class R2Client
{
    public function configured(): bool
    {
        foreach (['account_id', 'access_key_id', 'secret_access_key', 'bucket', 'public_url'] as $k) {
            if ($this->setting($k) === '') {
                return false;
            }
        }

        return true;
    }

    public function publicUrl(string $key): string
    {
        return rtrim($this->setting('public_url'), '/').'/'.$this->encodePath($key);
    }

    public function put(string $key, string $body, string $contentType, array $headers = []): void
    {
        $res = $this->send('PUT', $key, $body, ['content-type' => $contentType] + $headers);
        if ($res->failed()) {
            throw new RuntimeException($this->explain($res->status(), $res->body()));
        }
    }

    public function delete(string $key): void
    {
        $res = $this->send('DELETE', $key, '', []);
        if ($res->failed() && $res->status() !== 404) {
            throw new RuntimeException("R2 delete failed ({$res->status()})");
        }
    }

    private function send(string $method, string $key, string $body, array $headers)
    {
        if (! $this->configured()) {
            throw new RuntimeException('Cloudflare R2 is not configured — set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL in .env');
        }

        $endpoint = $this->endpoint();
        $host = parse_url($endpoint, PHP_URL_HOST).(($port = parse_url($endpoint, PHP_URL_PORT)) ? ":$port" : '');
        $path = '/'.$this->setting('bucket').'/'.$this->encodePath($key);

        $signed = $this->sign($method, $host, $path, $body, $headers, gmdate('Ymd\THis\Z'));

        unset($signed['content-type']); // withBody() sets it; sending it twice would break the signature

        return Http::withHeaders($signed)->timeout(60)->withBody($body, $headers['content-type'] ?? 'application/octet-stream')
            ->send($method, $endpoint.$path);
    }

    /** @return array<string,string> headers incl. Authorization (public for tests) */
    public function sign(string $method, string $host, string $path, string $body, array $headers, string $amzDate): array
    {
        $date = substr($amzDate, 0, 8);
        $region = 'auto';
        $payloadHash = hash('sha256', $body);

        $h = array_change_key_case($headers, CASE_LOWER);
        $h['host'] = $host;
        $h['x-amz-content-sha256'] = $payloadHash;
        $h['x-amz-date'] = $amzDate;
        ksort($h);

        $canonicalHeaders = '';
        foreach ($h as $k => $v) {
            $canonicalHeaders .= $k.':'.trim($v)."\n";
        }
        $signedHeaders = implode(';', array_keys($h));
        $canonical = implode("\n", [$method, $path, '', $canonicalHeaders, $signedHeaders, $payloadHash]);

        $scope = "$date/$region/s3/aws4_request";
        $toSign = implode("\n", ['AWS4-HMAC-SHA256', $amzDate, $scope, hash('sha256', $canonical)]);

        $k = hash_hmac('sha256', $date, 'AWS4'.$this->setting('secret_access_key'), true);
        foreach ([$region, 's3', 'aws4_request'] as $part) {
            $k = hash_hmac('sha256', $part, $k, true);
        }
        $signature = hash_hmac('sha256', $toSign, $k);

        $h['authorization'] = 'AWS4-HMAC-SHA256 Credential='.$this->setting('access_key_id')."/$scope, SignedHeaders=$signedHeaders, Signature=$signature";
        unset($h['host']);

        return $h;
    }

    /** Env value without the stray spaces / quotes that come with copy-pasting into a hosting dashboard. */
    private function setting(string $key): string
    {
        return trim((string) config("services.r2.$key"), " \t\n\r\"'");
    }

    /** Accepts a bare account ID, or the full S3 API URL (with or without /bucket) pasted into either variable. */
    private function endpoint(): string
    {
        $raw = $this->setting('endpoint') ?: $this->setting('account_id');
        if (! str_contains($raw, '.') && ! str_contains($raw, '://')) {
            return "https://$raw.r2.cloudflarestorage.com";
        }
        $url = parse_url(str_contains($raw, '://') ? $raw : "https://$raw");

        return ($url['scheme'] ?? 'https').'://'.($url['host'] ?? '').(isset($url['port']) ? ':'.$url['port'] : '');
    }

    /** Turns R2's XML error into something that says which setting to fix. Never echoes keys. */
    private function explain(int $status, string $body): string
    {
        $code = preg_match('~<Code>(\w+)</Code>~', $body, $m) ? $m[1] : '';
        $hint = match (true) {
            $code === 'NoSuchBucket' => 'bucket not found, check R2_BUCKET and R2_ACCOUNT_ID',
            $code === 'SignatureDoesNotMatch' => 'R2_SECRET_ACCESS_KEY is wrong (use the "Secret Access Key", not the "Token value")',
            $code === 'InvalidAccessKeyId', $status === 401 => 'R2_ACCESS_KEY_ID is not recognised, check the key pair and account',
            $code === 'InvalidArgument' => 'R2 rejected the credentials format, R2_ACCESS_KEY_ID should be 32 characters',
            $status === 403 => 'access denied, the API token needs "Object Read & Write" on this bucket',
            default => 'check the R2_* values',
        };

        return "R2 upload failed ($status".($code ? " $code" : '')."): $hint.";
    }

    private function encodePath(string $key): string
    {
        return implode('/', array_map('rawurlencode', explode('/', $key)));
    }
}
