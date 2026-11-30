import type { Entity, gltfio$FilamentAsset, TransformManager$Instance } from "filament";
import type { ExhibitId, ProjectModels } from "./exhibits";
import type { Vector3 } from "./geometry";
import type { Physics } from "./physics";
import { buildVisualModel, geomMatrix, reflectMatrix, type HitRegion } from "./visual-model";

type Filament = typeof import("filament");

let filament: Promise<Filament> | undefined;

function rayBoxDistance(origin: Vector3, direction: Vector3, { min, max }: HitRegion) {
  let near = 0;
  let far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-8) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return Infinity;
      continue;
    }
    const a = (min[axis] - origin[axis]) / direction[axis];
    const b = (max[axis] - origin[axis]) / direction[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

function loadFilament() {
  filament ??= new Promise<Filament>((resolve, reject) => {
    const browser = window as Window & { Filament?: Filament };
    const script = document.createElement("script");
    script.src = new URL("filament/filament.js", import.meta.url).href;

    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "fetch";
    preload.crossOrigin = "anonymous";
    preload.href = new URL("filament/filament.wasm", import.meta.url).href;

    const timeout = window.setTimeout(fail, 25_000);
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      preload.remove();
      reject(new Error("Unable to load Filament WebAssembly"));
    }

    script.onerror = fail;
    script.onload = () => {
      try {
        if (!browser.Filament) {
          fail();
          return;
        }
        browser.Filament.init([], () => {
          window.clearTimeout(timeout);
          script.remove();
          preload.remove();
          resolve(browser.Filament!);
        });
      } catch {
        fail();
      }
    };
    document.head.append(preload, script);
  }).catch((error: unknown) => {
    filament = undefined;
    throw error;
  });
  return filament;
}

