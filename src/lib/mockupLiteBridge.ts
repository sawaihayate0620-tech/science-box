// mockup-lite 部品選択プロトコル v1 の連携口（開発用）。
//
// mockup-lite にこのアプリを iframe 埋め込みした時、親が
// {type:"mockup-lite:request-components", protocol:1, requestId} を送ると、
// 見えている操作部品の名前・役割・位置・大きさを返す読み取り専用の口。
// 各部品には付けられる範囲で任意項目も付ける（v375、本人承認済み）:
//   style {fontSize, padding, color, backgroundColor} 現在の計算値
//     （padding は上右下左をまとめた省略形。全部同じなら1つ、上下・左右が
//      同じなら2つ、それ以外は4つ並べる）
//   selector 安定したCSSセレクタ（#id → [data-testid] → nth-of-type の道順）
//   selectorCount その selector が文書内に何件当たるか
//   layout {parentDisplay, flexDirection, justifyContent, alignItems, gap,
//     position, prevSibling {id,name}, nextSibling {id,name}}
//   className 現在のクラス名（300字まで）
//   cssVars インラインstyleとクラス名から参照しているCSS変数の現在値
//     （{変数名: 値}。参照が無ければ付けない）
//   componentName / sourceFile コード側の部品名とファイル名
//     （分かる範囲だけ。今は下タブ系の id からの対応表のみ。
//      分からなければ付けない。作り話で埋めない）
// 任意項目は取れないものは省略する。プロトコルは v1 のまま（追加のみ）。
// 部品一覧応答には現在の状態 state も付ける（v380、本人承認済み）:
//   {overlay: 開いている小さい画面の名前|null, tab: 選択中タブの名前|null,
//    expanded: [開いているパネル名], innerScroll: [{id, x, y}]}
// 名前は data-testid / id / aria-label 等のアプリ側定義で、学習データ・
// 入力値は含めない。navigate に state を付けると画面＋状態まで戻し、
// navigated 応答に ok/screen/state（戻せた実際の状態）を返す。
// 本人のデータ（演習記録・入力内容）は渡さない。親から受け付ける操作は
// 画面・状態の移動（mockup-lite:navigate、v378・v380・本人承認済み）だけ。データ変更や
// その他の操作命令は受け付けない。返信先は、要求元オリジンが許可リストに合えばその
// オリジン宛て、親の素性が見えない場合（event.origin が "null" 等の
// 不透明オリジン。共有スペース埋め込みの実機で確認）は "*" 宛てに送る。
// "*" でも渡るのは見えている部品の名前・役割・位置と ready の名前・版
// だけで、本人のデータは含めない（本人承認済み、2026-12-24）。
// 発売・公開時はこのファイルと main.tsx の初期化呼び出しを外すこと。
import { APP_VERSION } from './appVersion';
import { TAB_LABELS, mapLegacyTabId, type AppTab } from './tabOrder';

export const MOCKUP_LITE_PROTOCOL = 1;
export const MOCKUP_LITE_APP_NAME = '理科の箱';

const HATCH_SPACES_ORIGIN = /^hatch-spaces:\/\/[a-z0-9-]+\.metaaivm\.com$/;
const MUSE_AI_ORIGIN = /^https:\/\/[a-z0-9-]+\.muse\.ai$/;
const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** 応答してよい親オリジンかどうか。 */
export function isAllowedMockupLiteOrigin(origin: unknown): origin is string {
  if (typeof origin !== 'string' || origin.length === 0) return false;
  return (
    HATCH_SPACES_ORIGIN.test(origin) ||
    MUSE_AI_ORIGIN.test(origin) ||
    LOCALHOST_ORIGIN.test(origin)
  );
}

/**
 * 部品一覧の返信先。要求元オリジンが許可リストに合えばその宛先、
 * 親の素性が見えない場合（"null" 等）は "*"。
 * 形式の合う要求にだけ答える判定は parseMockupLiteRequest 側で行う。
 */
