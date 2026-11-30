export const exhibits = [
  { id: "resume", title: "Résumé", href: "/resume" },
  { id: "rocketry", title: "Liquid Rocketry", href: "/projects/liquid-rocketry" },
  { id: "frc", title: "FRC Robots", href: "/projects/frc" },
] as const;

export type Exhibit = (typeof exhibits)[number];
export type ExhibitId = Exhibit["id"];
export type ProjectModels = Record<Exclude<ExhibitId, "resume">, string | null>;
