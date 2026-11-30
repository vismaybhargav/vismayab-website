export const sceneFile = "portfolio.xml";
const sceneAssets = [sceneFile, "unitree_g1/g1.mjz", "owner-name.obj"];

export type ModelFile = readonly [string, Uint8Array];

export async function fetchModelFiles(signal: AbortSignal): Promise<ModelFile[]> {
  return Promise.all(sceneAssets.map(async (path): Promise<ModelFile> => {
    const response = await fetch(`/mujoco/${path}`, { signal });
    if (!response.ok) throw new Error(`Unable to load MuJoCo asset ${path}`);
    return [path, new Uint8Array(await response.arrayBuffer())];
  }));
}
