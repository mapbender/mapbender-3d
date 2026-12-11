import { ScenegraphLayer } from "@deck.gl/mesh-layers";
import { Buffer } from "@luma.gl/core";
import { GroupNode, ModelNode, Model } from "@luma.gl/engine";
import { Matrix4 } from "@math.gl/core";
import { postProcessGLTF } from "@loaders.gl/gltf";
import { compareSnapTargets, findMeshEdgeSnaps, type MeshSnapTarget } from "../utils/rulerPicking";
import { getMeshEdgePickPass, registerMeshPickEdges } from "../utils/meshEdgePicking";

type MeshPrimitive = {
  name?: string;
  mode?: number;
  attributes: { POSITION?: { value: ArrayLike<number>; size?: number; components?: number; normalized?: boolean } };
  indices?: { value: ArrayLike<number> };
};

const measurementWireframe = {
  name: "measurementWireframe",
  vs: `uniform measurementWireframeUniforms {
    float enabled;
    float pickBase;
    float edgeCount;
    float depthOnly;
  } measurementWireframe;`,
  fs: `uniform measurementWireframeUniforms {
    float enabled;
    float pickBase;
    float edgeCount;
    float depthOnly;
  } measurementWireframe;`,
  uniformTypes: { enabled: "f32" as const, pickBase: "f32" as const, edgeCount: "f32" as const, depthOnly: "f32" as const },
  defaultUniforms: { enabled: 0, pickBase: 0, edgeCount: 0, depthOnly: 0 },
};

const edgePickingVertexShader = `#version 300 es
in vec3 positions;
in vec3 instancePositions;
in vec3 instancePositions64Low;
in vec3 instanceModelMatrixCol0;
in vec3 instanceModelMatrixCol1;
in vec3 instanceModelMatrixCol2;
in vec3 instanceTranslation;
flat out vec3 edgeColor;
void main() {
  mat3 instanceMatrix = mat3(instanceModelMatrixCol0, instanceModelMatrixCol1, instanceModelMatrixCol2);
  float pixels = project_size_to_pixel(scenegraph.sizeScale);
  float ratio = pixels == 0.0 ? 0.0 : clamp(pixels, scenegraph.sizeMinPixels, scenegraph.sizeMaxPixels) / pixels;
  vec3 local = instanceMatrix * (scenegraph.sceneModelMatrix * vec4(positions, 1.0)).xyz;
  local = local * scenegraph.sizeScale * ratio + instanceTranslation;
  vec4 commonPosition;
  if (scenegraph.composeModelMatrix > 0.5) {
    gl_Position = project_position_to_clipspace(instancePositions + local, instancePositions64Low, vec3(0.0), commonPosition);
  } else {
    gl_Position = project_position_to_clipspace(instancePositions, instancePositions64Low, project_size(local), commonPosition);
  }
  gl_Position.z -= 0.00001 * gl_Position.w;
  int id = int(measurementWireframe.pickBase) + gl_VertexID / 2 + gl_InstanceID * int(measurementWireframe.edgeCount);
  edgeColor = vec3(float(id & 255), float((id >> 8) & 255), float((id >> 16) & 255)) / 255.0;
}`;

const edgePickingFragmentShader = `#version 300 es
precision highp float;
flat in vec3 edgeColor;
out vec4 fragColor;
void main() {
  fragColor = vec4(edgeColor, 1.0);
}`;

type EdgePickModel = { model: Model; positions: Buffer; indices: Uint32Array; primitive: MeshPrimitive };

export function triangleEdgeIndices(indices: ArrayLike<number>): Uint32Array {
  const edges = new Uint32Array(Math.floor(indices.length / 3) * 6);
  for (let triangle = 0; triangle < Math.floor(indices.length / 3); triangle++) {
    const offset = triangle * 3;
    edges.set([
      indices[offset], indices[offset + 1],
      indices[offset + 1], indices[offset + 2],
      indices[offset + 2], indices[offset],
    ], triangle * 6);
  }
  return edges;
}

