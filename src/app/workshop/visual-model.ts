import type { ExhibitId } from "./exhibits";
import { box, cylinder, ellipsoid, plane, type Geometry, type Vector3 } from "./geometry";
import type { Physics } from "./physics";

type BufferView = { buffer: number; byteOffset: number; byteLength: number };
type Accessor = {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3";
  min?: Vector3;
  max?: Vector3;
};

type Visual = {
  name: string;
  geom?: number;
  dynamic?: boolean;
  exhibit?: ExhibitId;
  replaceable?: boolean;
  reflected?: boolean;
  castsShadows: boolean;
};

export type HitRegion = { exhibit: ExhibitId; min: Vector3; max: Vector3 };

function canvasTexture(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas textures require a 2D context");
  return { canvas, context };
}

function encodePng(canvas: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Unable to encode a model texture"));
        return;
      }
      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, "image/png");
  });
}

function checkerTexture(physics: Physics) {
  const { model, checker } = physics;
  const width = model.tex_width[checker];
  const height = model.tex_height[checker];
  const channels = model.tex_nchannel[checker];
  const offset = model.tex_adr[checker];
  const pixels: Uint8Array = model.tex_data;
  const { canvas, context } = canvasTexture(width, height);
  const image = context.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const from = offset + i * channels;
    image.data.set([pixels[from], pixels[from + 1], pixels[from + 2], 255], i * 4);
  }
  context.putImageData(image, 0, 0);
  return encodePng(canvas);
}

async function plaqueTexture(title: string) {
  const { canvas, context } = canvasTexture(512, 112);
  context.font = "500 52px Arial, sans-serif";
  const width = Math.ceil(context.measureText(title).width + 72);
  canvas.width = width;
  context.fillStyle = "#c3c5c8";
  context.fillRect(0, 0, width, canvas.height);
  context.font = "500 52px Arial, sans-serif";
  context.fillStyle = "#21262b";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(title, width / 2, canvas.height / 2);
  return { image: await encodePng(canvas), aspect: width / canvas.height };
}

function colorToLinear(value: number) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function createAsset() {
  const data: Uint8Array[] = [];
  const bufferViews: BufferView[] = [];
  const accessors: Accessor[] = [];
  const meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[] = [];
  const nodes: { mesh: number; matrix: number[]; name: string }[] = [];
  const images: { bufferView: number; mimeType: string }[] = [];
  const textures: { source: number; sampler: number }[] = [];
  const materials: { pbrMetallicRoughness: {
    baseColorFactor: number[]; roughnessFactor: number; metallicFactor: number;
    baseColorTexture?: { index: number };
  }; alphaMode?: "BLEND" }[] = [];
  const materialIds = new Map<string, number>();
  let byteLength = 0;

  function addBuffer(view: ArrayBufferView) {
    const index = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: view.byteLength });
    data.push(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    byteLength += Math.ceil(view.byteLength / 4) * 4;
    return index;
  }

  function addTexture(image: Uint8Array, repeat: boolean) {
    images.push({ bufferView: addBuffer(image), mimeType: "image/png" });
    textures.push({ source: images.length - 1, sampler: repeat ? 0 : 1 });
    return textures.length - 1;
  }

  function addMaterial(rgba: number[], roughness: number, metallic: number, texture?: number) {
    const key = `${rgba.join(",")}:${roughness}:${metallic}:${texture ?? ""}`;
    const existing = materialIds.get(key);
    if (existing !== undefined) return existing;
    const index = materials.length;
    materials.push({
      pbrMetallicRoughness: {
        baseColorFactor: [...rgba.slice(0, 3).map(colorToLinear), rgba[3]],
        roughnessFactor: roughness,
        metallicFactor: metallic,
        ...(texture === undefined ? {} : { baseColorTexture: { index: texture } }),
      },
      ...(rgba[3] < 1 ? { alphaMode: "BLEND" as const } : {}),
    });
    materialIds.set(key, index);
    return index;
  }

  function addMesh(geometry: Geometry, matrix: number[], name: string, material: number) {
    const largeMesh = geometry.positions.length / 3 > 65_535;
    const indexData = largeMesh ? new Uint32Array(geometry.indices) : new Uint16Array(geometry.indices);
    const indices = accessors.push({
      bufferView: addBuffer(indexData),
      count: indexData.length, componentType: largeMesh ? 5125 : 5123, type: "SCALAR",
    }) - 1;

    const min: Vector3 = [Infinity, Infinity, Infinity];
    const max: Vector3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < geometry.positions.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis], geometry.positions[i]);
      max[axis] = Math.max(max[axis], geometry.positions[i]);
    }

    const attributes: Record<string, number> = {
      POSITION: accessors.push({
        bufferView: addBuffer(new Float32Array(geometry.positions)),
        count: geometry.positions.length / 3, componentType: 5126, type: "VEC3", min, max,
      }) - 1,
      NORMAL: accessors.push({
        bufferView: addBuffer(new Float32Array(geometry.normals)),
        count: geometry.normals.length / 3, componentType: 5126, type: "VEC3",
      }) - 1,
    };
    if (geometry.uvs) {
      attributes.TEXCOORD_0 = accessors.push({
        bufferView: addBuffer(new Float32Array(geometry.uvs)),
        count: geometry.uvs.length / 2, componentType: 5126, type: "VEC2",
      }) - 1;
    }

    const mesh = meshes.push({ primitives: [{ attributes, indices, material }] }) - 1;
    nodes.push({ mesh, matrix, name });
    return mesh;
  }

  function addReflection(mesh: number, matrix: number[], name: string) {
    nodes.push({ mesh, matrix: reflectMatrix(matrix), name });
  }

  function binary() {
    const json = new TextEncoder().encode(JSON.stringify({
      asset: { version: "2.0", generator: "MuJoCo portfolio" },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      buffers: [{ byteLength }], bufferViews, accessors, meshes, nodes, images, textures, materials,
      samplers: [
        { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
        { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 },
      ],
    }));
    const jsonLength = Math.ceil(json.length / 4) * 4;
    const output = new Uint8Array(28 + jsonLength + byteLength);
    const header = new DataView(output.buffer);
    header.setUint32(0, 0x46546c67, true); // glTF
    header.setUint32(4, 2, true);
    header.setUint32(8, output.length, true);
    header.setUint32(12, jsonLength, true);
    header.setUint32(16, 0x4e4f534a, true); // JSON
    output.fill(0x20, 20, 20 + jsonLength);
    output.set(json, 20);
    header.setUint32(20 + jsonLength, byteLength, true);
    header.setUint32(24 + jsonLength, 0x004e4942, true); // BIN
    data.forEach((bytes, i) => output.set(bytes, 28 + jsonLength + bufferViews[i].byteOffset));
    return output;
  }

  return { addTexture, addMaterial, addMesh, addReflection, binary };
}

