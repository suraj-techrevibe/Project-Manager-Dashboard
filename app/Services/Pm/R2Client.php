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
            if (! config("services.r2.$k")) {
                return false;
            }
        }

        return true;
    }

    public function publicUrl(string $key): string
    {
        return rtrim((string) config('services.r2.public_url'), '/').'/'.$this->encodePath($key);
    }

    public function put(string $key, string $body, string $contentType): void
    {
        $res = $this->send('PUT', $key, $body, ['content-type' => $contentType]);
        if ($res->failed()) {
            throw new RuntimeException("R2 upload failed ({$res->status()}): ".substr($res->body(), 0, 300));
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

        $endpoint = rtrim(config('services.r2.endpoint') ?: 'https://'.config('services.r2.account_id').'.r2.cloudflarestorage.com', '/');
        $host = parse_url($endpoint, PHP_URL_HOST).(($port = parse_url($endpoint, PHP_URL_PORT)) ? ":$port" : '');
        $path = '/'.config('services.r2.bucket').'/'.$this->encodePath($key);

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

        $k = hash_hmac('sha256', $date, 'AWS4'.config('services.r2.secret_access_key'), true);
        foreach ([$region, 's3', 'aws4_request'] as $part) {
            $k = hash_hmac('sha256', $part, $k, true);
        }
        $signature = hash_hmac('sha256', $toSign, $k);

        $h['authorization'] = 'AWS4-HMAC-SHA256 Credential='.config('services.r2.access_key_id')."/$scope, SignedHeaders=$signedHeaders, Signature=$signature";
        unset($h['host']);

        return $h;
    }

    private function encodePath(string $key): string
    {
        return implode('/', array_map('rawurlencode', explode('/', $key)));
    }
}
