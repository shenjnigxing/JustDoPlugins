import { z } from 'zod';

/**
 * Normalized Blender scene model.
 *
 * The bridge, the MCP server and the App all speak these shapes, so the App
 * never depends on Blender's own data layout and the server never leaks raw
 * `bpy` objects into a tool result.
 */

export const MAX_SCENE_OBJECTS = 2000;
export const MAX_SCENE_MATERIALS = 1000;
export const MAX_NODE_TREE_NODES = 2000;
export const MAX_MODIFIERS = 128;
export const MAX_MATERIAL_SLOTS = 64;
export const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;
export const MAX_PREVIEW_DIMENSION = 1600;
export const MAX_NAME_LENGTH = 255;
export const MAX_CUSTOM_PROPERTIES = 64;
export const MAX_PROPERTY_VALUE_LENGTH = 512;
export const MAX_COLLECTIONS = 256;

export const vectorSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
export type Vector3 = z.infer<typeof vectorSchema>;

export const modifierSummarySchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  type: z.string().min(1).max(64),
  enabled: z.boolean(),
  showInViewport: z.boolean(),
});
export type ModifierSummary = z.infer<typeof modifierSummarySchema>;

export const objectSummarySchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  type: z.string().min(1).max(32),
  visible: z.boolean(),
  hiddenInRender: z.boolean(),
  selected: z.boolean(),
  active: z.boolean(),
  parent: z.string().max(MAX_NAME_LENGTH).nullable(),
  collections: z.array(z.string().min(1).max(MAX_NAME_LENGTH)).max(16),
  location: vectorSchema,
  rotation: vectorSchema,
  scale: vectorSchema,
  dimensions: vectorSchema,
  vertexCount: z.number().int().nonnegative(),
  polygonCount: z.number().int().nonnegative(),
  modifierCount: z.number().int().nonnegative(),
  materialNames: z.array(z.string().min(1).max(MAX_NAME_LENGTH)).max(MAX_MATERIAL_SLOTS),
});
export type ObjectSummary = z.infer<typeof objectSummarySchema>;

export const objectDetailSchema = objectSummarySchema.extend({
  modifiers: z.array(modifierSummarySchema).max(MAX_MODIFIERS),
  materialSlots: z
    .array(z.object({ name: z.string().min(1).max(MAX_NAME_LENGTH), linked: z.boolean() }))
    .max(MAX_MATERIAL_SLOTS),
  customProperties: z
    .array(
      z.object({
        key: z.string().min(1).max(MAX_NAME_LENGTH),
        value: z.string().max(MAX_PROPERTY_VALUE_LENGTH),
      }),
    )
    .max(MAX_CUSTOM_PROPERTIES),
  dataName: z.string().max(MAX_NAME_LENGTH).nullable(),
});
export type ObjectDetail = z.infer<typeof objectDetailSchema>;

export const materialSummarySchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  users: z.number().int().nonnegative(),
  useNodes: z.boolean(),
  nodeCount: z.number().int().nonnegative(),
  diffuse: z.array(z.number().finite().min(0).max(1)).length(4),
});
export type MaterialSummary = z.infer<typeof materialSummarySchema>;

export const nodeSummarySchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  type: z.string().min(1).max(64),
  enabled: z.boolean(),
  inputs: z.array(z.string().min(1).max(MAX_NAME_LENGTH)).max(32),
  outputs: z.array(z.string().min(1).max(MAX_NAME_LENGTH)).max(32),
});
export type NodeSummary = z.infer<typeof nodeSummarySchema>;

export const nodeLinkSchema = z.object({
  fromNode: z.string().min(1).max(MAX_NAME_LENGTH),
  fromSocket: z.string().min(1).max(MAX_NAME_LENGTH),
  toNode: z.string().min(1).max(MAX_NAME_LENGTH),
  toSocket: z.string().min(1).max(MAX_NAME_LENGTH),
});
export type NodeLink = z.infer<typeof nodeLinkSchema>;

export const nodeTreeSummarySchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  kind: z.string().min(1).max(32),
  nodes: z.array(nodeSummarySchema).max(MAX_NODE_TREE_NODES),
  links: z.array(nodeLinkSchema).max(MAX_NODE_TREE_NODES),
});
export type NodeTreeSummary = z.infer<typeof nodeTreeSummarySchema>;

export const sceneSummarySchema = z.object({
  blenderVersion: z.string().min(1).max(64),
  filePath: z.string().max(4096).nullable(),
  fileName: z.string().max(MAX_NAME_LENGTH).nullable(),
  dirty: z.boolean(),
  engine: z.string().min(1).max(64),
  availableEngines: z.array(z.string().min(1).max(64)).max(16),
  frameCurrent: z.number().int(),
  frameStart: z.number().int(),
  frameEnd: z.number().int(),
  objectCount: z.number().int().nonnegative(),
  visibleObjectCount: z.number().int().nonnegative(),
  materialCount: z.number().int().nonnegative(),
  collectionNames: z.array(z.string().min(1).max(MAX_NAME_LENGTH)).max(MAX_COLLECTIONS),
  activeObject: z.string().max(MAX_NAME_LENGTH).nullable(),
});
export type SceneSummary = z.infer<typeof sceneSummarySchema>;

export const viewportPreviewSchema = z.object({
  source: z.enum(['viewport', 'camera']),
  width: z.number().int().positive().max(MAX_PREVIEW_DIMENSION),
  height: z.number().int().positive().max(MAX_PREVIEW_DIMENSION),
  mimeType: z.literal('image/png'),
  data: z.string().min(1),
  bytes: z.number().int().positive().max(MAX_PREVIEW_BYTES),
});
export type ViewportPreview = z.infer<typeof viewportPreviewSchema>;

/** Whitelisted scene mutations. Every write goes through this closed set. */
export const sceneOperationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('rename_object'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    newName: z.string().min(1).max(MAX_NAME_LENGTH),
  }),
  z.object({
    type: z.literal('set_location'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    location: vectorSchema,
  }),
  z.object({
    type: z.literal('set_rotation'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    rotation: vectorSchema,
  }),
  z.object({
    type: z.literal('set_scale'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    scale: vectorSchema,
  }),
  z.object({
    type: z.literal('set_visibility'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    visible: z.boolean(),
  }),
  z.object({
    type: z.literal('assign_material'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    material: z.string().min(1).max(MAX_NAME_LENGTH),
  }),
  z.object({
    type: z.literal('set_render_engine'),
    engine: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal('set_active_object'),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
  }),
]);
export type SceneOperation = z.infer<typeof sceneOperationSchema>;

export const sceneOperationResultSchema = z.object({
  operation: sceneOperationSchema,
  applied: z.boolean(),
  message: z.string().max(1024),
});
export type SceneOperationResult = z.infer<typeof sceneOperationResultSchema>;

export const bridgeInfoSchema = z.object({
  blenderVersion: z.string().min(1).max(64),
  addonVersion: z.string().min(1).max(32),
  protocolVersion: z.number().int().positive(),
  startedAt: z.string().min(1).max(64),
});
export type BridgeInfo = z.infer<typeof bridgeInfoSchema>;
