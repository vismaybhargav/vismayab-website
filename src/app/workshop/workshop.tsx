"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { exhibits, type ProjectModels } from "./exhibits";
import type { createScene } from "./scene";

type ViewerState = "loading" | "ready" | "unavailable";

export default function Simulation({ models }: { models: ProjectModels }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<ViewerState>("loading");
  const [nearby, setNearby] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let scene: Awaited<ReturnType<typeof createScene>> | undefined;

    async function launch(viewport: HTMLCanvasElement) {
      const { createScene } = await import("./scene");
      if (controller.signal.aborted) return;
      scene = await createScene(viewport, {
        models,
        signal: controller.signal,
        onNearby: (exhibit) => setNearby(exhibit ? `Press E to open ${exhibit.title}` : ""),
        onOpen: (exhibit) => router.push(exhibit.href),
        onContextLost: () => setState("unavailable"),
      });
      if (controller.signal.aborted) scene.dispose();
      else setState("ready");
    }

    if (canvas.current) {
      void launch(canvas.current).catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Unable to start the MuJoCo simulation", error);
        setState("unavailable");
      });
    }

    return () => {
      controller.abort();
      scene?.dispose();
    };
  }, [models, router]);

  return (
    <main className="simulation" data-state={state}>
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="MuJoCo portfolio simulation"
        aria-describedby="simulation-controls"
      />
      <p id="simulation-controls" className="visually-hidden">
        Use WASD or the arrow keys to move. Press E near an exhibit to open it and R to reset the scene.
        The camera follows the robot. Drag to orbit and scroll to zoom.
        On touchscreens, tap the floor to move, tap an exhibit to open it, or pinch to zoom.
      </p>
      <p className={state === "ready" ? "visually-hidden" : "simulation-status"} role="status">
        {state === "loading" ? "Loading MuJoCo…" : state === "unavailable" ? "The simulation is unavailable." : nearby}
      </p>
      <nav className="simulation-links" aria-label="Exhibits">
        {exhibits.map((exhibit) => <Link key={exhibit.id} href={exhibit.href}>{exhibit.title}</Link>)}
      </nav>
      <noscript><style>{`.simulation-links { clip-path: none; width: auto; height: auto; overflow: visible; } .simulation-status { display: none; }`}</style></noscript>
    </main>
  );
}
