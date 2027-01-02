export function createRateLimiter({now=()=>Date.now(),windowMs=60_000,maxEntries=10_000}={}){
  const buckets=new Map();
  function prune(timestamp){
    for(const [key,bucket] of buckets){
      if(timestamp-bucket.startedAt>=windowMs)buckets.delete(key);
    }
    while(buckets.size>maxEntries)buckets.delete(buckets.keys().next().value);
  }
  return {
    check(key,limit){
      const timestamp=now();
      prune(timestamp);
      const normalized=String(key||'').slice(0,320);
      let bucket=buckets.get(normalized);
      if(!bucket||timestamp-bucket.startedAt>=windowMs){
        bucket={startedAt:timestamp,count:0};
        buckets.set(normalized,bucket);
      }
      if(bucket.count>=limit){
        const retryAfter=Math.max(1,Math.ceil((windowMs-(timestamp-bucket.startedAt))/1000));
        throw Object.assign(new Error('请求过于频繁，请稍后重试。'),{statusCode:429,code:'RATE_LIMITED',retryAfter});
      }
      bucket.count++;
    },
    clear(key){buckets.delete(String(key||'').slice(0,320));},
    size(){return buckets.size;}
  };
}
