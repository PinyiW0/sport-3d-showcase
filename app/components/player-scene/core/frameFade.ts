/**
 * 畫面交疊淡化：把目前這一格複製成一張圖蓋在場景上，再淡出，底下的新畫面就會慢慢浮出來。
 * 用在換視角、切換白天夜間、播完重頭播。使用者開了減少動態偏好時不做。
 */

const FADE_MS = 280

export class FrameFade {
  private readonly cover = document.createElement('canvas')
  private animation: Animation | null = null

  constructor(container: HTMLElement, private readonly source: HTMLCanvasElement) {
    this.cover.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0'
    this.cover.setAttribute('aria-hidden', 'true')
    container.appendChild(this.cover)
  }

  /** @param render 重畫目前這一格：WebGL 畫布的內容換格後就清掉，要在同一個工作裡畫完馬上複製 */
  start(render: () => void): void {
    if (this.source.width === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    render()
    this.cover.width = this.source.width
    this.cover.height = this.source.height
    this.cover.getContext('2d')?.drawImage(this.source, 0, 0)
    this.animation?.cancel()
    this.animation = this.cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out' })
  }

  dispose(): void {
    this.animation?.cancel()
    this.cover.width = 0
    this.cover.remove()
  }
}
