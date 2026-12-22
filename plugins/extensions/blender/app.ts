import './app.css';

import { applySharedHeader, createApp } from '../../../shared/app-presentation';
import type {
  MaterialSummary,
  ObjectDetail,
  ObjectSummary,
  SceneSummary,
} from './scene-model';

const STRINGS = {
  zh: {
    title: 'Blender 场景',
    refresh: '刷新',
    viewport: '视口',
    camera: '相机',
    download: '导出 PNG',
    objects: '对象',
    detail: '对象属性',
    materials: '材质',
    waiting: '等待 Blender 场景数据',
    connected: '已连接 Blender',
    failed: '操作失败',
    empty: '场景中没有对象',
    visible: '显示',
    hidden: '隐藏',
    active: '设为活动对象',
    select: '选择一个对象以查看属性',
    unsaved: 'Blender 中有未保存的修改',
    saved: '场景已更新',
  },
  en: {
    title: 'Blender scene',
    refresh: 'Refresh',
    viewport: 'Viewport',
    camera: 'Camera',
    download: 'Export PNG',
    objects: 'Objects',
    detail: 'Object properties',
    materials: 'Materials',
    waiting: 'Waiting for the Blender scene',
    connected: 'Connected to Blender',
    failed: 'Action failed',
    empty: 'The scene has no objects',
    visible: 'Show',
    hidden: 'Hide',
    active: 'Make active',
    select: 'Select an object to see its properties',
    unsaved: 'Blender has unsaved changes',
    saved: 'Scene updated',
  },
} as const;

type Locale = keyof typeof STRINGS;

const locale = (): Locale =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')
    ? 'zh'
    : 'en';

const app = createApp({ name: 'blender', version: '0.1.0' });

const root = document.createElement('div');
root.id = 'blender-app';
document.body.append(root);

const strings = STRINGS[locale()];

let scene: SceneSummary | undefined;
let objects: ObjectSummary[] = [];
let materials: MaterialSummary[] = [];
let selected: string | undefined;
let detail: ObjectDetail | undefined;
let previewSource: 'viewport' | 'camera' = 'viewport';
let previewUri: string | undefined;
let previewDataUrl: string | undefined;

const status = (message: string) => {
  const element = root.querySelector<HTMLElement>('#status');
  if (element) element.textContent = message;
};

const number = (value: number | undefined) =>
  value === undefined ? '-' : value.toLocaleString(locale());

const vector = (value: { x: number; y: number; z: number } | undefined) =>
  value
    ? `${value.x.toFixed(3)}, ${value.y.toFixed(3)}, ${value.z.toFixed(3)}`
    : '-';

const renderScene = () => {
  const title = root.querySelector<HTMLElement>('[data-app-title]');
  if (title) {
    const name = scene?.fileName ?? scene?.filePath ?? strings.title;
    title.textContent = scene ? `${name} · ${scene.blenderVersion}` : strings.title;
  }
  const summary = root.querySelector<HTMLElement>('#scene-summary');
  if (summary) {
    summary.textContent = scene
      ? [
          `引擎 ${scene.engine}`,
          `对象 ${scene.objectCount}`,
          `材质 ${scene.materialCount}`,
          `帧 ${scene.frameStart}-${scene.frameEnd}`,
          scene.dirty ? strings.unsaved : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : strings.waiting;
  }
};

const renderObjects = () => {
  const list = root.querySelector<HTMLUListElement>('#object-list');
  if (!list) return;
  list.replaceChildren();
  if (!objects.length) {
    const item = document.createElement('li');
    item.className = 'empty';
    item.textContent = strings.empty;
    list.append(item);
    return;
  }
  for (const object of objects) {
    const item = document.createElement('li');
    item.dataset.name = object.name;
    item.className = object.name === selected ? 'active' : '';
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = object.type;
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = object.name;
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = `${number(object.polygonCount)} 面`;
    item.append(badge, label, count);
    list.append(item);
  }
};

const renderDetail = () => {
  const container = root.querySelector<HTMLElement>('#object-detail');
  if (!container) return;
  container.replaceChildren();
  const target = detail ?? objects.find(object => object.name === selected);
  if (!target) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = strings.select;
    container.append(empty);
    return;
  }
  const rows: [string, string][] = [
    ['类型', target.type],
    ['位置', vector(target.location)],
    ['旋转', vector(target.rotation)],
    ['缩放', vector(target.scale)],
    ['尺寸', vector(target.dimensions)],
    ['顶点', number(target.vertexCount)],
    ['面', number(target.polygonCount)],
    ['修改器', number(target.modifierCount)],
    ['材质', target.materialNames.join(', ') || '-'],
  ];
  const list = document.createElement('dl');
  for (const [key, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = key;
    const description = document.createElement('dd');
    description.textContent = value;
    list.append(term, description);
  }
  container.append(list);
};

const renderMaterials = () => {
  const list = root.querySelector<HTMLUListElement>('#material-list');
  if (!list) return;
  list.replaceChildren();
  for (const material of materials) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = material.name;
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = `${material.users} 用户`;
    item.append(label, count);
    list.append(item);
  }
};