export async function createRenderer(canvas: HTMLCanvasElement, physics: Physics, signal: AbortSignal) {
  const [runtime, model] = await Promise.all([loadFilament(), buildVisualModel(physics)]);
  signal.throwIfAborted();

  const engine = runtime.Engine.create(canvas, { powerPreference: "high-performance" });
  const entityManager = runtime.EntityManager.get();
  const scene = engine.createScene();
  const swapChain = engine.createSwapChain();
  const renderer = engine.createRenderer();
  const view = engine.createView();
  const cameraEntity = entityManager.create();
  const camera = engine.createCamera(cameraEntity);
  const loader = engine.createAssetLoader();
  const transformManager = engine.getTransformManager();
  const renderableManager = engine.getRenderableManager();
  const assets = new Set<gltfio$FilamentAsset>();
  const entityHandles: Entity[] = [];
  const dynamicGeoms: { geom: number; instance: TransformManager$Instance; reflected: boolean }[] = [];
  const hitRegions = [...model.plaquesHitRegions];
  const illustrations = new Map<ExhibitId, Entity[]>();
  const pending = new Set<Promise<unknown>>();
  let fogStart = 0;

  view.setScene(scene);
  view.setCamera(camera);
  view.setBloomOptions({ enabled: false });
  view.setVignetteOptions({ enabled: false });
  view.setMultiSampleAntiAliasingOptions({ enabled: true, sampleCount: 4 });
  view.setAntiAliasing(runtime.View$AntiAliasing.FXAA);
  renderer.setClearOptions({ clear: true, clearColor: [0.028, 0.056, 0.099, 1] });
  camera.setExposure(16, 1 / 125, 100);

  const keyLight = entityManager.create();
  runtime.LightManager.Builder(runtime.LightManager$Type.DIRECTIONAL)
    .direction(physics.lightDirection).color([0.99, 0.99, 1])
    .intensity(76_000).castShadows(true)
    .build(engine, keyLight);
  scene.addEntity(keyLight);

  const ambient = runtime.IndirectLight.Builder()
    .irradianceSh(1, new Float32Array([0.84, 0.87, 0.93]))
    .intensity(28_000)
    .build(engine);
  scene.setIndirectLight(ambient);

  async function loadAsset(bytes: Uint8Array) {
    const asset = loader.createAsset(bytes);
    if (!asset) throw new Error("Unable to read the model");
    assets.add(asset);
    if (asset.getResourceUris().length) throw new Error("The GLB must contain its own textures and geometry");
    await new Promise<void>((resolve) => asset.loadResources(resolve, () => {}, null, 2));
    asset.releaseSourceData();
    return asset;
  }

  function addRenderable(entity: Entity, castsShadows: boolean, reflected = false) {
    entityHandles.push(entity);
    const instance = renderableManager.getInstance(entity);
    renderableManager.setCastShadows(instance, castsShadows);
    renderableManager.setReceiveShadows(instance, !reflected);
    instance.delete();
    scene.addEntity(entity);
  }

  function destroy() {
    engine.destroyView(view);
    engine.destroyScene(scene);
    for (const { instance } of dynamicGeoms) instance.delete();
    for (const handle of entityHandles) handle.delete();
    for (const asset of assets) loader.destroyAsset(asset);
    loader.delete();
    engine.destroyCameraComponent(cameraEntity);
    engine.destroyEntity(keyLight);
    cameraEntity.delete();
    keyLight.delete();
    engine.destroyIndirectLight(ambient);
    engine.destroyRenderer(renderer);
    engine.destroySwapChain(swapChain);
    runtime.Engine.destroy(engine);
  }

  try {
    const asset = await loadAsset(model.bytes);
    signal.throwIfAborted();
    for (const visual of model.visuals) {
      const [entity] = asset.getEntitiesByName(visual.name);
      if (!entity) continue;
      addRenderable(entity, visual.castsShadows, visual.reflected);
      if (visual.dynamic && visual.geom !== undefined) {
        dynamicGeoms.push({ geom: visual.geom, instance: transformManager.getInstance(entity), reflected: Boolean(visual.reflected) });
      }
      if (visual.exhibit && visual.replaceable) {
        const entries = illustrations.get(visual.exhibit) ?? [];
        entries.push(entity);
        illustrations.set(visual.exhibit, entries);
      }
    }
  } catch (error) {
    destroy();
    throw error;
  }

  async function replaceModel(stand: Physics["stands"][number], url: string) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Unable to load ${url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    signal.throwIfAborted();
    const asset = await loadAsset(bytes);
    signal.throwIfAborted();
    const reflectedAsset = physics.reflectance > 0 ? await loadAsset(bytes) : null;
    signal.throwIfAborted();
    const { min, max } = asset.getBoundingBox();
    const limits = stand.exhibit.id === "rocketry" ? [1.1, 2.6, 1.1] : [1.45, 1.3, 1.45];
    const scale = 1 / Math.max(...limits.map((limit, axis) => (max[axis] - min[axis]) / limit));
    if (!Number.isFinite(scale) || scale <= 0) throw new Error(`No geometry found in ${url}`);

    const matrix = [
      scale, 0, 0, 0, 0, 0, scale, 0, 0, -scale, 0, 0,
      stand.x - (min[0] + max[0]) * scale / 2,
      stand.y + (min[2] + max[2]) * scale / 2,
      0.254 - min[1] * scale, 1,
    ];

    function showAsset(model: gltfio$FilamentAsset, reflected: boolean) {
      const root = model.getRoot();
      const instance = transformManager.getInstance(root);
      transformManager.setTransform(instance, reflected ? reflectMatrix(matrix) : matrix);
      instance.delete();
      root.delete();
      for (const entity of model.getRenderableEntities()) addRenderable(entity, !reflected, reflected);
    }

    for (const entity of illustrations.get(stand.exhibit.id) ?? []) scene.remove(entity);
    for (const visual of model.visuals) {
      if (visual.exhibit !== stand.exhibit.id || !visual.replaceable || visual.geom === undefined) continue;
      physics.model.geom_group[visual.geom] = 3;
    }
    const [width, height, depth] = limits.map((_, axis) => (max[axis] - min[axis]) * scale);
    hitRegions.push({
      exhibit: stand.exhibit.id,
      min: [stand.x - width / 2, stand.y - depth / 2, 0.254],
      max: [stand.x + width / 2, stand.y + depth / 2, 0.254 + height],
    });
    showAsset(asset, false);
    if (reflectedAsset) showAsset(reflectedAsset, true);
  }

  return {
    loadReplacements(models: ProjectModels, onChange: () => void) {
      for (const stand of physics.stands) {
        const { id } = stand.exhibit;
        if (id === "resume" || !models[id]) continue;
        const load = replaceModel(stand, models[id]).then(onChange).catch((error: unknown) => {
          if (!signal.aborted) console.warn("Using the illustrative exhibit", error);
        });
        pending.add(load);
        void load.finally(() => pending.delete(load));
      }
    },
    resize(width: number, height: number, fov: number) {
      view.setViewport([0, 0, width, height]);
      camera.setProjectionFov(fov, width / height, 0.10, 185, runtime.Camera$Fov.VERTICAL);
    },
    lookAt(eye: Vector3, target: Vector3) {
      camera.lookAt(eye, target, [0, 0, 1]);
      const distance = Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]);
      const nextFogStart = Math.max(17, Math.round(distance + 6));
      if (nextFogStart !== fogStart) {
        fogStart = nextFogStart;
        view.setFogOptions({
          enabled: true, distance: fogStart, density: 0.062, heightFalloff: 0,
          color: [0.038, 0.070, 0.118],
        });
      }
    },
    syncPose() {
      transformManager.openLocalTransformTransaction();
      for (const { geom, instance, reflected } of dynamicGeoms) {
        const matrix = geomMatrix(geom, physics);
        transformManager.setTransform(instance, reflected ? reflectMatrix(matrix) : matrix);
      }
      transformManager.commitLocalTransformTransaction();
    },
    pick(origin: Vector3, direction: Vector3) {
      const hit = physics.raycast(origin, direction);
      let closest = hit.distance >= 0 ? hit.distance : Infinity;
      let exhibit = physics.stands.find((stand) => stand.body === physics.model.geom_bodyid[hit.geom])?.exhibit.id;
      for (const region of hitRegions) {
        const distance = rayBoxDistance(origin, direction, region);
        if (distance < closest) {
          closest = distance;
          exhibit = region.exhibit;
        }
      }
      return exhibit;
    },
    draw() {
      const rendered = renderer.beginFrame(swapChain);
      if (rendered) {
        renderer.renderView(view);
        renderer.endFrame();
      }
      engine.execute();
      return rendered;
    },
    dispose() {
      if (pending.size) void Promise.allSettled(pending).then(destroy);
      else destroy();
    },
  };
}
