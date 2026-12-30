/**
 * 載入 3D 模型檔。模型以 gzip 壓縮後存放（.gz），在瀏覽器解開：不必依賴伺服器有沒有開壓縮。
 * 有些伺服器看到 .gz 會自己標成已壓縮，瀏覽器就先解好了，所以用檔頭判斷要不要再解。
 */
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1F && bytes[1] === 0x8B
}

export async function inflate(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isGzip(new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength))))
    return buffer
  const stream = new Response(buffer).body!.pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

export async function fetchAsset(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok)
    throw new Error(`載入失敗（${response.status}）：${url}`)
  return inflate(await response.arrayBuffer())
}

export async function fetchModel(loader: GLTFLoader, url: string): Promise<GLTF> {
  return loader.parseAsync(await fetchAsset(url), '')
}