export function resolveMockupLiteReplyTargetOrigin(eventOrigin: unknown): string {
  return isAllowedMockupLiteOrigin(eventOrigin) ? eventOrigin : '*';
}

/**
 * ready の送信先。ancestorOrigins / referrer から許可リストに合う
 * 親オリジンが取れればその宛先、取れなければ "*"。
 */
export function resolveMockupLiteReadyTargetOrigin(
  ancestorOrigin: string | null | undefined,
  referrer: string,
): string {
  if (isAllowedMockupLiteOrigin(ancestorOrigin)) return ancestorOrigin;
  const fromReferrer = referrer ? originFromReferrer(referrer) : null;
  if (isAllowedMockupLiteOrigin(fromReferrer)) return fromReferrer;
  return '*';
}

export interface MockupLiteComponentStyle {
  fontSize: string;
  padding: string;
  color: string;
  backgroundColor: string;
}

export interface MockupLiteSiblingRef {
  id: string;
  name: string;
}

export interface MockupLiteComponentLayout {
  parentDisplay: string;
  flexDirection: string;
  justifyContent: string;
  alignItems: string;
  gap: string;
  position: string;
  prevSibling?: MockupLiteSiblingRef;
  nextSibling?: MockupLiteSiblingRef;
}

export interface MockupLiteComponent {
  id: string;
  name: string;
  role: string;
  rect: { x: number; y: number; width: number; height: number };
  // ここから任意項目（v375）。取れないものは付けない。
  style?: MockupLiteComponentStyle;
  selector?: string;
  selectorCount?: number;
  componentName?: string;
  sourceFile?: string;
  layout?: MockupLiteComponentLayout;
  className?: string;
  cssVars?: Record<string, string>;
}

/** padding の4値を省略形にまとめる（全部同じ→1つ、上下/左右→2つ、他→4つ）。 */
export function compactPadding(top: string, right: string, bottom: string, left: string): string {
  if (top === right && right === bottom && bottom === left) return top;
  if (top === bottom && right === left) return `${top} ${right}`;
  return `${top} ${right} ${bottom} ${left}`;
}

/** 文字列群から var(--名前) の参照を重複なしで集める。 */
export function extractCssVarNames(texts: readonly string[]): string[] {
  const names: string[] = [];
  for (const text of texts) {
    for (const m of text.matchAll(/var\(\s*(--[a-zA-Z0-9-_]+)/g)) {
      if (!names.includes(m[1])) names.push(m[1]);
    }
  }
  return names;
}

/**
 * コード側の部品名・ファイル名が id から確実に分かるものだけの対応表。
 * 分からないものは undefined（付けない）。全体への注釈やビルド仕掛けはしない。
 */
export function knownComponentForId(
  id: string,
): { componentName: string; sourceFile: string } | undefined {
  if (
    id === 'bottom-tab-bar' ||
    id === 'bottom-more-sheet' ||
    id.startsWith('bottom-tab-') ||
    id.startsWith('bottom-more-')
  ) {
    return { componentName: 'BottomNav', sourceFile: 'src/components/BottomNav.tsx' };
  }
  return undefined;
}

export interface MockupLiteRequest {
  requestId: string | number;
}

/** 親からの要求として受け付ける形かどうか。操作命令は一切受け付けない。 */
export function parseMockupLiteRequest(data: unknown): MockupLiteRequest | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.type !== 'mockup-lite:request-components') return null;
  if (d.protocol !== MOCKUP_LITE_PROTOCOL) return null;
  if (typeof d.requestId !== 'string' && typeof d.requestId !== 'number') return null;
  return { requestId: d.requestId };
}


/**
 * 画面名（app.screen で返す値）とタブIDの対応。
 * 画面名はタブの表示名（ホーム／問題一覧／今日のおすすめ…）。
 * navigate は画面名でもタブIDでも受け付ける（旧タブIDは統合先へ読み替え）。
 */
export function mockupLiteScreenNameForTab(tab: string): string {
  if (tab === 'home') return 'ホーム';
  return TAB_LABELS[mapLegacyTabId(tab)] ?? tab;
}

