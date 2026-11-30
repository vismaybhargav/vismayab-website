export type Vector3 = [number, number, number];

export type Geometry = {
  positions: number[];
  normals: number[];
  indices: number[];
  uvs?: number[];
};

function addQuad(
  mesh: Geometry, center: Vector3, u: Vector3, v: Vector3, normal: Vector3,
) {
  const first = mesh.positions.length / 3;
  for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    mesh.positions.push(
      center[0] + s * u[0] + t * v[0],
      center[1] + s * u[1] + t * v[1],
      center[2] + s * u[2] + t * v[2],
    );
    mesh.normals.push(...normal);
  }
  mesh.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

export function plane(u: Vector3, v: Vector3, normal: Vector3, repeatX = 1, repeatY = 1): Geometry {
  const mesh = { positions: [], normals: [], indices: [], uvs: [0, repeatY, repeatX, repeatY, repeatX, 0, 0, 0] };
  addQuad(mesh, [0, 0, 0], u, v, normal);
  return mesh;
}

export function box(x: number, y: number, z: number): Geometry {
  const mesh = { positions: [], normals: [], indices: [] };
  addQuad(mesh, [x, 0, 0], [0, y, 0], [0, 0, z], [1, 0, 0]);
  addQuad(mesh, [-x, 0, 0], [0, -y, 0], [0, 0, z], [-1, 0, 0]);
  addQuad(mesh, [0, y, 0], [-x, 0, 0], [0, 0, z], [0, 1, 0]);
  addQuad(mesh, [0, -y, 0], [x, 0, 0], [0, 0, z], [0, -1, 0]);
  addQuad(mesh, [0, 0, z], [x, 0, 0], [0, y, 0], [0, 0, 1]);
  addQuad(mesh, [0, 0, -z], [-x, 0, 0], [0, y, 0], [0, 0, -1]);
  return mesh;
}

const segments = 28;
const circle = Array.from({ length: segments + 1 }, (_, i) => {
  const angle = i * 2 * Math.PI / segments;
  return [Math.cos(angle), Math.sin(angle)];
});

function connectRing(mesh: Geometry, ring: number) {
  const lower = (ring - 1) * (segments + 1);
  const upper = ring * (segments + 1);
  for (let i = 0; i < segments; i++) {
    mesh.indices.push(lower + i, lower + i + 1, upper + i, lower + i + 1, upper + i + 1, upper + i);
  }
}

export function cylinder(radius: number, halfLength: number): Geometry {
  const mesh: Geometry = { positions: [], normals: [], indices: [] };
  for (const end of [-1, 1]) {
    for (const [x, y] of circle) {
      mesh.positions.push(x * radius, y * radius, end * halfLength);
      mesh.normals.push(x, y, 0);
    }
  }
  connectRing(mesh, 1);

  for (const end of [-1, 1]) {
    const center = mesh.positions.length / 3;
    mesh.positions.push(0, 0, end * halfLength);
    mesh.normals.push(0, 0, end);
    for (const [x, y] of circle) {
      mesh.positions.push(x * radius, y * radius, end * halfLength);
      mesh.normals.push(0, 0, end);
    }
    for (let i = 1; i <= segments; i++) {
      const a = center + i;
      const b = center + i + 1;
      mesh.indices.push(center, end > 0 ? a : b, end > 0 ? b : a);
    }
  }

  return mesh;
}

export function ellipsoid(rx: number, ry: number, rz: number, halfLength = 0): Geometry {
  const mesh: Geometry = { positions: [], normals: [], indices: [] };
  const hemisphereRows = 8;
  const rows = 2 * hemisphereRows + (halfLength ? 1 : 0);

  for (let i = 0; i <= rows; i++) {
    const upper = i > hemisphereRows;
    const row = upper && halfLength ? i - 1 : i;
    const angle = (row / hemisphereRows - 1) * Math.PI / 2;
    const radial = Math.cos(angle);
    const height = Math.sin(angle);

    for (const [x, y] of circle) {
      mesh.positions.push(rx * radial * x, ry * radial * y, rz * height + (upper ? halfLength : -halfLength));
      const nx = radial * x / rx;
      const ny = radial * y / ry;
      const nz = height / rz;
      const length = Math.hypot(nx, ny, nz);
      mesh.normals.push(nx / length, ny / length, nz / length);
    }
    if (i > 0) connectRing(mesh, i);
  }
  return mesh;
}
