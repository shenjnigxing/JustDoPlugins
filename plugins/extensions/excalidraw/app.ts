import {
  Excalidraw,
  exportToCanvas,
  exportToSvg,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { App } from '@modelcontextprotocol/ext-apps';
import * as React from 'react';
import { createRoot } from 'react-dom/client';

import {
  EXCALIDRAW_UPDATE_TOOL,
  buildSceneAppState,
  buildSceneElements,
  buildSceneFiles,
  describeSketch,
  toSketchElements,
  type SketchSpec,
} from './sketch-spec';

const STRINGS = {
  zh: {
    save: '保存',
    png: 'PNG 导出',
    svg: 'SVG 导出',
    copy: 'JSON',
    saveHint: '保存草图',
    pngHint: '导出 PNG',
    svgHint: '导出 SVG',
    copyHint: '复制 JSON',
    empty: '等待草图数据',
    loaded: '已载入草图',
    saved: '已保存修改',
    exported: '已导出 {name}',
    copied: '已复制 JSON',
    failed: '操作失败',
    unsaved: '有未保存的修改',
  },
  en: {
    save: 'Save',
    png: 'Export PNG',
    svg: 'Export SVG',
    copy: 'JSON',
    saveHint: 'Save sketch',
    pngHint: 'Export PNG',
    svgHint: 'Export SVG',
    copyHint: 'Copy JSON',
    empty: 'Waiting for sketch data',
    loaded: 'Sketch loaded',
    saved: 'Sketch updated',
    exported: 'Exported {name}',
    copied: 'Copied JSON',
    failed: 'Action failed',
    unsaved: 'Unsaved changes',
  },
} as const;

type Locale = keyof typeof STRINGS;

const locale = (): Locale =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')
    ? 'zh'
    : 'en';

const app = new App(
  { name: 'excalidraw', version: '0.1.0' },
  { experimental: { 'ui/shared-header': { version: 1 } } },
);

const root = document.createElement('div');
root.id = 'excalidraw-app';
document.body.append(root);

let strings = STRINGS[locale()];
let sketchId = '';
let spec: SketchSpec | undefined;
let sceneElements: readonly Record<string, unknown>[] = [];
let sceneAppState: Record<string, unknown> = {};
let sceneFiles: Record<string, unknown> = {};
let loadedSignature = '';
let sceneVersion = 0;
let reactRoot: ReturnType<typeof createRoot> | undefined;

/**
 * The optional shared header lets the host own the title row. When it is
 * present the app keeps its controls in the middle band and leaves the
 * reserved space untouched.
 */
const applySharedHeader = () => {
  const context = app.getHostContext() as
    | { 'ui/shared-header'?: { height?: number; left?: number; right?: number } | null }
    | undefined;
  const header = context?.['ui/shared-header'];
  const height = header?.height;
  const left = header?.left ?? 0;
  const right = header?.right ?? 0;
  const valid =
    Number.isFinite(height) &&
    height! >= 24 &&
    height! <= 64 &&
    Number.isFinite(left) &&
    left >= 0 &&
    Number.isFinite(right) &&
    right >= 0 &&
    left + right < window.innerWidth;
  const element = document.documentElement;
  if (valid) {
    element.style.setProperty('--host-header-height', `${height}px`);
    element.style.setProperty('--host-header-left', `${left}px`);
    element.style.setProperty('--host-header-right', `${right}px`);
    element.dataset['sharedHeader'] = 'true';
    return;
  }
  element.style.removeProperty('--host-header-height');
  element.style.removeProperty('--host-header-left');
  element.style.removeProperty('--host-header-right');
  delete element.dataset['sharedHeader'];
};

const fileName = (title: string) =>
  title.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) || 'sketch';

const status = (message: string) => {
  const element = root.querySelector<HTMLElement>('#status');
  if (element) element.textContent = message;
};

