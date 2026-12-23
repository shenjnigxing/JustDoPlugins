/**
 * Bridge between the plugin and the vendored 3D studio.
 *
 * The studio keeps its own document model: a Blender-like scene graph that is
 * serialized into the .p3d container. This module is the only place that
 * knows how a studio document becomes a plugin document and back.
 */
import { app as studioApp } from './vendor/everything-3d/src/app/app';
import { Inspector } from './vendor/everything-3d/src/assistant/inspect';
import { runTool, type AssistantHost } from './vendor/everything-3d/src/assistant/tools';
import { viewportUI } from './vendor/everything-3d/src/assistant/capture';
import { startupDocument } from './vendor/everything-3d/src/data/defaults';
import { decodeDocument, encodeDocument } from './vendor/everything-3d/src/io/native';
import { openFile, projectUiState } from './vendor/everything-3d/src/io/files';
import { formatDefs, propsToOptions } from './vendor/everything-3d/src/io/formats/formatops';

export const PROJECT_FORMAT = 'everything-3d-project';
export const PROJECT_VERSION = 1;
/** An empty project is a marker; the studio starts it from its startup scene. */
export const EMPTY_PROJECT = '';

/**
 * The studio's application instance only exists once its entry point has
 * started, so the host is built when it is used.
 */
function host(): AssistantHost {
  return { app: studioApp, ui: viewportUI };
}

/** The studio's own title for the current file. */
export function currentName(): string {
  return studioApp.filename || 'untitled.blend';
}

/** The scene as a bounded description the host model can read. */
export function sceneDescription(limit = 12000): string {
  const text = new Inspector(studioApp).snapshot();
  return text.length > limit ? text.slice(0, limit) + '\n…' : text;
}

/** One object of the scene, as the assistant's inspector describes it. */
export function objectDescription(name: string): string {
  const inspector = new Inspector(studioApp);
  const object = inspector.findObject(name);
  if (!object) throw new Error(`No object named ${JSON.stringify(name)}.`);
  return inspector.objectText(object);
}

/** Serialize the current studio document into the .p3d container. */
export function encodeProject(): Uint8Array {
  return encodeDocument(studioApp.doc, { ui: projectUiState.save() });
}

/** Replace the studio document with a serialized project. */
export function decodeProject(bytes: Uint8Array, name: string): void {
  if (!bytes.length) {
    studioApp.setDocument(startupDocument());
    studioApp.filename = name.endsWith('.blend') ? name : name + '.blend';
    studioApp.dirty = false;
    return;
  }
  const { doc, extra } = decodeDocument(bytes);
  studioApp.setDocument(doc);
  studioApp.filename = name.endsWith('.blend') ? name : name + '.blend';
  if (extra.ui) projectUiState.load(extra.ui as Record<string, unknown>);
  studioApp.dirty = false;
}

/** Run a script against the studio's scripting API. */
export async function runSceneScript(
  code: string,
  description: string,
  dryRun: boolean,
  signal?: AbortSignal,
): Promise<string> {
  const result = await runTool(host(), 'run_script', { code, description, dry_run: dryRun }, signal);
  const text = typeof result === 'string' ? result : JSON.stringify(result);
  return text.length > 12000 ? text.slice(0, 12000) + '\n…' : text;
}

/** The formats the studio can export, for the plugin's export menu. */
export function exportFormats(): { value: string; label: string }[] {
  return [...formatDefs.values()]
    .filter(def => def.exportData)
    .map(def => ({ value: def.id, label: def.label }));
}

/**
 * Export the scene in one of the studio's formats.
 *
 * The studio's own exporters are used, with their default options; the
 * result is the main file. Formats that write companion files (a material
 * library, textures) deliver the main file only.
 */
export async function exportScene(
  format: string,
  selectedOnly = false,
): Promise<{ bytes: Uint8Array; mime: string; ext: string }> {
  const def = formatDefs.get(format);
  if (!def?.exportData) throw new Error('Unknown export format: ' + format);
  const base = currentName().replace(/\.[^.]+$/, '') || 'untitled';
  const options = propsToOptions(def.exportOptions ?? [], {});
  const result = def.exportData({ ...options, selectedOnly }, { base, path: '', toFiles: false });
  const bytes = typeof result.bytes === 'string' ? new TextEncoder().encode(result.bytes) : result.bytes;
  return { bytes, mime: result.mime, ext: result.ext };
}

/**
 * Import a file into a standalone project: the file is read into the studio,
 * the result is captured as a project, and the studio is put back the way it
 * was, so importing never disturbs the open document.
 */
export async function importAsProject(file: File, signal?: AbortSignal): Promise<Uint8Array> {
  const before = encodeProject();
  const beforeName = studioApp.filename;
  try {
    await openFile(file, 'import');
    signal?.throwIfAborted();
    return encodeProject();
  } finally {
    const { doc, extra } = decodeDocument(before);
    studioApp.setDocument(doc);
    studioApp.filename = beforeName;
    if (extra.ui) projectUiState.load(extra.ui as Record<string, unknown>);
  }
}

/** Open a file in the studio, replacing the current document. */
export async function openInStudio(file: File): Promise<void> {
  await openFile(file, 'open');
}
