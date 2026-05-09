import React from "react";
import { Button, Result } from "antd";

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
};

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error("界面异常：", error);
  }

  private reloadPage = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <Result
          status="error"
          title="页面出现异常"
          subTitle="请点击下方按钮重新加载页面。"
          extra={
            <Button type="primary" onClick={this.reloadPage}>
              重新加载
            </Button>
          }
        />
      );
    }
    return this.props.children;
  }
}

