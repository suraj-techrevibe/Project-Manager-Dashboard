import { Component, type ErrorInfo, type ReactNode } from 'react';

/** If one Plan manager screen crashes, show what went wrong (and let you copy it) instead of a blank white page. */
export default class ViewBoundary extends Component<{ children: ReactNode; onBack: () => void }, { error: Error | null; where: string }> {
  state = { error: null as Error | null, where: '' };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ where: (info.componentStack ?? '').split('\n').filter(Boolean).slice(0, 6).join('\n') });
    console.error('Plan manager screen crashed', error, info.componentStack);
  }
  render() {
    const { error, where } = this.state;
    if (!error) return this.props.children;
    const detail = `${error.name}: ${error.message}\n${where}`;
    return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-semibold">This screen hit an error. Your plan data is safe; nothing was lost.</p>
      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-2 text-xs text-red-900">{detail}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium" onClick={() => void navigator.clipboard?.writeText(detail)}>Copy error</button>
        <button type="button" className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium" onClick={() => { this.setState({ error: null, where: '' }); this.props.onBack(); }}>Back to Projects</button>
      </div>
    </div>;
  }
}
