import type { PlayerSceneAssets } from '~/components/player-scene/core/playerSceneRuntime'

/** 投打 3D 場景要用的模型與樣本網址（接上部署 baseURL）；展示頁與預覽錄製頁共用 */
export function usePlayerSceneAssets() {
  const asset = useAssetUrl()
  const assets: PlayerSceneAssets = {
    player: asset('/models/player.glb.gz'),
    stadium: asset('/models/stadium.glb.gz'),
    seats: asset('/models/stadium_seats.bin.gz'),
    ball: asset('/models/baseball_detail.glb'),
    fabricNormal: asset('/textures/fabric_normal.jpg'),
  }
  return {
    assets,
    pitchUrl: asset('/samples/pose3d/outcome.json'),
    bpeUrl: (eventId: string) => asset(`/samples/bpe/events/${eventId}.json`),
  }
}
