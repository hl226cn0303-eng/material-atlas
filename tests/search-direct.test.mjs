import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  extractBaiduItemsFromPayload,
  extractBaiduItemsFromHtml,
  searchBaiduDirect,
  extractGoogleLensApiItems,
  configureLensApi,
  lensApiStatus
} from '../lib/search-direct.mjs';
import { imageResultLocation } from '../lib/search-evidence.mjs';
import { studioURL, providerPage } from '../chrome-extension/policy.mjs';

test('direct search describes DNS failure without leaking transport internals',async()=>{
 await assert.rejects(searchBaiduDirect(Buffer.from('test'),{fetchImpl:async()=>{throw Object.assign(new Error('private transport details'),{cause:{code:'ENOTFOUND'}});}}),error=>/无法解析 graph.baidu.com/.test(error.message)&&!error.message.includes('private'));
});

test('baidu direct parser filters self query image and extracts valid results', () => {
  const items = extractBaiduItemsFromPayload({
    data: {
      list: [
        { thumbUrl: 'https://shitu-query-bj.bj.bcebos.com/query.jpg', fromUrl: 'https://example.com/q', title: 'query' },
        { thumbUrl: 'https://mms1.baidu.com/it/u=1,2&fm=253', fromUrl: 'https://www.archdaily.com/case-1', title: '<b>微水泥</b>墙面案例' },
        { thumbUrl: 'http://insecure.example/a.jpg', fromUrl: 'https://example.com/bad', title: 'bad' }
      ]
    }
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].image, 'https://mms1.baidu.com/it/u=1,2&fm=253');
  assert.equal(items[0].url, 'https://www.archdaily.com/case-1');
  assert.equal(items[0].title, '微水泥墙面案例');
});

test('baidu direct html fallback parses window.cardData cleanly', () => {
  const html = `<script>window.cardData = [{"tplData":{"list":[{"thumbUrl":"https://t1.baidu.com/it/u=9,8","fromUrl":"https://huaban.com/pins/123","title":"橡木饰面"}]}}];</script>`;
  const items = extractBaiduItemsFromHtml(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '橡木饰面');
});

test('searchBaiduDirect executes upload -> pcsimi flow without a browser', async () => {
  const mockFetch = async (url) => {
    if (String(url).includes('/upload')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { sign: 'abc123sign', url: 'https://graph.baidu.com/s?sign=abc123sign' } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: { list: [{ thumbUrl: 'https://mms0.baidu.com/it/u=5,6', fromUrl: 'https://www.zcool.com.cn/work/Z123.html', title: '水磨石大堂' }] }
      })
    };
  };
  const pane = await searchBaiduDirect(Buffer.from('fake-jpeg'), { fetchImpl: mockFetch });
  assert.equal(pane.state, 'ready');
  assert.equal(pane.transport, 'direct');
  assert.equal(pane.url, 'https://graph.baidu.com/s?sign=abc123sign');
  assert.equal(pane.items.length, 1);
});

test('google lens api config and regional google domains work across regions', () => {
  const status = configureLensApi({ provider: 'searchapi', apiKey: 'test_api_key_1234567890' });
  assert.deepEqual(status, { configured: true, provider: 'searchapi' });
  assert.equal(lensApiStatus().configured, true);
  configureLensApi({ apiKey: '' });
  assert.equal(lensApiStatus().configured, false);

  const items = extractGoogleLensApiItems({
    visual_matches: [{ thumbnail: 'https://encrypted-tbn0.gstatic.com/images?q=1', link: 'https://www.dezeen.com/1', title: 'Travertine lobby' }]
  });
  assert.equal(items.length, 1);
  assert.equal(imageResultLocation('google', 'https://www.google.com.au/search?vsrid=abc&udm=26'), true);
  assert.equal(providerPage('google', 'https://www.google.com.au/search?vsrid=abc'), true);
  assert.equal(providerPage('google', 'https://www.google.co.jp/imghp?hl=zh-CN'), true);
});

test('chrome extension 2.0.0 removes debugger permission and supports private LAN IPs', async () => {
  const manifest = JSON.parse(await fs.readFile(new URL('../chrome-extension/manifest.json', import.meta.url), 'utf8'));
  assert.match(manifest.version, /^2\.\d+\.\d+$/);
  assert.equal(manifest.permissions.includes('debugger'), false);
  assert.equal(manifest.permissions.includes('storage'), true);
  assert.equal(studioURL('http://192.168.1.88:4177/?board=test'), true);
  assert.equal(studioURL('http://10.0.0.15:4177/'), true);
  assert.equal(studioURL('https://evil.example:4177/'), false);
});