export function mockupLiteTabForScreen(screen: unknown): AppTab | null {
  if (typeof screen !== 'string' || screen.length === 0) return null;
  if (screen === 'home' || screen === 'ホーム') return 'home';
  const mapped = mapLegacyTabId(screen);
  if (mapped in TAB_LABELS) return mapped as AppTab;
  for (const [tab, label] of Object.entries(TAB_LABELS)) {
    if (label === screen) return tab as AppTab;
  }
  return null;
}

export interface MockupLiteInnerScroll {
  id: string;
  x: number;
  y: number;
}

export interface MockupLiteState {
  overlay: string | null;
  tab: string | null;
  expanded: string[];
  innerScroll: MockupLiteInnerScroll[];
}

export const EMPTY_MOCKUP_LITE_STATE: MockupLiteState = {
  overlay: null,
  tab: null,
  expanded: [],
  innerScroll: [],
};

function sanitizeStateName(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 ? value : null;
}

/** 親から来た state を安全な形に整える。形が合わなければ null。 */
export function sanitizeMockupLiteState(value: unknown): MockupLiteState | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  const expanded = Array.isArray(d.expanded)
    ? d.expanded.map(sanitizeStateName).filter((n): n is string => n !== null).slice(0, 50)
    : [];
  const innerScroll: MockupLiteInnerScroll[] = [];
  if (Array.isArray(d.innerScroll)) {
    for (const item of d.innerScroll.slice(0, 50)) {
      if (!item || typeof item !== 'object') continue;
      const it = item as Record<string, unknown>;
      const id = sanitizeStateName(it.id);
      if (!id) continue;
      innerScroll.push({ id, x: sanitizeScroll(it.x), y: sanitizeScroll(it.y) });
    }
  }
  return {
    overlay: sanitizeStateName(d.overlay),
    tab: sanitizeStateName(d.tab),
    expanded,
    innerScroll,
  };
}

export interface MockupLiteNavigateRequest {
  requestId: string | number;
  screen: string;
  scrollX: number;
  scrollY: number;
  state: MockupLiteState | null;
}

function sanitizeScroll(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** 画面移動の要求として受け付ける形かどうか。移動以外の操作は受け付けない。 */
export function parseMockupLiteNavigateRequest(data: unknown): MockupLiteNavigateRequest | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.type !== 'mockup-lite:navigate') return null;
  if (d.protocol !== MOCKUP_LITE_PROTOCOL) return null;
  if (typeof d.requestId !== 'string' && typeof d.requestId !== 'number') return null;
  if (typeof d.screen !== 'string' || d.screen.length === 0) return null;
  return {
    requestId: d.requestId,
    screen: d.screen,
    scrollX: sanitizeScroll(d.scrollX),
    scrollY: sanitizeScroll(d.scrollY),
    state: sanitizeMockupLiteState(d.state),
  };
}

export function buildMockupLiteNavigatedMessage(args: {
  requestId: string | number;
  ok: boolean;
  screen: string;
  state: MockupLiteState;
}) {
  return {
    type: 'mockup-lite:navigated',
    protocol: MOCKUP_LITE_PROTOCOL,
    requestId: args.requestId,
    ok: args.ok,
    screen: args.screen,
    state: args.state,
  };
}

/**
 * App 側が登録する画面ホスト。現在の画面名と、画面名への移動だけを担う。
 * データ変更・その他の操作はここを通らない。
 */
export interface MockupLiteScreenHost {
  getScreen: () => string;
  /** 移動できたら移動後の画面名、できなければ null。 */
  navigate: (screen: string) => string | null;
}

let screenHost: MockupLiteScreenHost | null = null;

/** 画面ホストを登録する。戻り値は解除関数（自分が登録した分だけ外す）。 */
export function registerMockupLiteScreenHost(host: MockupLiteScreenHost): () => void {
  screenHost = host;
  return () => {
    if (screenHost === host) screenHost = null;
  };
}