const renderPreview = () => {
  const image = root.querySelector<HTMLImageElement>('#preview');
  if (!image) return;
  if (!previewDataUrl) {
    image.removeAttribute('src');
    image.hidden = true;
    return;
  }
  image.src = previewDataUrl;
  image.hidden = false;
};

const renderAll = () => {
  renderScene();
  renderObjects();
  renderDetail();
  renderMaterials();
  renderPreview();
};

const publishContext = async () => {
  const capabilities = app.getHostCapabilities() as { updateModelContext?: unknown } | undefined;
  if (!capabilities?.updateModelContext) return;
  const target = detail ?? objects.find(object => object.name === selected);
  const payload = {
    blenderVersion: scene?.blenderVersion ?? null,
    file: scene?.fileName ?? null,
    dirty: scene?.dirty ?? null,
    engine: scene?.engine ?? null,
    objectCount: scene?.objectCount ?? 0,
    selected: target
      ? {
          name: target.name,
          type: target.type,
          location: target.location,
          dimensions: target.dimensions,
          polygonCount: target.polygonCount,
          materials: target.materialNames,
        }
      : null,
  };
  try {
    await app.updateModelContext({
      content: [{ type: 'text', text: JSON.stringify(payload) }],
    });
  } catch {
    // The host may reject context updates; the scene view stays usable.
  }
};

const loadPreview = async () => {
  try {
    const result = await app.callServerTool({
      name: 'capture_viewport',
      arguments: { source: previewSource, width: 960, height: 600 },
    });
    if (result.isError) {
      status(strings.failed);
      return;
    }
    const content = result.structuredContent as
      | { preview?: { uri?: string } }
      | undefined;
    const uri = content?.preview?.uri;
    if (!uri) {
      status(strings.failed);
      return;
    }
    const resource = await app.readServerResource({ uri });
    const item = resource.contents.find(entry => entry.uri === uri);
    const blob = item && 'blob' in item && typeof item.blob === 'string' ? item.blob : '';
    if (!blob) {
      status(strings.failed);
      return;
    }
    previewUri = uri;
    previewDataUrl = `data:image/png;base64,${blob}`;
    renderPreview();
    status(strings.connected);
  } catch {
    status(strings.failed);
  }
};

const loadScene = async () => {
  try {
    const result = await app.callServerTool({
      name: 'describe_scene',
      arguments: { offset: 0, limit: 300 },
    });
    if (result.isError) {
      status(strings.failed);
      return;
    }
    const content = result.structuredContent as
      | { scene?: SceneSummary; objects?: ObjectSummary[] }
      | undefined;
    if (content?.scene) scene = content.scene;
    if (content?.objects) objects = content.objects;
    selected = scene?.activeObject ?? objects[0]?.name;
    renderAll();
    status(strings.connected);
    await publishContext();
    void loadMaterials();
  } catch {
    status(strings.failed);
  }
};

const loadMaterials = async () => {
  try {
    const result = await app.callServerTool({
      name: 'list_materials',
      arguments: { offset: 0, limit: 100 },
    });
    if (result.isError) return;
    const content = result.structuredContent as
      | { materials?: MaterialSummary[] }
      | undefined;
    materials = content?.materials ?? [];
    renderMaterials();
  } catch {
    // Materials are optional context; the scene view stays usable.
  }
};

const selectObject = async (name: string) => {
  selected = name;
  detail = undefined;
  renderObjects();
  renderDetail();
  try {
    const result = await app.callServerTool({
      name: 'describe_object',
      arguments: { name },
    });
    if (result.isError) return;
    const content = result.structuredContent as ObjectDetail | undefined;
    if (content?.name) detail = content;
    renderDetail();
    await publishContext();
  } catch {
    // Keep the summary that is already on screen.
  }
};

const applyOperation = async (operation: Record<string, unknown>) => {
  try {
    const result = await app.callServerTool({
      name: 'apply_scene_operations',
      arguments: { operations: [operation] },
    });
    if (result.isError) {
      status(strings.failed);
      return;
    }
    const content = result.structuredContent as
      | { scene?: SceneSummary; results?: { applied?: boolean }[] }
      | undefined;
    if (content?.scene) scene = content.scene;
    const applied = content?.results?.[0]?.applied === true;
    status(applied ? strings.saved : strings.failed);
    await loadScene();
  } catch {
    status(strings.failed);
  }
};

