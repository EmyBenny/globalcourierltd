import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(displayMessage) as { error?: string; path?: string };
      if (parsed && parsed.error) {
        displayMessage = parsed.path
          ? `${parsed.error} (path: ${parsed.path})`
          : parsed.error;
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message: displayMessage };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0F3D3A] text-[#F5DABF] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-xl bg-[#092A28] border border-[#6C151E] p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-2.5 text-[#F5DABF]">
              <AlertTriangle className="w-5 h-5 text-[#F5DABF] shrink-0" />
              <h1 className="text-lg font-bold">Global Courier Ltd — Connection Error</h1>
            </div>
            <p className="text-xs sm:text-sm text-[#F5DABF]/85 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload Portal</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