export function reflectMatrix(matrix: number[]) {
  // Mirror the world-space Z row of a column-major transform across the floor.
  const reflected = matrix.slice();
  for (let i = 2; i < 16; i += 4) reflected[i] = -reflected[i];
  return reflected;
}

export function geomMatrix(geom: number, physics: Physics) {
  const matrix: Float64Array = physics.data.geom_xmat;
  const position: Float64Array = physics.data.geom_xpos;
  const i = geom * 9;
  const p = geom * 3;
  // MuJoCo stores the rotation in row-major order. Filament takes columns.
  return [
    matrix[i], matrix[i + 3], matrix[i + 6], 0,
    matrix[i + 1], matrix[i + 4], matrix[i + 7], 0,
    matrix[i + 2], matrix[i + 5], matrix[i + 8], 0,
    position[p], position[p + 1], position[p + 2], 1,
  ];
}

function mujocoMesh(model: Physics["model"], id: number): Geometry {
  const geometry: Geometry = { positions: [], normals: [], indices: [] };
  const vertices: Float32Array = model.mesh_vert;
  const normals: Float32Array = model.mesh_normal;
  const faces: Int32Array = model.mesh_face;
  const faceNormals: Int32Array = model.mesh_facenormal;
  const firstVertex: number = model.mesh_vertadr[id];
  const firstNormal: number = model.mesh_normaladr[id];
  const firstCorner: number = model.mesh_faceadr[id] * 3;
  const lastCorner: number = firstCorner + model.mesh_facenum[id] * 3;
  const normalCount: number = model.mesh_normalnum[id];
  const corners = new Map<number, number>();

  // A face corner can refer to a distinct normal at a shared position.
  for (let i = firstCorner; i < lastCorner; i++) {
    const vertex = faces[i];
    const normal = faceNormals[i];
    const key = vertex * normalCount + normal;
    let index = corners.get(key);
    if (index === undefined) {
      index = geometry.positions.length / 3;
      corners.set(key, index);
      const p = (firstVertex + vertex) * 3;
      const n = (firstNormal + normal) * 3;
      geometry.positions.push(vertices[p], vertices[p + 1], vertices[p + 2]);
      geometry.normals.push(normals[n], normals[n + 1], normals[n + 2]);
    }
    geometry.indices.push(index);
  }
  return geometry;
}

