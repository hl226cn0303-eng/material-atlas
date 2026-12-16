// Direct HTTP / API image search channels that run without launching a browser.
// 1) Baidu Graph direct upload + pcsimi JSON (zero browser overhead, works on LAN/mobile).
// 2) Optional Google Lens API adapter (SearchApi.io or SerpApi) configured via env or local loopback memory.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

let runtimeLensConfig = { provider: null, apiKey: '' };

export function lensApiStatus() {
  return {
    configured: Boolean(runtimeLensConfig.apiKey),
    provider: runtimeLensConfig.provider || null
  };
}

export function configureLensApi({ provider = 'searchapi', apiKey = '' } = {}) {
  const cleanProvider = String(provider || 'searchapi').trim().toLowerCase();
  if (!['searchapi', 'serpapi'].includes(cleanProvider)) {
    throw new Error('仅支持 searchapi 或 serpapi 作为 Google Lens API 服务商。');
  }
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    runtimeLensConfig = { provider: null, apiKey: '' };
    return lensApiStatus();
  }
  if (cleanKey.length < 12 || cleanKey.length > 512 || /[\r\n\s]/.test(cleanKey)) {
    throw new Error('Google Lens API 密钥格式无效。');
  }
  runtimeLensConfig = { provider: cleanProvider, apiKey: cleanKey };
  return lensApiStatus();
}

