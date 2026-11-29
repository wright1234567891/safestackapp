import { Component } from "react";

export default class ModuleBoundary extends Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    if (this.state.error)
      return (
        <section className="ss-panel ss-error-boundary" role="alert">
          <h1>This screen couldn’t load.</h1>
          <p className="ss-muted">
            Return to the overview and try again. If it keeps happening, refresh
            the page.
          </p>
          <button className="ss-btn ss-btn-primary" onClick={this.props.onBack}>
            Back to overview
          </button>
        </section>
      );
    return this.props.children;
  }
}