export async function buildVisualModel(physics: Physics) {
  const asset = createAsset();
  const checker = asset.addTexture(await checkerTexture(physics), true);
  const visuals: Visual[] = [];
  const plaquesHitRegions: HitRegion[] = [];
  const { model, stands, geomTypes } = physics;
  const geomSize: Float64Array = model.geom_size;
  const rgba: Float32Array = model.geom_rgba;
  const groups: Int32Array = model.geom_group;
  const types: Int32Array = model.geom_type;
  const bodies: Int32Array = model.geom_bodyid;
  const materialIds: Int32Array = model.geom_matid;
  const meshIds: Int32Array = model.geom_dataid;
  const materialColors: Float32Array = model.mat_rgba;

  for (let i = 0; i < model.ngeom; i++) {
    if (groups[i] === 3 || rgba[i * 4 + 3] === 0) continue;
    const [x, y, z] = geomSize.subarray(i * 3, i * 3 + 3);
    const type = types[i];
    const mat = materialIds[i];
    let geometry: Geometry;
    const isFloor = type === geomTypes.mjGEOM_PLANE.value;
    if (isFloor) geometry = plane(
      [x, 0, 0], [0, y, 0], [0, 0, 1],
      x * model.mat_texrepeat[mat * 2], y * model.mat_texrepeat[mat * 2 + 1],
    );
    else if (type === geomTypes.mjGEOM_BOX.value) geometry = box(x, y, z);
    else if (type === geomTypes.mjGEOM_CYLINDER.value) geometry = cylinder(x, y);
    else if (type === geomTypes.mjGEOM_CAPSULE.value) geometry = ellipsoid(x, x, x, y);
    else if (type === geomTypes.mjGEOM_SPHERE.value) geometry = ellipsoid(x, x, x);
    else if (type === geomTypes.mjGEOM_ELLIPSOID.value) geometry = ellipsoid(x, y, z);
    else if (type === geomTypes.mjGEOM_MESH.value) geometry = mujocoMesh(model, meshIds[i]);
    else continue;

    const name = `geom-${i}`;
    const stand = stands.find(({ body }) => body === bodies[i]);
    const translation = geomMatrix(i, physics);
    const roughness: number = mat >= 0 ? model.mat_roughness[mat] : 0.58;
    const metallic: number = mat >= 0 ? model.mat_metallic[mat] : 0;
    const color = groups[i] === 2 && mat >= 0 ? materialColors.subarray(mat * 4, mat * 4 + 4) : rgba.subarray(i * 4, i * 4 + 4);
    const material = isFloor
      ? asset.addMaterial([0.94, 0.94, 0.94, 1 - physics.reflectance], roughness, metallic, checker)
      : asset.addMaterial(Array.from(color), roughness, metallic);
    const mesh = asset.addMesh(geometry, translation, name, material);
    const visual = {
      name,
      geom: i,
      dynamic: groups[i] === 2,
      exhibit: stand?.exhibit.id,
      replaceable: Boolean(stand && translation[14] > 0.27),
      castsShadows: !isFloor,
    };
    visuals.push(visual);
    if (!isFloor && physics.reflectance > 0) {
      const mirrored = `reflection-${name}`;
      asset.addReflection(mesh, translation, mirrored);
      visuals.push({ ...visual, name: mirrored, reflected: true, castsShadows: false });
    }
  }

  const plaques = await Promise.all(stands.map(({ exhibit }) => plaqueTexture(exhibit.title)));
  stands.forEach(({ exhibit, x, y, radius }, index) => {
    const { image, aspect } = plaques[index];
    const incline = Math.PI / 3.4;
    const halfHeight = 0.135;
    const halfWidth = halfHeight * aspect;
    const centerY = y - radius + 0.02;
    const centerZ = 0.235;
    const geometry = plane(
      [halfWidth, 0, 0],
      [0, halfHeight * Math.cos(incline), halfHeight * Math.sin(incline)],
      [0, -Math.sin(incline), Math.cos(incline)],
    );
    const name = `plaque-${exhibit.id}`;
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, centerY, centerZ, 1];
    const mesh = asset.addMesh(geometry, matrix, name, asset.addMaterial([1, 1, 1, 1], 0.72, 0, asset.addTexture(image, false)));
    visuals.push({ name, exhibit: exhibit.id, castsShadows: false });
    if (physics.reflectance > 0) {
      const mirrored = `reflection-${name}`;
      asset.addReflection(mesh, matrix, mirrored);
      visuals.push({ name: mirrored, reflected: true, castsShadows: false });
    }
    const depth = halfHeight * Math.cos(incline);
    const height = halfHeight * Math.sin(incline);
    plaquesHitRegions.push({
      exhibit: exhibit.id,
      min: [x - halfWidth, centerY - depth, centerZ - height],
      max: [x + halfWidth, centerY + depth, centerZ + height],
    });
  });

  return { bytes: asset.binary(), visuals, plaquesHitRegions };
}
