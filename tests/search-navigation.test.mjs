import test from 'node:test';
import assert from 'node:assert/strict';
import {externalSearchLink} from '../lib/search-navigation.mjs';
test('external image sources never replace the search result tab',()=>{
  assert.equal(externalSearchLink('baidu','https://item.taobao.com/item.htm?id=1'),'https://item.taobao.com/item.htm?id=1');
  for(const url of ['https://graph.baidu.com/s?x=1','javascript:alert(1)','http://localhost/','https://user:password@example.com/'])assert.equal(externalSearchLink('baidu',url),null);
  assert.equal(externalSearchLink('huaban','https://huaban.com/pins/123'),null);
  assert.equal(externalSearchLink('zcool','https://www.zcool.com.cn/work/example.html'),null);
});
