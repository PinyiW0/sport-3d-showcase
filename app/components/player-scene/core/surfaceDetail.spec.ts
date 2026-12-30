import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three'
import { MeshStandardMaterial, ShaderLib } from 'three'
import { describe, expect, it } from 'vitest'
import { applyLightPool } from './lightPool'
import { applySurface, partDetail } from './surfaceDetail'

function compile(material: MeshStandardMaterial) {
  const { vertexShader, fragmentShader } = ShaderLib.standard
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader, null as unknown as WebGLRenderer)
  return shader
}

describe('表面材質', () => {
  it('草皮的紋路與燈光集中可以同時套用，不會互相蓋掉', () => {
    const material = new MeshStandardMaterial()
    applySurface(material, 'grass')
    applyLightPool(material, { center: [0, 0], inner: 1, outer: 2 }, { value: 0.5 })
    const { fragmentShader } = compile(material)
    expect(fragmentShader).toContain('float tuft')
    expect(fragmentShader).toContain('dBump(-vViewPosition')
    expect(fragmentShader).toContain('dRough, 0.05')
    expect(fragmentShader).toContain('uPoolStrength * smoothstep')
  })

  it('不同表面的著色器分開快取', () => {
    const grass = new MeshStandardMaterial()
    const dirt = new MeshStandardMaterial()
    applySurface(grass, 'grass')
    applySurface(dirt, 'dirt')
    expect(grass.customProgramCacheKey()).not.toBe(dirt.customProgramCacheKey())
  })

  it('打者的手是手套，投手的手是皮膚', () => {
    expect(partDetail('M_Glove', false)[0]).toBe(0)
    expect(partDetail('M_Glove', true)).toEqual([1, 0])
    expect(partDetail('M_Hole', true)).toEqual([0, 0])
  })
})