const signature = (
  elements: readonly Record<string, unknown>[],
  appState: Record<string, unknown> = sceneAppState,
  files: Record<string, unknown> = sceneFiles,
) => serializeAsJSON(
  elements.filter(element => element.isDeleted !== true),
  appState as never,
  files as never,
  'local',
);

const visibleElements = () => sceneElements.filter(element => element.isDeleted !== true);

const publishContext = async () => {
  if (!spec) return;
  const capabilities = app.getHostCapabilities() as { updateModelContext?: unknown } | undefined;
  if (!capabilities?.updateModelContext) return;
  try {
    await app.updateModelContext({
      content: [{ type: 'text', text: describeSketch(spec, locale()) }],
    });
  } catch {
    // The host may reject context updates; the board stays usable.
  }
};

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Unreadable export'));
    reader.readAsDataURL(blob);
  });

const deliver = async (blob: Blob, name: string, mimeType: string) => {
  const capabilities = app.getHostCapabilities() as { downloadFile?: unknown } | undefined;
  if (capabilities?.downloadFile && typeof app.downloadFile === 'function') {
    const result = await app.downloadFile({
      contents: [
        {
          type: 'resource',
          resource: {
            uri: `file:///${encodeURIComponent(name)}`,
            mimeType,
            blob: await toBase64(blob),
          },
        },
      ],
    });
    if (!result.isError) {
      status(strings.exported.replace('{name}', name));
      return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
  status(strings.exported.replace('{name}', name));
};

const exportPng = async () => {
  if (!spec) return;
  try {
    const canvas = await exportToCanvas({
      elements: visibleElements(),
      appState: {
        ...sceneAppState,
        exportBackground: true,
        viewBackgroundColor:
          typeof sceneAppState.viewBackgroundColor === 'string'
            ? sceneAppState.viewBackgroundColor
            : '#ffffff',
      },
      files: sceneFiles,
      exportPadding: 12,
      maxWidthOrHeight: 2400,
    } as never);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      status(strings.failed);
      return;
    }
    await deliver(blob, `${fileName(spec.title)}.png`, 'image/png');
  } catch {
    status(strings.failed);
  }
};

const exportSvg = async () => {
  if (!spec) return;
  try {
    const svg = await exportToSvg({
      elements: visibleElements(),
      appState: {
        ...sceneAppState,
        exportBackground: true,
        viewBackgroundColor:
          typeof sceneAppState.viewBackgroundColor === 'string'
            ? sceneAppState.viewBackgroundColor
            : '#ffffff',
      },
      files: sceneFiles,
      exportPadding: 12,
    } as never);
    const markup = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([markup], { type: 'image/svg+xml' });
    await deliver(blob, `${fileName(spec.title)}.svg`, 'image/svg+xml');
  } catch {
    status(strings.failed);
  }
};

const copyJson = async () => {
  if (!spec) return;
  const json = serializeAsJSON(visibleElements(), sceneAppState as never, sceneFiles as never, 'local');
  try {
    await navigator.clipboard.writeText(json);
    status(strings.copied);
    return;
  } catch {
    // Clipboard access can be denied inside the sandbox; fall back to a selection.
  }
  const area = document.createElement('textarea');
  area.value = json;
  area.setAttribute('readonly', 'true');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  status(copied ? strings.copied : strings.failed);
};

const saveSketch = async () => {
  if (!sketchId || !spec) {
    status(strings.failed);
    return;
  }
  const targetSketchId = sketchId;
  const targetSceneVersion = sceneVersion;
  const targetTitle = spec.title;
  const elements = toSketchElements(sceneElements);
  const sceneJson = serializeAsJSON(
    visibleElements(),
    sceneAppState as never,
    sceneFiles as never,
    'local',
  );
  const savedSignature = signature(sceneElements, sceneAppState, sceneFiles);
  try {
    const result = await app.callServerTool({
      name: EXCALIDRAW_UPDATE_TOOL,
      arguments: { sketchId: targetSketchId, title: targetTitle, elements, sceneJson },
    });
    if (result.isError) {
      if (sketchId === targetSketchId && sceneVersion === targetSceneVersion)
        status(strings.failed);
      return;
    }
    const content = result.structuredContent as
      | { sketchId?: string; sketch?: SketchSpec }
      | undefined;
    if (!content?.sketch || content.sketchId !== targetSketchId)
      throw new Error('The host returned an invalid sketch save receipt.');
    // A late save from an older view must never replace the newly opened sketch.
    if (sketchId !== targetSketchId || sceneVersion !== targetSceneVersion) return;
    spec = content.sketch;
    // Mark only the exact snapshot sent to the server as saved. Edits made while
    // the request was in flight remain dirty and can be saved in a second pass.
    loadedSignature = savedSignature;
    status(
      signature(sceneElements, sceneAppState, sceneFiles) === savedSignature
        ? strings.saved
        : strings.unsaved,
    );
    await publishContext();
  } catch {
    if (sketchId === targetSketchId && sceneVersion === targetSceneVersion)
      status(strings.failed);
  }
};

const renderCanvas = () => {
  const container = root.querySelector<HTMLElement>('#canvas');
  if (!container || !spec) return;
  const scene = spec;
  const initialElements = buildSceneElements(scene);
  const initialAppState = buildSceneAppState(scene);
  const initialFiles = buildSceneFiles(scene);
  sceneElements = initialElements;
  sceneAppState = initialAppState;
  sceneFiles = initialFiles;
  loadedSignature = signature(initialElements, initialAppState, initialFiles);
  reactRoot ??= createRoot(container);
  reactRoot.render(
    React.createElement(Excalidraw as never, {
      key: sceneVersion,
      initialData: () => ({
        elements: initialElements,
        appState: initialAppState,
        files: initialFiles,
      }),
      onChange: (
        elements: readonly Record<string, unknown>[],
        appState: Record<string, unknown>,
        files: Record<string, unknown> = {},
      ) => {
        sceneElements = elements;
        sceneAppState = appState;
        sceneFiles = files;
        const next = signature(elements, appState, files);
        if (loadedSignature === '') {
          // The first change after loading is the baseline of the current scene.
          loadedSignature = next;
          return;
        }
        if (next !== loadedSignature) status(strings.unsaved);
      },
    }),
  );
};

const buildUi = () => {
  root.innerHTML = [
    '<div class="toolbar" data-app-toolbar>',
    '<strong class="app-title" data-app-title></strong>',
    '<div class="actions">',
    '<button type="button" data-action="save" class="primary"></button>',
    '<button type="button" data-action="png"></button>',
    '<button type="button" data-action="svg"></button>',
    '<button type="button" data-action="copy"></button>',
    '</div>',
    '<span class="status" id="status" role="status"></span>',
    '</div>',
    '<div class="canvas" id="canvas" data-app-content></div>',
  ].join('');

  const label = (action: string, text: string, accessibleText = text) => {
    const button = root.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
    if (!button) return;
    button.textContent = text;
    button.setAttribute('aria-label', accessibleText);
    button.title = accessibleText;
  };
  label('save', strings.save, strings.saveHint);
  label('png', strings.png, strings.pngHint);
  label('svg', strings.svg, strings.svgHint);
  label('copy', strings.copy, strings.copyHint);

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'save') void saveSketch();
    else if (action === 'png') void exportPng();
    else if (action === 'svg') void exportSvg();
    else if (action === 'copy') void copyJson();
  });
};

buildUi();
status(strings.empty);
applySharedHeader();
app.onhostcontextchanged = applySharedHeader;

app.ontoolresult = async result => {
  const content = result?.structuredContent as
    | { sketchId?: string; sketch?: SketchSpec }
    | undefined;
  if (!content?.sketch) return;
  sketchId = content.sketchId ?? '';
  spec = content.sketch;
  const title = root.querySelector<HTMLElement>('[data-app-title]');
  if (title) title.textContent = spec.title;
  sceneVersion += 1;
  renderCanvas();
  loadedSignature = '';
  status(strings.loaded);
  await publishContext();
};
