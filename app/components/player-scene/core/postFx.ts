/** 後製：接縫處的暗角（環境光遮蔽）、燈光光暈，最後做色調映射 */
import type { Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { Box3, DoubleSide, HalfFloatType, Mesh, WebGLRenderTarget as RenderTarget, Sprite, Vector2, Vector3 } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

/** 高解析螢幕的像素本來就細，邊緣取樣減半，省顯示晶片的負擔 */
const MSAA_SAMPLES = { normal: 4, highDpi: 2 }
const AO = { radius: 0.35, distanceExponent: 1.4, thickness: 0.5, scale: 1.3, samples: 12 }
const AO_BLUR = { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 }
/** 只有比白色更亮的東西（燈箱、螢幕）才起光暈，白球衣不會糊掉 */
const BLOOM = { strength: 0.35, radius: 0.6, threshold: 2.6 }

/** 只在內野與本壘後方算暗角：看台太遠，深度不夠精確會冒出雜點 */
const AO_AREA = new Box3(new Vector3(-45, -1, -45), new Vector3(45, 6, 12))

/** 半透明的東西（軌跡、九宮格、光暈）不該在別人身上留下暗角 */
export function isOverlay(node: Object3D): boolean {
  if (node instanceof Sprite)
    return true
  if (!(node instanceof Mesh))
    return false
  const materials = Array.isArray(node.material) ? node.material : [node.material]
  return materials.every(m => m.transparent)
}

class ContactAoPass extends GTAOPass {
  /** 暗角本來就是柔的，用一半解析度算 */
  override setSize(width: number, height: number): void {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
  }

  override render(...args: Parameters<GTAOPass['render']>): void {
    const hidden: Object3D[] = []
    this.scene.traverseVisible((node) => {
      if (isOverlay(node))
        hidden.push(node)
    })
    for (const node of hidden)
      node.visible = false
    super.render(...args)
    for (const node of hidden)
      node.visible = true
  }
}

export interface PostFx {
  render: () => void
  /** 低畫質時關掉暗角與光暈；色調映射照做，天空與軌跡的顏色才不會突然改變 */
  setEffects: (enabled: boolean) => void
  resize: (width: number, height: number, pixelRatio: number) => void
  dispose: () => void
}

export function createPostFx(renderer: WebGLRenderer, scene: Scene, camera: Camera): PostFx {
  const target: WebGLRenderTarget = new RenderTarget(1, 1, { type: HalfFloatType, samples: renderer.getPixelRatio() >= 2 ? MSAA_SAMPLES.highDpi : MSAA_SAMPLES.normal })
  const composer = new EffectComposer(renderer, target)
  const ao = new ContactAoPass(scene, camera, 1, 1)
  ao.updateGtaoMaterial(AO)
  ao.updatePdMaterial(AO_BLUR)
  ao.setSceneClipBox(AO_AREA)
  // 場景材質多半是雙面的，暗角用的法線也要畫雙面，不然朝反方向的面會漏畫而變黑
  ao.normalMaterial.side = DoubleSide
  const bloom = new UnrealBloomPass(new Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
  const passes = [new RenderPass(scene, camera), ao, bloom, new OutputPass()]
  passes.forEach(pass => composer.addPass(pass))
  return {
    render: () => composer.render(),
    setEffects: (enabled) => {
      ao.enabled = enabled
      bloom.enabled = enabled
    },
    resize: (width, height, pixelRatio) => {
      composer.setPixelRatio(pixelRatio)
      composer.setSize(width, height)
    },
    dispose: () => {
      passes.forEach(pass => pass.dispose())
      composer.dispose()
    },
  }
}