function currentScreenName(): string {
  return screenHost?.getScreen() ?? document.title;
}

export function buildMockupLiteReadyMessage() {
  return {
    type: 'mockup-lite:ready',
    protocol: MOCKUP_LITE_PROTOCOL,
    app: { name: MOCKUP_LITE_APP_NAME, version: APP_VERSION },
  };
}

export function buildMockupLiteComponentsMessage(args: {
  requestId: string | number;
  screen: string;
  url: string;
  viewport: { width: number; height: number };
  components: MockupLiteComponent[];
  state: MockupLiteState;
}) {
  return {
    type: 'mockup-lite:components',
    protocol: MOCKUP_LITE_PROTOCOL,
    requestId: args.requestId,
    app: {
      name: MOCKUP_LITE_APP_NAME,
      version: APP_VERSION,
      screen: args.screen,
      url: args.url,
    },
    viewport: args.viewport,
    state: args.state,
    components: args.components,
  };
}

/**
 * referrer 文字列からオリジン（scheme://host[:port]）を取り出す。
 * カスタムスキームでは URL.origin が "null" になる環境があるため自前で組む。
 */
export function originFromReferrer(referrer: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]+)/i.exec(referrer.trim());
  if (!m) return null;
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}`;
}

/** 部品名の整形。長すぎる名前は切り、空白は1つにまとめる。 */
export function normalizeComponentName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  return name.length > 80 ? `${name.slice(0, 80)}…` : name;
}

/**
 * 安定した部品ID。要素自身の id / data-testid があればそれを使い、
 * 無ければ役割＋名前から作る。同名が複数ある時は出現順の番号を付ける。
 */
export function makeComponentId(
  preferred: string | null,
  role: string,
  name: string,
  seen: Map<string, number>,
): string {
  const base =
    preferred && preferred.trim().length > 0
      ? preferred.trim()
      : `${role}:${name || '(no name)'}`;
  const count = (seen.get(base) ?? 0) + 1;
  seen.set(base, count);
  return count === 1 ? base : `${base}#${count}`;
}

// ---- ここから DOM 側（ブラウザでのみ動く） ----

const COMPONENT_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
].join(',');

function implicitRole(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'select') return 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'summary') return 'button';
  if (tag === 'input') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
    return 'textbox';
  }
  return tag;
}

function componentName(el: Element): string {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return normalizeComponentName(ariaLabel);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    if (text.trim()) return normalizeComponentName(text);
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    // 入力値は渡さない。ラベル／プレースホルダだけ。
    const placeholder = el.getAttribute('placeholder');
    if (placeholder) return normalizeComponentName(placeholder);
    const title = el.getAttribute('title');
    if (title) return normalizeComponentName(title);
    return '';
  }
  const text = el.textContent ?? '';
  if (text.trim()) return normalizeComponentName(text);
  const title = el.getAttribute('title');
  return title ? normalizeComponentName(title) : '';
}

function cssEscapeIdent(value: string): string {
  const esc = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS?.escape;
  return esc ? esc(value) : value.replace(/[^a-zA-Z0-9-_]/g, '\\$&');
}

/**
 * 安定したCSSセレクタ。#id があればそれ、無ければ [data-testid]、
 * それも無ければ id のある祖先（無ければ body）からの nth-of-type の道順。
 */
