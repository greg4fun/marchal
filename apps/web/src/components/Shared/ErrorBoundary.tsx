// Class-component error boundary for lazy route mounts and Admin wall
// inspection tiles. resetKey remounts the subtree when it changes (e.g. on
// mode switch) so a crashed route doesn't poison the next one.

import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  resetKey?: string | number;
  fallback?: (error: Error, retry: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (error) {
      if (this.props.fallback) return this.props.fallback(error, this.retry);
      return (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="text-sm font-medium text-red-400 mb-1">Something broke here</div>
          <div className="text-xs text-gray-500 max-w-md mb-3 font-mono">{error.message}</div>
          <button
            onClick={this.retry}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs transition-colors"
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
