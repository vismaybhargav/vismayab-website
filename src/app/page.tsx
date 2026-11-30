import Simulation from "./workshop/workshop";
import { getPublicAsset, modelFiles } from "./workshop/assets";

export default function Page() {
  return <Simulation models={{ rocketry: getPublicAsset(modelFiles.rocketry), frc: getPublicAsset(modelFiles.frc) }} />;
}
