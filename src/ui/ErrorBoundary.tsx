import { Component, type ComponentChildren } from 'preact';

/**
 * Keeps one broken screen from blanking the whole app: the rest of the trip
 * (tabs, tickets) stays reachable, with a way to try again.
 */
export class ErrorBoundary extends Component<{ children: ComponentChildren; label?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <section class="box crashbox" role="alert">
        <h2 class="sec" style="margin-top:0">Something went wrong{this.props.label ? ` on ${this.props.label}` : ''}</h2>
        <p>Your trip is safe on this phone. The other tabs still work.</p>
        <div class="btnrow">
          <button type="button" class="primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <button type="button" class="ghost" onClick={() => location.reload()}>Reload the app</button>
        </div>
        <details>
          <summary>Details for a bug report</summary>
          <pre>{String(error.message || error).slice(0, 500)}</pre>
        </details>
      </section>
    );
  }
}
