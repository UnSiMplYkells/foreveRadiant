import { Component } from "react";
import {
  ErrorWrapper,
  ErrorCard,
  ErrorBadge,
  ErrorTitle,
  ErrorDescription,
  ErrorActions,
  PrimaryErrorButton,
  SecondaryErrorButton,
} from "./ErrorBoundaryStyles";

/**
 * Catches unexpected React render errors so users get a safe recovery UI.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("Application render error:", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (typeof this.props.onReset === "function") {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorWrapper role="alert">
          <ErrorCard>
            <ErrorBadge aria-hidden="true">!</ErrorBadge>
            <ErrorTitle>Something went wrong</ErrorTitle>
            <ErrorDescription>
              {this.state.error?.message ||
                "An unexpected display error occurred. Please try again or reload the page."}
            </ErrorDescription>
            <ErrorActions>
              <PrimaryErrorButton type="button" onClick={this.handleReset}>
                Try Again
              </PrimaryErrorButton>
              <SecondaryErrorButton type="button" onClick={() => window.location.reload()}>
                Reload Page
              </SecondaryErrorButton>
            </ErrorActions>
          </ErrorCard>
        </ErrorWrapper>
      );
    }

    return this.props.children;
  }
}