function safeHttps(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

export function extractBaiduItemsFromPayload(payload) {
  const rawList =
    payload?.data?.list ||
    payload?.list ||
    payload?.data?.cardData?.find?.(c => Array.isArray(c?.tplData?.list))?.tplData?.list ||
    [];
  const items = [];
  const seen = new Set();
  for (const entry of rawList) {
    const image = safeHttps(entry?.thumbUrl || entry?.image_src || entry?.objUrl || entry?.objURL || entry?.fromUrlImg);
    const url = safeHttps(entry?.fromUrl || entry?.fromURL || entry?.url || entry?.pageUrl) || image;
    if (!image || !url || seen.has(image)) continue;
    try {
      const host = new URL(image).hostname;
      if (/^shitu-query/i.test(host)) continue;
    } catch {
      continue;
    }
    seen.add(image);
    const title = String(entry?.title || entry?.textHost || entry?.fromPageTitle || '百度识图参考案例')
      .replace(/<[^>]+>/g, '')
      .trim()
      .slice(0, 160) || '百度识图参考案例';
    items.push({
      id: 'baidu-' + items.length,
      provider: 'baidu',
      image,
      url,
      title
    });
    if (items.length >= 32) break;
  }
  return items;
}

export function extractBaiduItemsFromHtml(html) {
  if (typeof html !== 'string' || !html) return [];
  const match = html.match(/window\.cardData\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  try {
    const cards = JSON.parse(match[1]);
    return extractBaiduItemsFromPayload({ data: { cardData: cards } });
  } catch {
    return [];
  }
}

export async function searchBaiduDirect(buffer, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type: 'image/jpeg' }), 'material-region.jpg');
  form.append('tn', 'pc');
  form.append('from', 'pc');
  form.append('image_source', 'PC_UPLOAD_SEARCH_FILE');
  form.append('range', '{"page_from":"searchIndex"}');

  let uploadRes;
  try{uploadRes = await fetchImpl('https://graph.baidu.com/upload', {
    method: 'POST',
    headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' },
    body: form,
    signal: AbortSignal.timeout(timeoutMs)
  });}catch(error){
    const code=error?.cause?.code||error?.code;
    if(['ENOTFOUND','EAI_AGAIN'].includes(code))throw new Error('当前网络无法解析 graph.baidu.com，百度原站暂不可达。请恢复网络或 DNS 后重试。');
    if(['TimeoutError','AbortError'].includes(error?.name))throw new Error('百度识图连接超时，请稍后重试或在 Chrome 中检查原站。');
    throw new Error('当前网络无法连接百度识图，请在 Chrome 中检查原站后重试。');
  }
  if (!uploadRes.ok) throw new Error('百度识图直连上传失败（HTTP ' + uploadRes.status + '）');
  const uploadJson = await uploadRes.json();
  const pageUrl = safeHttps(uploadJson?.data?.url);
  const sign = uploadJson?.data?.sign || (pageUrl ? new URL(pageUrl).searchParams.get('sign') : null);
  if (!sign || !pageUrl) throw new Error('百度识图直连未返回有效的识图标识。');

  let items = [];
  // 1) Fast JSON endpoint for visually similar results.
  try {
    const simiUrl = 'https://graph.baidu.com/ajax/pcsimi?sign=' + encodeURIComponent(sign) + '&pn=0&rn=32';
    const simiRes = await fetchImpl(simiUrl, {
      headers: { 'User-Agent': UA, Referer: pageUrl, Accept: 'application/json, text/plain, */*' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (simiRes.ok) {
      const simiJson = await simiRes.json();
      items = extractBaiduItemsFromPayload(simiJson);
    }
  } catch {}

  // 2) Fallback: parse embedded cardData directly from the result page HTML.
  if (!items.length) {
    const htmlRes = await fetchImpl(pageUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (htmlRes.ok) {
      items = extractBaiduItemsFromHtml(await htmlRes.text());
    }
  }

  if (!items.length) throw new Error('百度识图直连暂未返回相似图列表。');
  return {
    id: 'baidu',
    name: '百度识图',
    state: 'ready',
    transport: 'direct',
    mode: 'image',
    imageSubmitted: true,
    uploadAttempted: true,
    resultConfirmed: true,
    hasFrame: false,
    url: pageUrl,
    items,
    message: '后端直连已返回 ' + items.length + ' 张相似图 · 无需打开浏览器。',
    diagnostic: { stage: 'results_confirmed', inputCount: 0, confirmClicked: false, candidates: items.length, channel: 'direct_http' }
  };
}

export function extractGoogleLensApiItems(payload) {
  const matches = payload?.visual_matches || payload?.image_results || [];
  const items = [];
  const seen = new Set();
  for (const m of matches) {
    const image = safeHttps(m?.thumbnail || m?.image?.link || m?.image);
    const url = safeHttps(m?.link || m?.source_url || m?.url) || image;
    if (!image || !url || seen.has(image)) continue;
    seen.add(image);
    items.push({
      id: 'google-' + items.length,
      provider: 'google',
      image,
      url,
      title: String(m?.title || m?.source || 'Google Lens 参考案例').slice(0, 160)
    });
    if (items.length >= 24) break;
  }
  return items;
}

export async function searchGoogleLensDirect({ publicImageUrl, fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  if (!runtimeLensConfig.apiKey || !runtimeLensConfig.provider) {
    return { supported: false };
  }
  const safeUrl = safeHttps(publicImageUrl);
  if (!safeUrl) {
    return { supported: false, reason: 'Google Lens API 需要可公网访问的图片地址，当前已回退浏览器模式。' };
  }
  const endpoint =
    runtimeLensConfig.provider === 'searchapi'
      ? 'https://www.searchapi.io/api/v1/search?engine=google_lens&search_type=visual_matches&hl=zh-CN&url=' +
        encodeURIComponent(safeUrl) +
        '&api_key=' +
        encodeURIComponent(runtimeLensConfig.apiKey)
      : 'https://serpapi.com/search.json?engine=google_lens&hl=zh-CN&url=' +
        encodeURIComponent(safeUrl) +
        '&api_key=' +
        encodeURIComponent(runtimeLensConfig.apiKey);

  const res = await fetchImpl(endpoint, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error('Google Lens API 响应异常（HTTP ' + res.status + '）');
  const json = await res.json();
  const items = extractGoogleLensApiItems(json);
  const resultUrl =
    safeHttps(json?.search_metadata?.google_lens_url || json?.search_metadata?.request_url) ||
    'https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(safeUrl);
  if (!items.length) throw new Error('Google Lens API 未返回相似图。');
  return {
    supported: true,
    pane: {
      id: 'google',
      name: 'Google Lens',
      state: 'ready',
      transport: 'api',
      mode: 'image',
      imageSubmitted: true,
      uploadAttempted: true,
      resultConfirmed: true,
      hasFrame: false,
      url: resultUrl,
      items,
      message: 'Google Lens API 已返回 ' + items.length + ' 张相似图 · 免人机验证。',
      diagnostic: { stage: 'results_confirmed', inputCount: 0, confirmClicked: false, candidates: items.length, channel: runtimeLensConfig.provider }
    }
  };
}