export function buildStableSelector(el: Element): string {
  if (el.id) return `#${cssEscapeIdent(el.id)}`;
  const testId = el.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName.toLowerCase() !== 'body' && parts.length < 6) {
    if (cur !== el && cur.id) {
      parts.unshift(`#${cssEscapeIdent(cur.id)}`);
      return parts.join(' > ');
    }
    const tag = cur.tagName.toLowerCase();
    const parent: Element | null = cur.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }
    const sameTag = Array.from(parent.children).filter(
      (c) => c.tagName === cur!.tagName,
    );
    const index = sameTag.indexOf(cur) + 1;
    parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${index})` : tag);
    cur = parent;
  }
  return parts.join(' > ');
}

function selectorMatchCount(doc: Document, selector: string): number | undefined {
  try {
    return doc.querySelectorAll(selector).length;
  } catch {
    return undefined;
  }
}

function componentStyleOf(style: CSSStyleDeclaration): MockupLiteComponentStyle {
  return {
    fontSize: style.fontSize,
    padding: compactPadding(
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
    ),
    color: style.color,
    backgroundColor: style.backgroundColor,
  };
}

function cssVarsOf(el: Element, computed: CSSStyleDeclaration): Record<string, string> | undefined {
  const inline = el.getAttribute('style') ?? '';
  const className = el.getAttribute('class') ?? '';
  const names = extractCssVarNames([inline, className]);
  // インラインstyleで定義している変数も拾う。
  const inlineStyle = (el as HTMLElement).style;
  if (inlineStyle) {
    for (let i = 0; i < inlineStyle.length; i++) {
      const prop = inlineStyle[i];
      if (prop.startsWith('--') && !names.includes(prop)) names.push(prop);
    }
  }
  if (names.length === 0) return undefined;
  const vars: Record<string, string> = {};
  for (const name of names.slice(0, 20)) {
    const value = computed.getPropertyValue(name).trim();
    if (value) vars[name] = value;
  }
  return Object.keys(vars).length > 0 ? vars : undefined;
}

function siblingRef(
  el: Element | null,
  collectedByElement: Map<Element, MockupLiteComponent>,
): MockupLiteSiblingRef | undefined {
  if (!el) return undefined;
  const collected = collectedByElement.get(el);
  if (collected) return { id: collected.id, name: collected.name };
  const preferred = el.id || el.getAttribute('data-testid');
  const name = componentName(el);
  return {
    id: preferred && preferred.trim().length > 0 ? preferred.trim() : `${implicitRole(el)}:${name || '(no name)'}`,
    name,
  };
}

function componentLayoutOf(
  el: Element,
  style: CSSStyleDeclaration,
  collectedByElement: Map<Element, MockupLiteComponent>,
): MockupLiteComponentLayout | undefined {
  const parent = el.parentElement;
  if (!parent) return undefined;
  const parentStyle = window.getComputedStyle(parent);
  const rowGap = parentStyle.rowGap;
  const columnGap = parentStyle.columnGap;
  const layout: MockupLiteComponentLayout = {
    parentDisplay: parentStyle.display,
    flexDirection: parentStyle.flexDirection,
    justifyContent: parentStyle.justifyContent,
    alignItems: parentStyle.alignItems,
    gap: rowGap === columnGap ? rowGap : `${rowGap} ${columnGap}`,
    position: style.position,
  };
  const prev = siblingRef(el.previousElementSibling, collectedByElement);
  if (prev) layout.prevSibling = prev;
  const next = siblingRef(el.nextElementSibling, collectedByElement);
  if (next) layout.nextSibling = next;
  return layout;
}

/** 見えている操作部品だけを集める。本人のデータを含む領域は含めない。 */
export function collectMockupLiteComponents(
  doc: Document = document,
  viewport: { width: number; height: number } = {
    width: window.innerWidth,
    height: window.innerHeight,
  },
): MockupLiteComponent[] {
  const seen = new Map<string, number>();
  const entries: { el: Element; style: CSSStyleDeclaration; component: MockupLiteComponent }[] = [];
  doc.querySelectorAll(COMPONENT_SELECTOR).forEach((el) => {
    if (el.closest('[aria-hidden="true"], [data-mockup-lite-ignore]')) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'hidden' || type === 'password') return;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // 表示領域と重なっていない部品は含めない。
    if (
      rect.right <= 0 ||
      rect.bottom <= 0 ||
      rect.left >= viewport.width ||
      rect.top >= viewport.height
    ) {
      return;
    }
    const role = implicitRole(el);
    const name = componentName(el);
    const preferred = el.id || el.getAttribute('data-testid');
    const id = makeComponentId(preferred, role, name, seen);
    const component: MockupLiteComponent = {
      id,
      name,
      role,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      style: componentStyleOf(style),
    };
    const selector = buildStableSelector(el);
    if (selector) {
      component.selector = selector;
      const count = selectorMatchCount(doc, selector);
      if (count !== undefined) component.selectorCount = count;
    }
    const className = (el.getAttribute('class') ?? '').trim();
    if (className) {
      component.className = className.length > 300 ? `${className.slice(0, 300)}…` : className;
    }
    const cssVars = cssVarsOf(el, style);
    if (cssVars) component.cssVars = cssVars;
    const known = knownComponentForId(id);
    if (known) {
      component.componentName = known.componentName;
      component.sourceFile = known.sourceFile;
    }
    entries.push({ el, style, component });
  });
  // 前後の部品は、集めた部品同士の id と揃えるため2周目で付ける。
  const byElement = new Map(entries.map((e) => [e.el, e.component]));
  for (const entry of entries) {
    const layout = componentLayoutOf(entry.el, entry.style, byElement);
    if (layout) entry.component.layout = layout;
  }
  return entries.map((e) => e.component);
}


// ---- 状態（overlay / tab / expanded / innerScroll）の記録と復元（v380） ----
//
// 名前の付け方（アプリ側定義）:
//   overlay / expanded / innerScroll の名前は data-testid → id →
//   aria-label の順で取る。どれも無い要素は状態に含めない
//   （学習データ・入力値・本文テキストは名前に入れない）。
//   tab は選択中 role=tab の名前（data-testid → id → aria-label →
//   表示文字）。無ければ画面名（app.screen と同じ値）。
// 復元は「状態の移動」だけ: 記録された名前のタブ選択・パネルを開く・
// 小さい画面を開く入口（data-mockup-lite-open="<名前>"、aria-controls、
// "<名前>-btn" の id）を押す・内側スクロールを戻す、以外はしない。
// 入口が見つからない・開けない部分は ok:false と実際の状態で正直に返す。

function stateNameOf(el: Element): string | null {
  const testId = el.getAttribute('data-testid');
  if (testId) return testId;
  if (el.id) return el.id;
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return normalizeComponentName(ariaLabel);
  return null;
}

function isVisibleForState(el: Element): boolean {
  if (el.closest('[aria-hidden="true"], [data-mockup-lite-ignore]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

const OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[data-testid$="-modal"]',
  '[data-testid$="-dialog"]',
  '[data-testid$="-sheet"]',
  '[data-testid$="-drawer"]',
  '[id$="-sheet"]',
  '[id$="-modal"]',
  '[id$="-dialog"]',
  '[id$="-drawer"]',
].join(',');

function visibleOverlays(doc: Document): { el: Element; name: string }[] {
  const found: { el: Element; name: string }[] = [];
  doc.querySelectorAll(OVERLAY_SELECTOR).forEach((el) => {
    const name = stateNameOf(el);
    if (!name || !isVisibleForState(el)) return;
    if (found.some((f) => f.name === name)) return;
    found.push({ el, name });
  });
  return found;
}

function selectedTabName(doc: Document): string | null {
  const tab = doc.querySelector('[role="tab"][aria-selected="true"]');
  if (!tab) return null;
  return stateNameOf(tab) ?? (normalizeComponentName(tab.textContent ?? '') || null);
}

function expandedNames(doc: Document): string[] {
  const names: string[] = [];
  const add = (name: string | null) => {
    if (name && !names.includes(name) && names.length < 50) names.push(name);
  };
  doc.querySelectorAll('[aria-expanded="true"]').forEach((el) => {
    if (isVisibleForState(el)) add(stateNameOf(el));
  });
  doc.querySelectorAll('details[open]').forEach((el) => {
    add(stateNameOf(el));
  });
  // 開いているパネル（data-testid が -panel で終わる見えているもの）
  doc.querySelectorAll('[data-testid$="-panel"]').forEach((el) => {
    if (isVisibleForState(el)) add(stateNameOf(el));
  });
  return names;
}

function innerScrolls(doc: Document): MockupLiteInnerScroll[] {
  const out: MockupLiteInnerScroll[] = [];
  doc.querySelectorAll('[data-testid], [id]').forEach((el) => {
    if (out.length >= 50) return;
    const he = el as HTMLElement;
    const scrollableY = he.scrollHeight > he.clientHeight + 4;
    const scrollableX = he.scrollWidth > he.clientWidth + 4;
    if (!scrollableY && !scrollableX) return;
    if (he.scrollTop <= 0 && he.scrollLeft <= 0) return;
    const id = stateNameOf(el);
    if (!id || out.some((o) => o.id === id)) return;
    out.push({ id, x: Math.round(he.scrollLeft), y: Math.round(he.scrollTop) });
  });
  return out;
}

/** 現在の状態を記録する。名前だけ返し、学習データ・入力値は含めない。 */
export function collectMockupLiteState(doc: Document = document): MockupLiteState {
  const overlays = visibleOverlays(doc);
  return {
    overlay: overlays.length > 0 ? overlays[overlays.length - 1].name : null,
    tab: selectedTabName(doc) ?? currentScreenName(),
    expanded: expandedNames(doc),
    innerScroll: innerScrolls(doc),
  };
}

function findByStateName(doc: Document, name: string): Element | null {
  return (
    doc.querySelector(`[data-testid="${name.replace(/"/g, '\\"')}"]`) ??
    doc.getElementById(name)
  );
}

