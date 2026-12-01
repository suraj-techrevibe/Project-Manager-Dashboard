export default function PrefillBanner({ action, extra }: { action: string; extra?: string }) {
  return <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
    Filled from your Action List note. Nothing is saved yet: check it, then press <strong>{action}</strong>.{extra ? ` ${extra}` : ''}
  </p>;
}
