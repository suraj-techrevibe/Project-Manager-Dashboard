<?php

namespace App\Support;

/**
 * Images / files pasted into a PM text box are stored as Markdown links: ![name](url) and [name](url.pdf).
 * Taskmandu is not changed, so what it understands is its own `attachments` [{name,size,url}] field. This pulls the
 * links out of a description so every create/update that goes to Taskmandu carries them, whichever screen it came from.
 */
class PmMedia
{
    private const IMG = '/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/';

    private const FILE = '/(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+\.(?:pdf|mp4|mov|webm|docx?|xlsx?|pptx?|csv|txt|zip|html?)(?:\?[^)\s]*)?)\)/i';

    /** @return list<array{name:string,size:string,url:string}> */
    public static function in(?string $text): array
    {
        $text = (string) $text;
        $out = [];
        foreach ([self::IMG => 'image', self::FILE => 'file'] as $re => $fallback) {
            preg_match_all($re, $text, $m, PREG_SET_ORDER);
            foreach ($m as $x) {
                $url = $x[2];
                if (mb_strlen($url) > 1000 || isset($out[$url])) {
                    continue;
                }
                $out[$url] = ['name' => mb_substr(trim($x[1]) !== '' ? trim($x[1]) : $fallback, 0, 200), 'size' => '', 'url' => $url];
            }
        }

        return array_values($out);
    }


    /** $text with the Markdown images taken out (they are sent as attachments instead). */
    public static function withoutImages(?string $text): string
    {
        return trim((string) preg_replace(self::IMG, '', (string) $text));
    }

    /**
     * Make pasted media readable in Taskmandu's plain-text description.
     * Taskmandu does not render Markdown, so leave the direct URL for a teammate to copy.
     */
    public static function plainUrls(?string $text): string
    {
        $text = (string) $text;

        // Also handle the escaped/nested form: ![shot.png]\([https://cdn/...](https://cdn/...))
        $text = preg_replace('~!\[[^\]]*\]\\\\?\(\[(https?://[^\]\s]+)\]\((https?://[^)\s]+)\)\)~', '$2', $text);

        // Normal Markdown image and file links.
        $text = preg_replace('~!\[[^\]]*\]\((https?://[^)\s]+)\)~', '$1', $text);
        $text = preg_replace('~(?<!!)\[[^\]]+\]\((https?://[^)\s]+)\)~i', '$1', $text);

        // Editors sometimes HTML-escape spaces around pasted content.
        $text = str_ireplace(['&#x20;', '&#32;', '&nbsp;'], ' ', $text);

        return trim($text);
    }

    /** $extra with the description's media added to its attachments (existing ones first, no duplicate urls, max 50). */
    public static function into(array $extra, ?string $description): array
    {
        $found = self::in($description);
        if (! $found) {
            return $extra;
        }
        $merged = [];
        foreach (array_merge((array) ($extra['attachments'] ?? []), $found) as $a) {
            if (is_array($a) && ! empty($a['url'])) {
                $merged[$a['url']] ??= $a;
            }
        }
        $extra['attachments'] = array_slice(array_values($merged), 0, 50);

        return $extra;
    }
}
