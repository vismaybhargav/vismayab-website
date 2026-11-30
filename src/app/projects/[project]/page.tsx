import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicAsset, modelFiles } from "../../workshop/assets";
import ExhibitPage from "../../workshop/exhibit-page";
import { exhibits } from "../../workshop/exhibits";

const projects = {
  "liquid-rocketry": {
    exhibit: exhibits[1],
    modelFile: modelFiles.rocketry,
    summary: "A team project focused on liquid rocketry.",
    model: "The simulation displays an illustrative rocket model.",
  },
  frc: {
    exhibit: exhibits[2],
    modelFile: modelFiles.frc,
    summary: "A team project building robots for the FIRST Robotics Competition.",
    model: "The simulation displays an illustrative competition robot with a wheeled chassis and an intake.",
  },
};

type Props = { params: Promise<{ project: string }> };

async function findProject({ params }: Props) {
  const { project } = await params;
  if (project === "liquid-rocketry" || project === "frc") return projects[project];
  notFound();
}

export function generateStaticParams() {
  return Object.keys(projects).map((project) => ({ project }));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { exhibit, summary } = await findProject(props);
  return { title: exhibit.title, description: summary };
}

export default async function ProjectPage(props: Props) {
  const { exhibit, summary, model, modelFile } = await findProject(props);

  return (
    <ExhibitPage exhibit={exhibit}>
      <p>{summary}</p>
      {!getPublicAsset(modelFile) && <p>{model}</p>}
    </ExhibitPage>
  );
}
