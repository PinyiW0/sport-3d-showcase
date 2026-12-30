import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { inflate } from './assetLoader'

const original = new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0])

describe('3D 模型檔解壓縮', () => {
  it('gzip 過的檔案解開後與原檔相同', async () => {
    const zipped = new Uint8Array(gzipSync(original))
    expect([...new Uint8Array(await inflate(zipped.buffer))]).toEqual([...original])
  })

  it('伺服器已經解開的檔案原樣使用', async () => {
    expect([...new Uint8Array(await inflate(original.slice().buffer))]).toEqual([...original])
  })
})
