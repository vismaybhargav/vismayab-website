import type { Exhibit, ExhibitId, ProjectModels } from "./exhibits";
import type { Vector3 } from "./geometry";
import { fetchModelFiles } from "./model-files";
import { createPhysics } from "./physics";
import { createRenderer } from "./viewer-renderer";

type Point = { x: number; y: number };
type SceneOptions = {
  models: ProjectModels;
  signal: AbortSignal;
  onNearby: (exhibit: Exhibit | undefined) => void;
  onOpen: (exhibit: Exhibit) => void;
  onContextLost: () => void;
};

const directions: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const defaultAzimuth = -78 * Math.PI / 180;
const defaultElevation = 18 * Math.PI / 180;
const fov = 40;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export async function createScene(canvas: HTMLCanvasElement, options: SceneOptions) {
  const physics = await createPhysics(fetchModelFiles(options.signal), options.signal);

  let renderer: Awaited<ReturnType<typeof createRenderer>>;
  try {
    renderer = await createRenderer(canvas, physics, options.signal);
  } catch (error) {
    physics.dispose();
    throw error;
  }

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const keys = new Set<string>();
  const touches = new Map<number, Point>();
  let azimuth = defaultAzimuth;
  let elevation = defaultElevation;
  let zoom = 1;
  let followX = physics.x;
  let followY = physics.y;
  let eye: Vector3 = [0, 0, 0];
  let aspect = 1;
  let drag: { id: number; first: Point; last: Point; moved: boolean } | undefined;
  let suppressClick = false;
  let pointerType = "";
  let pinchDistance = 0;
  let destination: { points: Point[]; exhibit?: Exhibit } | undefined;
  let nearby: Exhibit | undefined;
  let navigating = false;
  let lost = false;
  let redraw = true;
  let resizeFrames = 0;
  let settleUntil = 0;
  let stillSince = 0;
  let frame = 0;
  let lastTime = 0;

  function updateCamera() {
    const distance = Math.max(10.3, 11.6 / (2 * Math.tan(fov * Math.PI / 360) * aspect)) * zoom;
    const horizontal = distance * Math.cos(elevation);
    const lead = Math.min(distance * 0.24, 2.55);
    const c = Math.cos(azimuth);
    const s = Math.sin(azimuth);
    const target: Vector3 = [followX - c * lead, followY - s * lead, 0.75];
    eye = [
      target[0] + c * horizontal,
      target[1] + s * horizontal,
      target[2] + Math.sin(elevation) * distance,
    ];
    renderer.lookAt(eye, target);
    redraw = true;
  }

  function resize() {
    const scale = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    aspect = width / height;
    renderer.resize(width, height, fov);
    resizeFrames = 2;
    updateCamera();
  }

  function open(exhibit: Exhibit) {
    if (navigating || lost) return;
    navigating = true;
    destination = undefined;
    keys.clear();
    options.onOpen(exhibit);
  }

  function approach(id: ExhibitId) {
    const stand = physics.stands.find(({ exhibit }) => exhibit.id === id);
    if (!stand) return;
    if (nearby === stand.exhibit || motion.matches) {
      open(stand.exhibit);
      return;
    }

    // The three stands share a row. Move into the aisle before crossing it.
    const clearance = 1.58;
    const aisle = stand.y + (physics.y < stand.y ? -clearance : clearance);
    const points = [{ x: stand.x, y: aisle }];
    if (Math.abs(physics.y - stand.y) < clearance) points.unshift({ x: physics.x, y: aisle });
    destination = { points, exhibit: stand.exhibit };
    stillSince = 0;
  }

  function reset() {
    destination = undefined;
    keys.clear();
    physics.reset();
    renderer.syncPose();
    nearby = undefined;
    options.onNearby(undefined);
    azimuth = defaultAzimuth;
    elevation = defaultElevation;
    zoom = 1;
    followX = physics.x;
    followY = physics.y;
    updateCamera();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (lost || navigating || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.closest("a, button, input, textarea, select, [contenteditable]")) return;

    if (directions[event.code]) {
      event.preventDefault();
      keys.add(event.code);
      destination = undefined;
    } else if (event.code === "KeyE" && nearby && !event.repeat) {
      event.preventDefault();
      open(nearby);
    } else if (event.code === "KeyR" && !event.repeat) {
      event.preventDefault();
      reset();
    }
  }

  function onKeyUp(event: KeyboardEvent) {
    keys.delete(event.code);
  }

  function clearInput() {
    keys.clear();
    touches.clear();
    pinchDistance = 0;
    drag = undefined;
  }

  function pointerRay(event: MouseEvent): Vector3 {
    const bounds = canvas.getBoundingClientRect();
    const u = 2 * (event.clientX - bounds.left) / bounds.width - 1;
    const v = 1 - 2 * (event.clientY - bounds.top) / bounds.height;
    const halfFov = Math.tan(fov * Math.PI / 360);
    const horizontal = u * aspect * halfFov;
    const vertical = v * halfFov;
    const c = Math.cos(azimuth);
    const s = Math.sin(azimuth);
    const rise = Math.sin(elevation);
    const run = Math.cos(elevation);
    const rayX = -c * run - s * horizontal - c * rise * vertical;
    const rayY = -s * run + c * horizontal - s * rise * vertical;
    const rayZ = -rise + run * vertical;
    const length = Math.hypot(rayX, rayY, rayZ);
    return [rayX / length, rayY / length, rayZ / length];
  }

  function floorPoint(ray: Vector3) {
    if (ray[2] >= -0.001) return;
    const distance = -eye[2] / ray[2];
    return {
      x: clamp(eye[0] + distance * ray[0], -5.9, 5.9),
      y: clamp(eye[1] + distance * ray[1], -3.74, 3.74),
    };
  }

  function touchDistance() {
    if (touches.size < 2) return 0;
    const [first, second] = touches.values();
    return Math.hypot(first.x - second.x, first.y - second.y);
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || lost) return;
    const point = { x: event.clientX, y: event.clientY };
    if (event.pointerType === "touch") {
      touches.set(event.pointerId, point);
      if (touches.size >= 2) {
        drag = undefined;
        suppressClick = true;
        pinchDistance = touchDistance();
        return;
      }
    }
    if (!event.isPrimary) return;
    canvas.focus({ preventScroll: true });
    suppressClick = false;
    pointerType = event.pointerType;
    drag = { id: event.pointerId, first: point, last: point, moved: false };
  }

  function onPointerMove(event: PointerEvent) {
    if (lost || navigating) return;
    const point = { x: event.clientX, y: event.clientY };
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, point);
      if (touches.size >= 2) {
        const distance = touchDistance();
        if (pinchDistance > 0 && distance > 0) {
          zoom = clamp(zoom * pinchDistance / distance, 0.46, 2.05);
          updateCamera();
        }
        pinchDistance = distance;
        return;
      }
    }
    if (drag?.id !== event.pointerId) {
      if (event.pointerType === "mouse") canvas.style.cursor = renderer.pick(eye, pointerRay(event)) ? "pointer" : "";
      return;
    }
    if (event.pointerType === "mouse" && !(event.buttons & 1)) {
      drag = undefined;
      return;
    }
    drag.moved ||= Math.hypot(point.x - drag.first.x, point.y - drag.first.y) > 5;
    if (drag.moved) {
      if (!canvas.hasPointerCapture(event.pointerId)) canvas.setPointerCapture(event.pointerId);
      azimuth -= (point.x - drag.last.x) * 0.0075;
      elevation = clamp(elevation + (point.y - drag.last.y) * 0.0075, 0.08, 1.36);
      updateCamera();
    }
    drag.last = point;
  }

  function onPointerUp(event: PointerEvent) {
    if (touches.delete(event.pointerId)) pinchDistance = touchDistance();
    if (drag?.id !== event.pointerId) return;
    suppressClick = drag.moved;
    drag = undefined;
  }

  function onClick(event: MouseEvent) {
    if (suppressClick || lost || navigating) return;

    const ray = pointerRay(event);
    const exhibit = renderer.pick(eye, ray);
    if (exhibit) {
      approach(exhibit);
    } else if (pointerType === "touch") {
      const floor = floorPoint(ray);
      if (floor) {
        destination = { points: [floor] };
        stillSince = 0;
      }
    }
  }

  function onPointerCancel(event: PointerEvent) {
    if (touches.delete(event.pointerId)) pinchDistance = touchDistance();
    if (drag?.id === event.pointerId) drag = undefined;
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    if (lost) return;
    zoom = clamp(zoom * Math.exp(clamp(event.deltaY, -160, 160) * 0.0018), 0.46, 2.05);
    updateCamera();
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    lost = true;
    options.onContextLost();
  }

  function drive() {
    let horizontal = 0;
    let forward = 0;
    for (const code of keys) {
      horizontal += directions[code][0];
      forward += directions[code][1];
    }
    horizontal = clamp(horizontal, -1, 1);
    forward = clamp(forward, -1, 1);
    const length = Math.hypot(horizontal, forward) || 1;
    const s = Math.sin(azimuth);
    const c = Math.cos(azimuth);
    return {
      x: (-s * horizontal - c * forward) / length * 3.2,
      y: (c * horizontal - s * forward) / length * 3.2,
    };
  }

  function walkTo(path: NonNullable<typeof destination>) {
    const next = path.points[0];
    const dx = next.x - physics.x;
    const dy = next.y - physics.y;
    const distance = Math.hypot(dx, dy);

    if (distance < 0.16) {
      path.points.shift();
      if (!path.points.length) {
        destination = undefined;
        if (path.exhibit) open(path.exhibit);
      }
      return { x: 0, y: 0 };
    }

    const speed = Math.min(3.5, distance * 6);
    return { x: dx / (distance || 1) * speed, y: dy / (distance || 1) * speed };
  }

  function animate(now: number) {
    if (lost || options.signal.aborted) return;
    frame = window.requestAnimationFrame(animate);
    const seconds = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
    lastTime = now;

    if (!navigating) {
      const command = destination ? walkTo(destination) : drive();
      if (command.x || command.y) settleUntil = now + 650;
      if (now < settleUntil && physics.step(seconds, command.x, command.y, !motion.matches)) {
        renderer.syncPose();
        redraw = true;
        if (destination && physics.speed < 0.03) {
          stillSince ||= now;
          if (now - stillSince > 650) destination = undefined;
        } else {
          stillSince = 0;
        }
        const exhibit = physics.stands.find((stand) =>
          Math.hypot(stand.x - physics.x, stand.y - physics.y) < stand.radius + 0.63,
        )?.exhibit;
        if (nearby !== exhibit) {
          nearby = exhibit;
          options.onNearby(exhibit);
        }
      }
    }

    const dx = physics.x - followX;
    const dy = physics.y - followY;
    if (Math.hypot(dx, dy) > 0.001) {
      const blend = motion.matches ? 1 : 1 - Math.exp(-seconds * 9);
      followX += dx * blend;
      followY += dy * blend;
      updateCamera();
    }

    if (redraw || resizeFrames > 0) {
      redraw = !renderer.draw();
      if (!redraw && resizeFrames > 0) resizeFrames--;
    }
  }

  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", clearInput);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("webglcontextlost", onContextLost);
  renderer.loadReplacements(options.models, () => { redraw = true; });
  frame = window.requestAnimationFrame(animate);

  return {
    dispose() {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearInput);
      document.removeEventListener("visibilitychange", clearInput);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      renderer.dispose();
      physics.dispose();
    },
  };
}
