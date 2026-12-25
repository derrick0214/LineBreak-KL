import { Component, type ReactNode } from "react";

interface Props {
  /** Tries again when this changes */
  page: string;
  onBack: () => void;
  /** The graphics card gave up, so carry on without the map */
  onNoGraphics: () => void;
  children: ReactNode;
}

/** If drawing breaks halfway, do not leave a black screen: say so and offer a way back */
export class Rescue extends Component<Props, { broken: string | null }> {
  state = { broken: null as string | null };

  static getDerivedStateFromProps = ({ page }: Props, { broken }: { broken: string | null }) => (broken !== null && broken !== page ? { broken: null } : null);

  componentDidCatch(error: unknown) {
    console.error(error); // Details for developers
    if (/webgl/i.test(String(error))) {
      this.setState({ broken: null });
      return this.props.onNoGraphics();
    }
    this.setState({ broken: this.props.page });
  }

  back = () => {
    this.setState({ broken: null });
    this.props.onBack();
  };

  render() {
    if (this.state.broken === null) return this.props.children;
    return (
      <div className="failed" role="alert">
        <p>This view could not be drawn.</p>
        <button type="button" onClick={this.back}>Back to Cut a line</button>
      </div>
    );
  }
}
