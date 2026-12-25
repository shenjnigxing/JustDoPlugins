import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
const version = new URLSearchParams(location.search).get('hostVersion') ?? '1';
let context: Record<string, unknown> = { theme: 'light', locale: 'en', displayMode: 'inline' };
const fixture = window as unknown as {
  appCapabilities: unknown;
  businessCalls: number;
  updateContext: (changes: Record<string, unknown>) => void;
  sendToolResult: (result: Parameters<AppBridge['sendToolResult']>[0]) => void;
  toolCalls: Array<{ name?: string; arguments?: Record<string, unknown> }>;
  downloads: unknown[];
};
fixture.businessCalls = 0;
fixture.toolCalls = [];
fixture.downloads = [];
const bridge = new AppBridge(
  null,
  { name: 'App contract fixture', version: '1' },
  {
    serverTools: {},
    serverResources: {},
    downloadFile: {},
    updateModelContext: { text: {} },
    ...(version === 'none'
      ? {}
      : { experimental: { 'ui/shared-header': { version: Number(version) } } }),
  },
  { hostContext: context },
);
bridge.oninitialized = () => {
  fixture.appCapabilities = bridge.getAppCapabilities();
};
bridge.oncalltool = async params => {
  fixture.businessCalls++;
  fixture.toolCalls.push({ name: params.name, arguments: params.arguments as Record<string, unknown> | undefined });
  if (params.name === 'create_chart') return { content: [], structuredContent: { chartId: 'copy-chart-id' } };
  if (params.name === 'update_chart') return { content: [], structuredContent: { chartId: params.arguments?.chartId } };
  return { content: [], structuredContent: { documents: [] } };
};
bridge.ondownloadfile = async params => {
  fixture.businessCalls++;
  fixture.downloads.push(params);
  return {};
};
bridge.onupdatemodelcontext = async () => ({});
fixture.sendToolResult = result => bridge.sendToolResult(result);
fixture.updateContext = changes => {
  context = { ...context, ...changes };
  bridge.setHostContext(context);
};
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
frame.src = '/wrapper' + location.search;
