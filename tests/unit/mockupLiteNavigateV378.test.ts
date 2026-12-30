// v378: mockup-lite「場所を見る」用の画面移動受け口。
import { describe, expect, it } from 'vitest';
import {
  buildMockupLiteNavigatedMessage,
  mockupLiteScreenNameForTab,
  mockupLiteTabForScreen,
  parseMockupLiteNavigateRequest,
} from '../../src/lib/mockupLiteBridge';

describe('画面名とタブの対応', () => {
  it('タブから画面名（app.screen の値）を返す', () => {
    expect(mockupLiteScreenNameForTab('home')).toBe('ホーム');
    expect(mockupLiteScreenNameForTab('materials')).toBe('問題一覧');
    expect(mockupLiteScreenNameForTab('catalog')).toBe('問題一覧');
    expect(mockupLiteScreenNameForTab('today')).toBe('今日のおすすめ');
    expect(mockupLiteScreenNameForTab('review')).toBe('今日のおすすめ');
    expect(mockupLiteScreenNameForTab('candidates')).toBe('候補箱');
    expect(mockupLiteScreenNameForTab('vault')).toBe('保管庫');
    // 演習は主タブではなく問題一覧側の補助へ寄せる
    expect(mockupLiteScreenNameForTab('examSet')).toBe('問題一覧');
  });
  it('画面名でもタブIDでも受け付ける', () => {
    expect(mockupLiteTabForScreen('ホーム')).toBe('home');
    expect(mockupLiteTabForScreen('home')).toBe('home');
    expect(mockupLiteTabForScreen('問題一覧')).toBe('materials');
    expect(mockupLiteTabForScreen('catalog')).toBe('materials');
    expect(mockupLiteTabForScreen('今日のおすすめ')).toBe('today');
    expect(mockupLiteTabForScreen('review')).toBe('today');
    expect(mockupLiteTabForScreen('examVault')).toBe('vault');
  });
  it('移動できない画面名は null', () => {
    expect(mockupLiteTabForScreen('存在しない画面')).toBeNull();
    expect(mockupLiteTabForScreen('')).toBeNull();
    expect(mockupLiteTabForScreen(null)).toBeNull();
    expect(mockupLiteTabForScreen(42)).toBeNull();
  });
});

describe('navigate 要求の受け付け', () => {
  it('正しい要求だけ受け付け、スクロール値を整える', () => {
    expect(
      parseMockupLiteNavigateRequest({
        type: 'mockup-lite:navigate',
        protocol: 1,
        requestId: 'n1',
        screen: '問題一覧',
        scrollX: 0,
        scrollY: 640,
      }),
    ).toEqual({ requestId: 'n1', screen: '問題一覧', scrollX: 0, scrollY: 640, state: null });
    expect(
      parseMockupLiteNavigateRequest({
        type: 'mockup-lite:navigate',
        protocol: 1,
        requestId: 7,
        screen: 'home',
        scrollY: -5,
      }),
    ).toEqual({ requestId: 7, screen: 'home', scrollX: 0, scrollY: 0, state: null });
  });
  it('移動以外の操作・版違い・画面名なしは受け付けない', () => {
    expect(
      parseMockupLiteNavigateRequest({ type: 'mockup-lite:click', protocol: 1, requestId: 'n', screen: 'home' }),
    ).toBeNull();
    expect(
      parseMockupLiteNavigateRequest({ type: 'mockup-lite:navigate', protocol: 2, requestId: 'n', screen: 'home' }),
    ).toBeNull();
    expect(
      parseMockupLiteNavigateRequest({ type: 'mockup-lite:navigate', protocol: 1, requestId: 'n' }),
    ).toBeNull();
    expect(parseMockupLiteNavigateRequest(null)).toBeNull();
  });
  it('返事は仕様の形で、学習データ欄を持たない', () => {
    const state = { overlay: null, tab: '問題一覧', expanded: [], innerScroll: [] };
    expect(buildMockupLiteNavigatedMessage({ requestId: 'n1', ok: true, screen: '問題一覧', state })).toEqual({
      type: 'mockup-lite:navigated',
      protocol: 1,
      requestId: 'n1',
      ok: true,
      screen: '問題一覧',
      state,
    });
    expect(buildMockupLiteNavigatedMessage({ requestId: 'n2', ok: false, screen: 'ホーム', state }).ok).toBe(false);
  });
});
