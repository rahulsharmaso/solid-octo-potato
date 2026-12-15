'use client'

import { Component, type ReactNode } from 'react'

type Props = { children: ReactNode; label: string; resetKey?: string }
type State = { failed: boolean; key?: string }

/**
 * Keeps one broken view from taking the whole studio down. If the 3D view,
 * the design canvas or the pattern sheet throws, the rest of the page keeps
 * working and this view offers to start again.
 */
export class Guard extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    // A new design gets a fresh try.
    if (props.resetKey !== state.key) return { failed: false, key: props.resetKey }
    return null
  }

  componentDidCatch(error: unknown) {
    console.error(`${this.props.label} stopped`, error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="guard" role="alert">
        <p className="guard-title">The {this.props.label} hit a problem.</p>
        <p className="guard-body">Your design is safe. Reload this view to carry on.</p>
        <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>
          Reload view
        </button>
      </div>
    )
  }
}
