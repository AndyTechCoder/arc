import { Component, createRef, type ReactNode } from 'react'

type Props = { open: boolean; count: number; motion: boolean; children: ReactNode }

// A close removes its hidden pages immediately. Read the presentation
// height *before* React removes them. Only the space between rows shrinks.
// A folder reversed in flight starts again from the visible edge.
export class FolderContents extends Component<Props, {}, number | null> {
  private box = createRef<HTMLDivElement>()
  private animation?: Animation
  getSnapshotBeforeUpdate(previous: Props) {
    if (
      (this.props.open === previous.open && (this.props.open || previous.count === this.props.count)) ||
      !this.props.motion ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return null
    return this.box.current?.getBoundingClientRect().height ?? null
  }
  componentDidUpdate(previous: Props, _state: {}, from?: number | null) {
    const box = this.box.current
    if (!box) return
    if (!this.props.motion || previous.open !== this.props.open || previous.count !== this.props.count)
      this.animation?.cancel()
    if (from == null) return
    const height = box.getBoundingClientRect().height
    if (from === height) return
    const opening = height > from
    this.animation = box.animate([{ height: from + 'px' }, { height: height + 'px' }], {
      duration: this.props.open === previous.open ? 150 : opening ? 200 : 250,
      easing: opening ? 'ease-out' : 'ease',
    })
  }
  componentWillUnmount() {
    this.animation?.cancel()
  }
  render() {
    return (
      <div ref={this.box} className={'folder-contents' + (this.props.count ? ' open' : '')}>
        <div>{this.props.children}</div>
      </div>
    )
  }
}
