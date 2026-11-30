import type { MjData, MjModel } from "@mujoco/mujoco";
import { exhibits } from "./exhibits";
import type { Vector3 } from "./geometry";
import { sceneFile, type ModelFile } from "./model-files";

async function loadEngine() {
  const { default: loadMujoco } = await import("@mujoco/mujoco");
  return loadMujoco();
}

let engine: ReturnType<typeof loadEngine> | undefined;

export async function createPhysics(source: Promise<readonly ModelFile[]> | readonly ModelFile[], signal?: AbortSignal) {
  engine ??= loadEngine().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });

  const [mujoco, files] = await Promise.all([engine, source]);
  signal?.throwIfAborted();
  const vfs = new mujoco.MjVFS();
  let model: MjModel;
  try {
    for (const [path, bytes] of files) vfs.addBuffer(path, bytes);
    model = mujoco.MjModel.mj_loadXML(sceneFile, vfs);
  } finally {
    vfs.delete();
  }

  let data: MjData;
  try {
    data = new mujoco.MjData(model);
  } catch (error) {
    model.delete();
    throw error;
  }

  const position: Float64Array = data.qpos;
  const velocity: Float64Array = data.qvel;
  const control: Float64Array = data.ctrl;
  const bodyPosition: Float64Array = model.body_pos;
  const geomSize: Float64Array = model.geom_size;
  const baseId = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY.value, "base");
  const checker = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_TEXTURE.value, "checker");
  const ground = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_MATERIAL.value, "ground");
  const standKey = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_KEY.value, "g1_stand");
  const hit = new mujoco.IntBuffer(1);
  const normal = new mujoco.DoubleBuffer(3);
  const geomGroups = [1, 1, 0, 0, 0, 0];
  const spawnX = bodyPosition[baseId * 3];
  const spawnY = bodyPosition[baseId * 3 + 1];
  const stands = exhibits.map((exhibit) => {
    const body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY.value, exhibit.id);
    const geom = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM.value, `${exhibit.id}_stand`);
    return {
      exhibit, body, geom,
      x: bodyPosition[body * 3],
      y: bodyPosition[body * 3 + 1],
      radius: geomSize[geom * 3],
    };
  });
  const options = model.opt;
  const timestep = options.timestep;
  options.delete();

  const motor = (name: string) => mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR.value, name);
  const driveX = motor("drive_x");
  const driveY = motor("drive_y");
  const turn = motor("turn");
  const gait = (["left", "right"] as const).map((side) => ({
    hip: motor(`g1_${side}_hip_pitch_joint`),
    knee: motor(`g1_${side}_knee_joint`),
    ankle: motor(`g1_${side}_ankle_pitch_joint`),
    shoulder: motor(`g1_${side}_shoulder_pitch_joint`),
  }));
  const standControls = (model.key_ctrl as Float64Array).slice(standKey * model.nu, (standKey + 1) * model.nu);
  let elapsed = 0;
  let phase = 0;

  function reset() {
    mujoco.mj_resetDataKeyframe(model, data, standKey);
    mujoco.mj_forward(model, data);
    elapsed = 0;
    phase = 0;
  }

  reset();

  return {
    model,
    data,
    checker,
    reflectance: model.mat_reflectance[ground] as number,
    lightDirection: Array.from((model.light_dir as Float32Array).subarray(0, 3)) as Vector3,
    geomTypes: mujoco.mjtGeom,
    stands,
    get x() { return spawnX + position[0]; },
    get y() { return spawnY + position[1]; },
    get speed() { return Math.hypot(velocity[0], velocity[1]); },
    raycast(origin: Vector3, direction: Vector3) {
      const distance = mujoco.mj_ray(model, data, origin, direction, geomGroups, true, -1, hit, normal);
      return { distance, geom: (hit.GetView() as Int32Array)[0] };
    },
    reset,
    step(seconds: number, x: number, y: number, animateGait: boolean) {
      control[driveX] = x;
      control[driveY] = y;

      if (Math.hypot(x, y) > 0.05) {
        const difference = Math.atan2(x, -y) - position[2];
        control[turn] = position[2] + Math.atan2(Math.sin(difference), Math.cos(difference));
      }

      const speed = Math.hypot(velocity[0], velocity[1]);
      phase += speed * seconds * 4.9;
      const stride = animateGait ? Math.sin(phase) * Math.min(speed / 3.2, 1) : 0;
      gait.forEach(({ hip, knee, ankle, shoulder }, index) => {
        const swing = index === 0 ? stride : -stride;
        const hipAngle = -swing * 0.28;
        const kneeAngle = Math.max(0, swing) * 0.42;
        control[hip] = standControls[hip] + hipAngle;
        control[knee] = standControls[knee] + kneeAngle;
        control[ankle] = standControls[ankle] - hipAngle - kneeAngle;
        control[shoulder] = standControls[shoulder] + swing * 0.21;
      });

      elapsed += Math.min(seconds, 0.05);
      if (elapsed < timestep) return false;
      while (elapsed >= timestep) {
        mujoco.mj_step(model, data);
        elapsed -= timestep;
      }
      // mj_step integrates qpos after computing the geom transforms.
      mujoco.mj_kinematics(model, data);
      return true;
    },
    dispose() {
      normal.delete();
      hit.delete();
      data.delete();
      model.delete();
    },
  };
}

export type Physics = Awaited<ReturnType<typeof createPhysics>>;
