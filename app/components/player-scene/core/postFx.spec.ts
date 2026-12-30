import { Group, Mesh, MeshBasicMaterial, Sprite } from 'three'
import { describe, expect, it } from 'vitest'
import { isOverlay } from './postFx'

describe('暗角要略過的東西', () => {
  it('半透明網格與光暈略過', () => {
    expect(isOverlay(new Mesh(undefined, new MeshBasicMaterial({ transparent: true })))).toBe(true)
    expect(isOverlay(new Sprite())).toBe(true)
  })

  it('不透明網格與群組保留', () => {
    expect(isOverlay(new Mesh(undefined, new MeshBasicMaterial()))).toBe(false)
    expect(isOverlay(new Group())).toBe(false)
  })
})