/** 名前の小さい画面／パネルを開く入口。状態の移動以外には使わない。 */
function findStateOpener(doc: Document, name: string): HTMLElement | null {
  const byAttr = doc.querySelector(
    `[data-mockup-lite-open="${name.replace(/"/g, '\\"')}"]`,
  ) as HTMLElement | null;
  if (byAttr && isVisibleForState(byAttr)) return byAttr;
  const byControls = doc.querySelector(
    `[aria-controls="${name.replace(/"/g, '\\"')}"]`,
  ) as HTMLElement | null;
  if (byControls && isVisibleForState(byControls)) return byControls;
  for (const suffix of ['-btn', '-button', '-open']) {
    const el = doc.getElementById(`${name}${suffix}`) as HTMLElement | null;
    if (el && isVisibleForState(el)) return el;
  }
  return null;
}

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * 記録された状態まで戻す。戻せたかどうかと、実際の状態を返す。
 * 画面移動は呼び出し側（navigate ハンドラ）が先に行う。
 */
export async function restoreMockupLiteState(
  target: MockupLiteState,
  doc: Document = document,
): Promise<{ ok: boolean; state: MockupLiteState }> {
  let ok = true;

  // タブ選択（画面名と同じ場合は画面移動で済んでいる）
  if (target.tab && target.tab !== currentScreenName()) {
    const tabEl = Array.from(doc.querySelectorAll('[role="tab"]')).find(
      (el) =>
        stateNameOf(el) === target.tab ||
        normalizeComponentName(el.textContent ?? '') === target.tab,
    ) as HTMLElement | undefined;
    if (tabEl && tabEl.getAttribute('aria-selected') !== 'true') {
      tabEl.click();
      await nextFrame();
    }
    if (selectedTabName(doc) !== target.tab && currentScreenName() !== target.tab) {
      ok = false;
    }
  }

  // 開いているパネル
  for (const name of target.expanded) {
    if (expandedNames(doc).includes(name)) continue;
    const el = findByStateName(doc, name);
    if (el && el.tagName.toLowerCase() === 'details') {
      (el as HTMLDetailsElement).open = true;
      continue;
    }
    const toggle = el?.getAttribute('aria-expanded') === 'false' ? (el as HTMLElement) : null;
    const opener = toggle ?? findStateOpener(doc, name);
    if (opener) {
      opener.click();
      await nextFrame();
      await nextFrame();
    }
    if (!expandedNames(doc).includes(name)) ok = false;
  }

  // 小さい画面（モーダル／シート等）
  if (target.overlay) {
    if (!visibleOverlays(doc).some((o) => o.name === target.overlay)) {
      const opener = findStateOpener(doc, target.overlay);
      if (opener) {
        opener.click();
        await nextFrame();
        await nextFrame();
      }
    }
    if (!visibleOverlays(doc).some((o) => o.name === target.overlay)) ok = false;
  }

  // 内側スクロール
  for (const item of target.innerScroll) {
    const el = findByStateName(doc, item.id) as HTMLElement | null;
    if (!el) {
      ok = false;
      continue;
    }
    el.scrollTo({ left: item.x, top: item.y, behavior: 'instant' as ScrollBehavior });
  }

  return { ok, state: collectMockupLiteState(doc) };
}

