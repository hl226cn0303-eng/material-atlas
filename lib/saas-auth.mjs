import {createHash,randomBytes,scrypt as nodeScrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const scrypt=promisify(nodeScrypt);
const PASSWORD_MIN=8;
const PASSWORD_MAX=128;
const SESSION_BYTES=32;

function bytes(value){return Buffer.from(String(value),'utf8');}
function authError(message,code){return Object.assign(new Error(message),{statusCode:400,code});}

export function normalizeEmail(value){
  const email=typeof value==='string'?value.trim().toLowerCase():'';
  if(email.length<3||email.length>320||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw authError('邮箱格式无效。','INVALID_EMAIL');
  return email;
}

export function validatePassword(value){
  if(typeof value!=='string'||value.length<PASSWORD_MIN||value.length>PASSWORD_MAX)throw authError(`密码长度必须为 ${PASSWORD_MIN} 至 ${PASSWORD_MAX} 个字符。`,'INVALID_PASSWORD');
  if(bytes(value).length>512)throw authError('密码长度超出限制。','INVALID_PASSWORD');
  return value;
}

export async function hashPassword(password){
  validatePassword(password);
  const salt=randomBytes(16);
  const derived=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

export async function verifyPassword(password,encoded){
  if(typeof password!=='string'||typeof encoded!=='string')return false;
  const parts=encoded.split('$');
  if(parts.length!==6||parts[0]!=='scrypt')return false;
  const [,n,r,p,saltValue,hashValue]=parts;
  const N=Number(n),R=Number(r),P=Number(p);
  if(!Number.isInteger(N)||!Number.isInteger(R)||!Number.isInteger(P)||N<16384||R<1||P<1)return false;
  try{
    const salt=Buffer.from(saltValue,'base64url');
    const expected=Buffer.from(hashValue,'base64url');
    const actual=Buffer.from(await scrypt(password,salt,expected.length,{N,r:R,p:P,maxmem:64*1024*1024}));
    return actual.length===expected.length&&timingSafeEqual(actual,expected);
  }catch{return false;}
}

export function createSessionToken(){
  const token=randomBytes(SESSION_BYTES).toString('base64url');
  return {token,tokenHash:hashToken(token)};
}

export function hashToken(token){
  if(typeof token!=='string'||token.length<20)throw Object.assign(new Error('会话令牌无效。'),{statusCode:401,code:'SESSION_INVALID'});
  return createHash('sha256').update(token,'utf8').digest('hex');
}

export function readBearerToken(req){
  const authorization=String(req.headers?.authorization||'');
  if(/^Bearer\s+/i.test(authorization))return authorization.replace(/^Bearer\s+/i,'').trim();
  const cookie=String(req.headers?.cookie||'');
  const match=cookie.match(/(?:^|;\s*)ma_session=([^;]+)/);
  if(!match)return '';
  try{return decodeURIComponent(match[1]);}catch{return '';}
}

export function sessionCookie(token,maxAgeSeconds,{secure=process.env.NODE_ENV==='production'}={}){
  return `ma_session=${encodeURIComponent(token)}; Max-Age=${Math.max(0,Math.floor(maxAgeSeconds))}; Path=/; HttpOnly; SameSite=Lax${secure?'; Secure':''}`;
}

export function clearSessionCookie({secure=process.env.NODE_ENV==='production'}={}){return `ma_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure?'; Secure':''}`;}

export function sessionExpiresIn(days=30){return new Date(Date.now()+days*24*60*60*1000);}
