import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGzyList,parseGzyDetail,parseBaixList,normalizeUnit,parsePrice,prepareQuote,quoteQuery,materialQuotes,publicPage} from '../lib/material-quotes.mjs';
const C=globalThis.MaterialCost;
const gzy='<li><a href="/material/details/123"><div class="names">免漆木饰面</div></a><p class="c-red">￥<span class="emSize20">68.00</span></p><span>规格：2440*1220</span><span>配送地：浙江省</span><span class="c-666">示例供应商</span></li>';
const detail='<div class="goods-describe f-l"><form><h5>免漆木饰面</h5><p class="market_price"><span class="price">￥68.00</span></p><p><span>品牌</span><span>测试牌</span></p><p>税率 商家未设置</p><p>运费 运费到付</p><span class="specification_btn">2440*1220</span><div class="quantityGoods"><span class="ml-10 f-12 c-999">平米</span></div></form></div><span class="price">99999</span>';
const baix='<li id="item_999"><h3 class="title_list"><a>竹木饰面</a></h3><dl><dt>最少起订</dt><dd>100 平方米</dd><dt>更新时间</dt><dd>2026-03-17 09:27</dd></dl><div class="extension_right"><span class="su-price"><font>￥</font>29.90<font><span>/平方米</span></font></span><p><a>测试供应商</a></p><p>所在地：山东-临沂市</p></div></li>';
const q=quoteQuery({materialId:'wood',keyword:'木饰面',city:'上海'});
test('public detail verifies price/unit and ignores recommendation prices',()=>{
  const item=parseGzyDetail(detail,parseGzyList(gzy)[0]);assert.equal(item.rawPrice,'￥68.00');assert.equal(item.unit,'m2');assert.equal(item.brand,'测试牌');
  const p=prepareQuote(item,q,'2026-11-18').product;assert.equal(p.priceLow,68);assert.equal(p.quoteDate,'');assert.equal(p.retrievedAt,'2026-11-18');assert.match(p.inclusions,/运费到付/);assert.equal(p.city,'');
  assert.equal(prepareQuote({...item,rawUnit:'',unit:null},q,'2026-11-18').usable,false);
  assert.equal(prepareQuote({...item,multipleSpecifications:true},q,'2026-11-18').usable,false);
  assert.equal(prepareQuote({...item,name:'木饰面样品专拍'},q,'2026-11-18').usable,false);
  assert.equal(prepareQuote({...item,name:'木饰面金属条'},q,'2026-11-18'),null);
});
test('negotiated, zero, placeholder, unsupported and gated prices cannot enter budgets',()=>{
  for(const p of ['议价','面议','￥0.00','0.01','9999','100起至200','$100'])assert.equal(parsePrice(p),null);
  assert.deepEqual(parsePrice('¥100–120'),{low:100,high:120});assert.equal(normalizeUnit('kg'),null);assert.equal(normalizeUnit('张'),'piece');
  assert.equal(parseGzyList(gzy.replace('c-red','c-red isVisible')).length,0);
  const item=parseGzyDetail(detail.replace('market_price','market_price isVisible'),parseGzyList(gzy)[0]);assert.equal(item.unit,null);
  // The whole price container can itself be gated, not just its descendants.
  assert.equal(prepareQuote(item,q,'2026-11-18').usable,false);
});
test('source timestamp and minimum order survive adoption and affect costs',()=>{
  const item=parseBaixList(baix)[0];assert.equal(item.minimumQuantity,100);assert.equal(item.sourceUpdated,'2026-03-17');assert.equal(item.rawUnit,'平方米');
  const p=prepareQuote(item,q,'2026-11-18').product;assert.equal(p.minimumOrder,'100 平方米');
  const estimate=C.estimate(p,C.safeCost({area:10,lossPercent:0,laborLow:0,laborHigh:0,auxLow:0,auxHigh:0,otherLow:0,otherHigh:0}),'2026-11-18');
  assert.equal(estimate.quantity,100);assert.equal(estimate.material.low,2990);assert.ok(estimate.warnings.some(x=>x.includes('180天')));
  assert.equal(C.safeCost({selected:p}).selected.sourceUpdated,'2026-03-17');
});
test('same query deduplicates, source failures stay explicit, adoption trusts server records',async()=>{
  let requests=0;const db=materialQuotes({now:()=>new Date('2026-11-18T03:00:00Z'),read:async url=>{requests++;if(url.includes('51jcwpt'))throw new Error('HTTP 503');return url.includes('/details/')?detail:gzy;}});
  const [a,b]=await Promise.all([db.search(q),db.search(q)]);assert.equal(a.id,b.id);assert.equal(requests,3);assert.equal(a.sources[1].state,'unavailable');
  const p=db.adopt({searchId:a.id,itemId:a.items[0].id,priceLow:1,tier:'premium'});assert.equal(p.priceLow,68);assert.equal(p.tier,'premium');assert.equal(p.sourceType,'web');
  assert.throws(()=>db.adopt({searchId:'missing',itemId:a.items[0].id}));
});
test('query and fetch allowlists refuse arbitrary hosts and paths before network',async()=>{
  assert.throws(()=>quoteQuery({materialId:'__proto__'}));
  for(const url of ['http://www.gzy360.com/material/details/1','https://user:pass@www.gzy360.com/material/details/1','https://localhost/api','https://www.gzy360.com/user/profile','https://www.51jcwpt.com/member/'])await assert.rejects(publicPage(url));
});
