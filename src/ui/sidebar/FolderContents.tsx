import { Component, createRef, type ReactNode } from 'react'

type Props = { open: boolean; count: number; motion: boolean; children: ReactNode }
type Frame = { height: number; leaving?: HTMLElement }

// The label and every hit target vanish on release. The selected fill
// and icon follow the next row up behind the folder for five frames.
function lastPin(box: HTMLElement, bottom: number) {
  const row = box.querySelector<HTMLElement>(':scope > div > .tab.current')
  if (!row) return
  const clip = document.createElement('span')
  clip.className = 'leaving-pin'
  clip.inert = true
  clip.setAttribute('aria-hidden', 'true')
  const pill = document.createElement('span')
  pill.style.left = row.style.marginLeft
  pill.style.bottom = bottom - row.getBoundingClientRect().bottom + 'px'
  const icon = row.querySelector(':scope > .row-icon')
  if (icon) pill.append(icon.cloneNode(true))
  clip.append(pill)
  return clip
}

// Read the presentation height before React removes the rows. A folder
// reversed in flight starts again from its current visible edge.
export class FolderContents extends Component<Props, {}, Frame | null> {
  private box = createRef<HTMLDivElement>()
  private animation?: Animation
  private leaving?: HTMLElement
  getSnapshotBeforeUpdate(previous: Props) {
    const box = this.box.current
    if (
      !box ||
      (this.props.open === previous.open && (this.props.open || previous.count === this.props.count)) ||
      !this.props.motion ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return null
    const { height, bottom } = box.getBoundingClientRect()
    const clearing = !this.props.open && !previous.open && !this.props.count
    return { height, leaving: clearing ? lastPin(box, bottom) : undefined }
  }
  componentDidUpdate(previous: Props, _state: {}, from?: Frame | null) {
    const box = this.box.current
    if (!box) return
    if (!this.props.motion || previous.open !== this.props.open || previous.count !== this.props.count) {
      this.animation?.cancel()
      this.leaving?.remove()
      this.leaving = undefined
    }
    if (!from) return
    const height = box.getBoundingClientRect().height
    if (from.height === height) return
    const opening = height > from.height
    const clearing = !this.props.open && !previous.open && !this.props.count
    this.animation = box.animate([{ height: from.height + 'px' }, { height: height + 'px' }], {
      duration: clearing ? 250 : this.props.open === previous.open ? 150 : opening ? 200 : 250,
      easing: clearing ? 'cubic-bezier(.333, .667, .667, 1)' : opening ? 'ease-out' : 'ease',
    })
    if (from.leaving) {
      const pin = from.leaving
      box.append(pin)
      this.leaving = pin
      pin.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 5000 / 60,
        easing: 'steps(1,end)',
        fill: 'forwards',
      }).onfinish = () => {
        pin.remove()
        if (this.leaving === pin) this.leaving = undefined
      }
    }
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