export default class MeasurementScenegraphLayer extends ScenegraphLayer<unknown, { meshMeasurement: boolean }> {
  static layerName = "MeasurementScenegraphLayer";
  static defaultProps = { ...ScenegraphLayer.defaultProps, meshMeasurement: false };

  declare state: ScenegraphLayer["state"] & {
    wireframeBuffers: Map<Model, Buffer>;
    edgePickModels: Map<Model, EdgePickModel>;
  };

  initializeState() {
    super.initializeState();
    this.setState({ wireframeBuffers: new Map<Model, Buffer>(), edgePickModels: new Map<Model, EdgePickModel>() });
  }

  getShaders() {
    const shaders = super.getShaders();
    return {
      ...shaders,
      modules: [...shaders.modules, measurementWireframe],
      inject: {
        ...shaders.inject,
        "vs:DECKGL_FILTER_GL_POSITION": "position.z -= measurementWireframe.enabled * 0.00001 * position.w;",
        "fs:DECKGL_FILTER_COLOR": "if (measurementWireframe.depthOnly > 0.5) { color = vec4(0.0, 0.0, 0.0, 1.0); } else if (measurementWireframe.enabled > 0.5) { color = vec4(0.05, 1.0, 0.85, 0.85); }",
      },
    };
  }

  getEdgeSnaps(screen: { x: number; y: number }): MeshSnapTarget[] {
    if (!this.props.meshMeasurement) return [];
    const input = this.props.scenegraph;
    if (!input || typeof input !== "object") return [];
    const gltf = ("json" in input
      ? postProcessGLTF(input as Parameters<typeof postProcessGLTF>[0])
      : input) as { meshes?: { name?: string; id?: string; primitives: MeshPrimitive[] }[] };
    const meshPrimitives = new Map<string, MeshPrimitive[]>();
    for (const mesh of gltf.meshes ?? []) {
      meshPrimitives.set(mesh.name || mesh.id || "", mesh.primitives);
    }
    const primitives = new Map<Model, MeshPrimitive>();
    // GroupNode.traverse only visits leaves, so walk the mesh groups explicitly.
    const collect = (group: GroupNode) => {
      const source = meshPrimitives.get(group.id);
      group.children.forEach((child, index) => {
        if (child instanceof GroupNode) collect(child);
        else if (child instanceof ModelNode && source?.[index]) primitives.set(child.model, source[index]);
      });
    };
    if (this.state.scenegraph) collect(this.state.scenegraph);
    const viewport = this.context.viewport;
    const candidates: MeshSnapTarget[] = [];
    this.state.scenegraph?.traverse((node, { worldMatrix }) => {
      if (!(node instanceof ModelNode)) return;
      const primitive = primitives.get(node.model);
      if (!primitive || (primitive.mode ?? 4) !== 4 || node.instanceMatrices) return;
      const positions = primitive.attributes.POSITION;
      if (!positions || positions.normalized) return;
      const size = positions.size ?? positions.components ?? 3;
      const matrix = new Matrix4(worldMatrix);
      const vertices: number[][] = [];
      for (let offset = 0; offset + 2 < positions.value.length; offset += size) {
        const local = matrix.transformAsPoint([
          positions.value[offset], positions.value[offset + 1], positions.value[offset + 2],
        ]);
        vertices.push(this.projectPosition(Array.from(local), { viewport, autoOffset: false }));
      }
      candidates.push(...findMeshEdgeSnaps(vertices, primitive.indices?.value, viewport, screen));
    });
    return candidates.sort(compareSnapTargets);
  }

