import { existsSync } from "node:fs";
import { join } from "node:path";

export const modelFiles = { rocketry: "rocket.glb", frc: "frc-robot.glb" } as const;

export function getPublicAsset(filename: string) {
  return existsSync(join(process.cwd(), "public", filename)) ? `/${filename}` : null;
}
