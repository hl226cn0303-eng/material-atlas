import test from 'node:test';
import assert from 'node:assert/strict';
import {imageResultLocation} from '../lib/search-evidence.mjs';

test('homepages and verification pages cannot be treated as image-search results',()=>{
  for(const [id,url] of [['huaban','https://huaban.com/'],['huaban','https://huaban.com/search?q=sofa'],['pinterest','https://au.pinterest.com/'],['google','https://www.google.com/sorry/index'],['baidu','https://image.baidu.com/']])assert.equal(imageResultLocation(id,url),false,url);
  assert.equal(imageResultLocation('baidu','https://graph.baidu.com/s?entrance=GENERAL'),true);
  assert.equal(imageResultLocation('baidu','https://graph.baidu.com.evil.example/s'),false);
  assert.equal(imageResultLocation('google','https://www.google.com/search?udm=26'),true);
  assert.equal(imageResultLocation('google','https://www.google.com/search?vsrid=sample'),true);
  assert.equal(imageResultLocation('google','https://www.google.com/search?udm=2&q=stone'),false);
  assert.equal(imageResultLocation('google','https://www.google.com/search?q=stone'),false);
  assert.equal(imageResultLocation('huaban','https://huaban.com/search/image/'),true);
  assert.equal(imageResultLocation('huaban','https://huaban.com/similar?bucket=public-image&key=example'),true);
  assert.equal(imageResultLocation('huaban','https://huaban.com/similar'),false);
});

test('Pinterest Lens results are distinct from a text query',()=>{
  assert.equal(imageResultLocation('pinterest','https://www.pinterest.com/lens-search/'),true);
  assert.equal(imageResultLocation('pinterest','https://www.pinterest.com/search/pins/?q=light'),false);
});