  private drawPickEdges() {
    const input = this.props.scenegraph;
    if (!input || typeof input !== "object" || !this.state.scenegraph) return;
    const gltf = ("json" in input
      ? postProcessGLTF(input as Parameters<typeof postProcessGLTF>[0])
      : input) as { meshes?: { name?: string; id?: string; primitives: MeshPrimitive[] }[] };
    const primitives = new Map((gltf.meshes ?? []).map(mesh => [mesh.name || mesh.id || "", mesh.primitives]));
    const models = new Map<Model, MeshPrimitive>();
    const collect = (group: GroupNode) => {
      const source = primitives.get(group.id);
      group.children.forEach((child, index) => {
        if (child instanceof GroupNode) collect(child);
        else if (child instanceof ModelNode && source?.[index]) models.set(child.model, source[index]);
      });
    };
    collect(this.state.scenegraph);
    for (const [source, entry] of this.state.edgePickModels) {
      if (this.state.models.includes(source)) continue;
      entry.model.destroy();
      entry.positions.destroy();
      this.state.edgePickModels.delete(source);
    }
    const viewport = this.context.viewport;
    this.state.scenegraph.traverse((node, { worldMatrix }) => {
      if (!(node instanceof ModelNode)) return;
      const source = node.model;
      const primitive = models.get(source);
      const attribute = primitive?.attributes.POSITION;
      if (!primitive || !attribute || attribute.normalized || (primitive.mode ?? 4) !== 4) return;
      let entry = this.state.edgePickModels.get(source);
      if (!entry) {
        const size = attribute.size ?? attribute.components ?? 3;
        const indices = triangleEdgeIndices(primitive.indices?.value ?? Uint32Array.from(
          { length: attribute.value.length / size }, (_, index) => index,
        ));
        const expanded = new Float32Array(indices.length * 3);
        indices.forEach((vertex, index) => {
          for (let axis = 0; axis < 3; axis++) expanded[index * 3 + axis] = attribute.value[vertex * size + axis];
        });
        const positions = this.context.device.createBuffer({ data: expanded });
        const model = new Model(this.context.device, {
          id: `${this.id}-edge-picking`,
          vs: edgePickingVertexShader,
          fs: edgePickingFragmentShader,
          shaderInputs: source.shaderInputs,
          topology: "line-list",
          isInstanced: true,
          disableWarnings: true,
          bufferLayout: [
            ...this.getAttributeManager()!.getBufferLayouts(),
            { name: "positions", format: "float32x3" },
          ],
          attributes: { positions },
          vertexCount: indices.length,
          parameters: { depthCompare: "less-equal", depthWriteEnabled: true, blend: false },
        });
        entry = { model, positions, indices, primitive };
        this.state.edgePickModels.set(source, entry);
      }
      const current = entry;
      const count = current.indices.length / 2;
      const matrix = new Matrix4(worldMatrix);
      const base = registerMeshPickEdges(count * this.getNumInstances(), (index, screen) => {
        const edgeIndex = index % count;
        const instance = Math.floor(index / count);
        const attributes = this.getAttributeManager()!.getAttributes();
        const instanceMatrix = attributes.instanceModelMatrix.value;
        const instancePositions = attributes.instancePositions.value;
        const transformOffset = instance * 12;
        const positionOffset = instance * 3;
        const size = attribute.size ?? attribute.components ?? 3;
        const vertices = [0, 1].map(endpoint => {
          const offset = current.indices[edgeIndex * 2 + endpoint] * size;
          const local = matrix.transformAsPoint([attribute.value[offset], attribute.value[offset + 1], attribute.value[offset + 2]]);
          const transformed = [0, 1, 2].map(axis => (
            Number(instanceMatrix![transformOffset + axis]) * local[0] +
            Number(instanceMatrix![transformOffset + 3 + axis]) * local[1] +
            Number(instanceMatrix![transformOffset + 6 + axis]) * local[2]
          ) * this.props.sizeScale + Number(instanceMatrix![transformOffset + 9 + axis]) + Number(instancePositions![positionOffset + axis]));
          return this.projectPosition(transformed, { viewport, autoOffset: false });
        });
        return findMeshEdgeSnaps(vertices, [0, 1, 0], viewport, screen)[0];
      });
      if (!base) return;
      this._setModelAttributes(current.model, this.getAttributeManager()!.getAttributes());
      current.model.setInstanceCount(this.getNumInstances());
      current.model.shaderInputs.setProps({
        scenegraph: { sceneModelMatrix: worldMatrix },
        measurementWireframe: { pickBase: base, edgeCount: count },
      });
      current.model.draw(this.context.renderPass);
    });
  }