let initialized = false;

/**
 * 埋め込み時のみ連携口を開く。通常表示（親＝自分）では何もしない。
 * 要求は形式（プロトコル）が合うものだけ受け付け、操作命令は受けない。
 * 親の素性が見えない埋め込み（event.origin が "null" 等）でも、
 * 見えている部品の名前・役割・位置だけは返す（本人承認済み）。
 * ready は初期化時と読み込み完了時の2回送り、遅れて聞き始めた親にも届く
 * ようにする。宛先は許可リストに合う親オリジンが取れればその宛先、
 * 取れなければ "*"（ready の中身は名前と版だけ）。
 */
export function initMockupLiteBridge(): void {
  if (initialized) return;
  if (typeof window === 'undefined' || window.parent === window) return;
  initialized = true;

  window.addEventListener('message', (event: MessageEvent) => {
    const source = event.source as Window | null;
    if (!source || typeof source.postMessage !== 'function') return;
    // 画面移動（v378）。受け付ける操作はこれだけ。移動できない画面名は
    // ok:false で、今の画面名を返して知らせる。
    const navigate = parseMockupLiteNavigateRequest(event.data);
    if (navigate) {
      const movedTo = screenHost ? screenHost.navigate(navigate.screen) : null;
      const screenOk = movedTo !== null;
      const reply = async () => {
        if (screenOk) {
          window.scrollTo({ left: navigate.scrollX, top: navigate.scrollY, behavior: 'instant' });
        }
        // 状態（小さい画面・タブ・パネル・内側スクロール）まで戻す（v380）。
        // 戻せない部分があれば ok:false で、実際の状態を正直に返す。
        let ok = screenOk;
        let state = collectMockupLiteState(document);
        if (screenOk && navigate.state) {
          const restored = await restoreMockupLiteState(navigate.state, document);
          ok = restored.ok;
          state = restored.state;
          window.scrollTo({ left: navigate.scrollX, top: navigate.scrollY, behavior: 'instant' });
        }
        source.postMessage(
          buildMockupLiteNavigatedMessage({
            requestId: navigate.requestId,
            ok,
            screen: movedTo ?? currentScreenName(),
            state,
          }),
          { targetOrigin: resolveMockupLiteReplyTargetOrigin(event.origin) },
        );
      };
      // 切り替え先が描かれてからスクロールを戻し、その後に返事する。
      requestAnimationFrame(() => requestAnimationFrame(() => void reply()));
      return;
    }
    const request = parseMockupLiteRequest(event.data);
    if (!request) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const message = buildMockupLiteComponentsMessage({
      requestId: request.requestId,
      screen: currentScreenName(),
      url: `${window.location.origin}${window.location.pathname}`,
      viewport,
      components: collectMockupLiteComponents(document, viewport),
      state: collectMockupLiteState(document),
    });
    source.postMessage(message, {
      targetOrigin: resolveMockupLiteReplyTargetOrigin(event.origin),
    });
  });

  const sendReady = () => {
    window.parent.postMessage(buildMockupLiteReadyMessage(), {
      targetOrigin: resolveMockupLiteReadyTargetOrigin(
        window.location.ancestorOrigins?.[0] ?? null,
        document.referrer,
      ),
    });
  };
  sendReady();
  if (document.readyState !== 'complete') {
    window.addEventListener('load', sendReady, { once: true });
  }
}
