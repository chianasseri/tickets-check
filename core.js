/* core.js — دسترسی به GitHub فقط با توکن (مشترک بین مادر و کنترل) */
const TK=(()=>{
const enc=new TextEncoder(),dec=new TextDecoder();
const LS=(k,v)=>{try{if(v===undefined){const s=localStorage.getItem(k);return s==null?null:JSON.parse(s)}if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){}return null};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rnd=n=>{const a=new Uint8Array(n);crypto.getRandomValues(a);return[...a].map(x=>'abcdefghjkmnpqrstuvwxyz23456789'[x%31]).join('')};
const fa2en=s=>String(s).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const nz=s=>fa2en(s).replace(/ي/g,'ی').replace(/ك/g,'ک').toLowerCase();
const toFa=s=>String(s).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
function okNid(c){if(!/^\d{10}$/.test(c)||/^(\d)\1{9}$/.test(c))return false;let s=0;for(let i=0;i<9;i++)s+=c[i]*(10-i);const r=s%11;return r<2?+c[9]===r:+c[9]===11-r}
async function sig(secret,id){const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const s=await crypto.subtle.sign('HMAC',k,enc.encode(id));return[...new Uint8Array(s)].slice(0,6).map(b=>b.toString(16).padStart(2,'0')).join('')}
function b64(buf){let s='';const b=new Uint8Array(buf);for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(s)}
function unb64(s){const r=atob(s),b=new Uint8Array(r.length);for(let i=0;i<r.length;i++)b[i]=r.charCodeAt(i);return b}

/* ---- وضعیت دسترسی ---- */
const S={tok:LS('tk-token'),repo:LS('tk-repo'),onLost(){}};
const mkErr=(m,k)=>{const e=new Error(m);e.kind=k;return e};
const errMsg=e=>(e&&e.message)||'خطا';
function wipe(){S.tok=null;S.repo=null;for(const k of Object.keys(localStorage))if(k.startsWith('tk-')&&k!=='tk-dev'&&k!=='tk-devname')localStorage.removeItem(k)}
function lost(){wipe();S.onLost()}
function logout(){wipe()}

/* ---- GitHub ---- */
async function gh(method,path,body,accept,tok){
 const t=tok||S.tok;if(!t)throw mkErr('auth','auth');
 let r;try{r=await fetch('https://api.github.com'+path,{method,cache:'no-store',headers:Object.assign({Authorization:'Bearer '+t,Accept:accept||'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})}
 catch(e){throw mkErr('آفلاین','offline')}
 let j=null;try{j=await r.json()}catch(e){}
 const m=(j&&j.message)||'';
 if(r.status===401&&!tok){lost();throw mkErr('auth','auth')}
 if(r.status===429||(r.status===403&&/rate limit|abuse/i.test(m)))throw mkErr('محدودیت سرعت GitHub؛ کمی بعد دوباره تلاش می‌شود','rate');
 return{s:r.status,j,m}}
const httpErr=r=>mkErr('HTTP '+r.s+(r.m?': '+r.m:''),'http');
const rp=()=>'/repos/'+encodeURIComponent(S.repo.o)+'/'+encodeURIComponent(S.repo.r);
const cp=p=>p.split('/').map(encodeURIComponent).join('/');

/* پیدا کردن مخزن فقط با توکن */
async function discover(tok){let r;
 try{r=await gh('GET','/user/repos?per_page=100&sort=updated',null,null,tok)}catch(e){return{err:'اتصال به GitHub ممکن نشد. اینترنت را بررسی کنید.'}}
 if(r.s===401)return{err:'توکن نامعتبر یا منقضی شده است.'};
 if(r.s!==200)return{err:'خطای GitHub (HTTP '+r.s+')'};
 const all=Array.isArray(r.j)?r.j:[],L=all.filter(x=>x.private&&(!x.permissions||x.permissions.push!==false));
 if(!L.length)return{err:all.length?'مخزن Private با دسترسی نوشتن پیدا نشد. روی توکن، Contents را «Read and write» بگذارید و مخزن باید Private باشد.':'این توکن به هیچ مخزنی دسترسی ندارد.'};
 L.sort((a,b)=>(b.name==='tickets-data')-(a.name==='tickets-data'));
 return{list:L.map(x=>({o:x.owner.login,r:x.name}))}}
function connect(tok,repo){S.tok=tok;S.repo=repo;LS('tk-token',tok);LS('tk-repo',repo)}
async function repoOk(){const r=await gh('GET',rp());if(r.s===404||r.s===403){lost();throw mkErr('auth','auth')}if(r.s!==200)throw httpErr(r);return true}

async function listDir(p){const r=await gh('GET',rp()+'/contents/'+cp(p));
 if(r.s===404)return null;if(r.s!==200||!Array.isArray(r.j))throw httpErr(r);
 return r.j.filter(x=>x.type==='file').map(x=>({name:x.name,sha:x.sha}))}
async function getJSON(p){const r=await gh('GET',rp()+'/contents/'+cp(p));
 if(r.s===404)return null;if(r.s!==200)throw httpErr(r);
 let data;
 if(r.j.content&&r.j.encoding==='base64')data=JSON.parse(dec.decode(unb64(r.j.content.replace(/\n/g,''))));
 else{const w=await gh('GET',rp()+'/contents/'+cp(p),null,'application/vnd.github.raw+json');if(w.s!==200)throw httpErr(w);data=w.j}
 return{sha:r.j.sha,data}}
async function putJSON(p,obj,sha,msg){const b={message:msg||'update',content:b64(enc.encode(JSON.stringify(obj)))};if(sha)b.sha=sha;
 const r=await gh('PUT',rp()+'/contents/'+cp(p),b);
 if(r.s===200||r.s===201)return{ok:true,sha:r.j.content.sha};
 if(r.s===409||r.s===422)return{ok:false,conflict:true};
 throw httpErr(r)}
async function delFile(p,sha){const r=await gh('DELETE',rp()+'/contents/'+cp(p),{message:'delete',sha});
 if(r.s===200||r.s===404)return true;throw httpErr(r)}

return{S,LS,esc,rnd,fa2en,nz,toFa,okNid,sig,errMsg,discover,connect,logout,repoOk,listDir,getJSON,putJSON,delFile}
})();