const exportPreview = async () => {
  if (!previewDataUrl) return;
  const blob = previewDataUrl.slice(previewDataUrl.indexOf(',') + 1);
  const capabilities = app.getHostCapabilities() as { downloadFile?: unknown } | undefined;
  if (capabilities?.downloadFile && typeof app.downloadFile === 'function') {
    const result = await app.downloadFile({
      contents: [
        {
          type: 'resource',
          resource: {
            uri: `file:///${encodeURIComponent('blender-preview.png')}`,
            mimeType: 'image/png',
            blob,
          },
        },
      ],
    });
    if (!result.isError) {
      status(strings.saved);
      return;
    }
  }
  const link = document.createElement('a');
  link.href = previewDataUrl;
  link.download = 'blender-preview.png';
  link.click();
  status(strings.saved);
};

const buildUi = () => {
  root.innerHTML = [
    '<header class="toolbar" data-app-toolbar>',
    '<strong class="app-title" data-app-title></strong>',
    '<div class="toolbar-actions"><button type="button" data-action="refresh"></button></div>',
    '<span class="status" id="status" role="status"></span>',
    '</header>',
    '<main class="content" data-app-content>',
    '<section class="panel preview">',
    '<div class="panel-head"><h2></h2><div class="panel-actions">',
    '<button type="button" data-action="source-viewport"></button>',
    '<button type="button" data-action="source-camera"></button>',
    '<button type="button" data-action="download"></button>',
    '</div></div>',
    '<img id="preview" alt="" hidden>',
    '<p class="summary" id="scene-summary"></p>',
    '</section>',
    '<section class="panel objects">',
    '<div class="panel-head"><h2></h2></div>',
    '<ul id="object-list"></ul>',
    '</section>',
    '<section class="panel detail">',
    '<div class="panel-head"><h2></h2><div class="panel-actions">',
    '<button type="button" data-action="visibility"></button>',
    '<button type="button" data-action="active"></button>',
    '</div></div>',
    '<div id="object-detail"></div>',
    '</section>',
    '<section class="panel materials">',
    '<div class="panel-head"><h2></h2></div>',
    '<ul id="material-list"></ul>',
    '</section>',
    '</main>',
  ].join('');

  const label = (action: string, text: string, accessible = text) => {
    const button = root.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
    if (!button) return;
    button.textContent = text;
    button.setAttribute('aria-label', accessible);
    button.title = accessible;
  };
  label('refresh', strings.refresh);
  label('source-viewport', strings.viewport);
  label('source-camera', strings.camera);
  label('download', strings.download);
  label('visibility', strings.visible);
  label('active', strings.active);

  const headings = root.querySelectorAll<HTMLElement>('.panel-head h2');
  headings[0]?.append(document.createTextNode(strings.objects));
  headings[1]?.append(document.createTextNode(strings.detail));
  headings[2]?.append(document.createTextNode(strings.materials));

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const item = target?.closest<HTMLElement>('#object-list li[data-name]');
    if (item?.dataset.name) {
      void selectObject(item.dataset.name);
      return;
    }
    const button = target?.closest<HTMLButtonElement>('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'refresh') void loadPreview();
    else if (action === 'source-viewport') {
      previewSource = 'viewport';
      void loadPreview();
    } else if (action === 'source-camera') {
      previewSource = 'camera';
      void loadPreview();
    } else if (action === 'download') void exportPreview();
    else if (action === 'visibility' && selected) {
      const object = objects.find(item => item.name === selected);
      void applyOperation({
        type: 'set_visibility',
        name: selected,
        visible: !(object?.visible ?? true),
      });
    } else if (action === 'active' && selected) {
      void applyOperation({ type: 'set_active_object', name: selected });
    }
  });
};

buildUi();
renderAll();
status(strings.waiting);
applySharedHeader(app);
app.onhostcontextchanged = () => applySharedHeader(app);

app.ontoolresult = async result => {
  const content = result?.structuredContent as
    | {
        scene?: SceneSummary;
        objects?: ObjectSummary[];
        results?: { applied?: boolean; message?: string }[];
      }
    | undefined;
  if (!content) return;
  if (content.scene) scene = content.scene;
  if (content.objects) objects = content.objects;
  const applied = content.results?.[0]?.applied;
  if (applied !== undefined) status(applied ? strings.saved : strings.failed);
  selected = selected ?? scene?.activeObject ?? objects[0]?.name;
  renderAll();
  await publishContext();
  // The scene view is driven by the tool result that opened it. A launch
  // without the object list asks the service for the rest of the scene.
  if (scene && !objects.length) void loadScene();
  if (!previewUri) void loadPreview();
};

void app.connect().then(() => applySharedHeader(app)).catch(() => status(strings.failed));
