import type { Metadata } from "next";
import Link from "next/link";
import { getPublicAsset } from "../workshop/assets";
import ExhibitPage from "../workshop/exhibit-page";
import { exhibits } from "../workshop/exhibits";

export const metadata: Metadata = { title: "Résumé" };

export default function ResumePage() {
  const [resume, ...projects] = exhibits;
  const pdf = getPublicAsset("resume.pdf");
  return (
    <ExhibitPage exhibit={resume}>
      <p>Vismay Bhargav</p>
      <h2>Projects</h2>
      <ul>
        {projects.map((project) => <li key={project.id}><Link href={project.href}>{project.title}</Link></li>)}
      </ul>
      {pdf ? (
        <p><a href={pdf}>Open résumé PDF</a></p>
      ) : (
        <p>A downloadable résumé isn’t available yet.</p>
      )}
    </ExhibitPage>
  );
}
