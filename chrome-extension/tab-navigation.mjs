// Provider tabs stay beside the dashboard that owns the search.
function windowId(sender){
  const id=sender.tab?.windowId;
  if(!Number.isInteger(id)||id<0)throw new Error('当前看板窗口不可用，请在浏览器标签页重新打开材境。');
  return id;
}
export function createSearchTab(browser,sender,url,active=false){
  return browser.tabs.create({url,active,windowId:windowId(sender)});
}
export async function focusSearchTab(browser,sender,tabId,fallbackURL){
  const owner=windowId(sender);
  let tab=await browser.tabs.get(tabId).catch(()=>null);
  if(!tab)return createSearchTab(browser,sender,fallbackURL,true);
  if(tab.windowId!==owner)await browser.tabs.move(tab.id,{windowId:owner,index:-1});
  tab=await browser.tabs.update(tab.id,{active:true});
  await browser.windows.update(owner,{focused:true}).catch(()=>{});
  return tab;
}
