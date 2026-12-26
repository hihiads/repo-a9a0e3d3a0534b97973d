import { Component, type ReactNode } from 'react';

/** 3D karta koja se ne može učitati ili pokrenuti ne smije srušiti stranicu: vraćamo se na običnu kartu */
export default class MapFallback extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}
