import { Component, type ReactNode } from "react";

interface Props {
  /** 换了这个就再试一次 */
  page: string;
  onBack: () => void;
  children: ReactNode;
}

/** 画面算到一半出错时，不要只剩黑屏：说明一声，给一个按钮走回去 */
export class Rescue extends Component<Props, { broken: string | null }> {
  state = { broken: null as string | null };

  static getDerivedStateFromProps = ({ page }: Props, { broken }: { broken: string | null }) => (broken !== null && broken !== page ? { broken: null } : null);

  componentDidCatch(error: unknown) {
    console.error(error); // 细节给开发的人看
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
        <button type="button" onClick={this.back}>Back to Cut a segment</button>
      </div>
    );
  }
}