  draw(options: Parameters<ScenegraphLayer["draw"]>[0] & { shaderModuleProps?: { picking?: { isActive?: number } } }) {
    if (!this.state.scenegraph) return;
    const edgePickPass = getMeshEdgePickPass();
    if (edgePickPass?.stage === "edges") {
      if (this.props.meshMeasurement) this.drawPickEdges();
      return;
    }
    if (edgePickPass?.stage === "depth") {
      const saved = this.state.models.map(model => ({ model, parameters: model.parameters }));
      try {
        for (const { model, parameters } of saved) {
          model.setParameters({ ...parameters, depthCompare: "less-equal", depthWriteEnabled: true, blend: false });
          model.shaderInputs.setProps({ measurementWireframe: { depthOnly: 1 } });
        }
        super.draw(options);
      } finally {
        for (const { model, parameters } of saved) {
          model.setParameters(parameters);
          model.shaderInputs.setProps({ measurementWireframe: { depthOnly: 0 } });
        }
      }
      return;
    }
    super.draw(options);
    if (!this.props.meshMeasurement || options.shaderModuleProps?.picking?.isActive) return;

    const { wireframeBuffers, models } = this.state;
    for (const [model, buffer] of wireframeBuffers) {
      if (!models.includes(model)) {
        buffer.destroy();
        wireframeBuffers.delete(model);
      }
    }
    for (const model of models) {
      if (model.topology !== "triangle-list") continue;
      const originalIndices = model.indexBuffer;
      const originalCount = model.vertexCount;
      const originalIndexCount = model.indexCount;
      const originalParameters = model.parameters;
      let edges = wireframeBuffers.get(model);
      if (!edges) {
        const bytes = originalIndices?.readSyncWebGL();
        const indices = bytes
          ? originalIndices?.indexType === "uint32"
            ? new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
            : originalIndices?.indexType === "uint8"
              ? bytes
              : new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
          : Uint32Array.from({ length: originalCount }, (_, index) => index);
        edges = this.context.device.createBuffer({
          usage: Buffer.INDEX,
          data: triangleEdgeIndices(indices.subarray(0, originalIndexCount ?? originalCount)),
          indexType: "uint32",
        });
        wireframeBuffers.set(model, edges);
      }
      try {
        model.setTopology("line-list");
        model.setIndexBuffer(edges);
        model.setVertexCount(edges.byteLength / 4);
        model.indexCount = edges.byteLength / 4;
        model.setParameters({ ...originalParameters, depthCompare: "less-equal", depthWriteEnabled: false });
        model.shaderInputs.setProps({ measurementWireframe: { enabled: 1 } });
        model.draw(this.context.renderPass);
      } finally {
        model.setTopology("triangle-list");
        model.setIndexBuffer(originalIndices);
        model.setVertexCount(originalCount);
        model.indexCount = originalIndexCount;
        model.setParameters(originalParameters);
        model.shaderInputs.setProps({ measurementWireframe: { enabled: 0 } });
      }
    }
  }

  finalizeState(context: Parameters<ScenegraphLayer["finalizeState"]>[0]) {
    for (const entry of this.state.edgePickModels.values()) {
      entry.model.destroy();
      entry.positions.destroy();
    }
    for (const buffer of this.state.wireframeBuffers.values()) buffer.destroy();
    super.finalizeState(context);
  }
}
