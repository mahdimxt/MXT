import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, onValue, get, query, limitToLast, update, set, push, remove, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const app = initializeApp({
  apiKey: "AIzaSyCJN6zuRZ1_m1TLxfoHoOr7Bk1DJgow6co",
  authDomain: "chat-2a9ab.firebaseapp.com",
  databaseURL: "https://chat-2a9ab-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "chat-2a9ab",
  storageBucket: "chat-2a9ab.firebasestorage.app",
  messagingSenderId: "396770865289",
  appId: "1:396770865289:web:4fccad09ebad019c381658"
});
const auth = getAuth(app), db = getDatabase(app);
const $ = id => document.getElementById(id);
const R = p => ref(db, p);
const fail = e => alert('خطا: ' + (e.code || e.message));
const watched=new Set(); let filled=false;
function watch(u){
  if(watched.has(u)) return; watched.add(u);
  onValue(R('users/'+u), x=>{ users[u]=x.val()||{}; renderList(); if(current) header(); if(u===me) fillMe(); });
}
let limit=60, msgOff;
let me, users = {}, chats = {}, reads = {}, current, msgs = {}, typing = {}, subs = [], timer;

function el(tag, cls, text){ const e=document.createElement(tag); if(cls)e.className=cls; if(text!==undefined)e.textContent=text; return e; }

$('auth').onsubmit = async e => {
  e.preventDefault();
  const email=$('email').value, pass=$('pass').value, name=$('uname').value.trim();
  try {
    if(e.submitter?.value==='up'){
      if(!name) return $('err').textContent='نام را بنویس';
      const c = await createUserWithEmailAndPassword(auth,email,pass);
      await update(R('users/'+c.user.uid),{name});
    } else await signInWithEmailAndPassword(auth,email,pass);
  } catch(x){ $('err').textContent=friendly(x.code); }
};

onAuthStateChanged(auth, user => {
  if(!user) return;
  me=user.uid; $('auth').hidden=true; $('app').hidden=false;
  onValue(R('.info/connected'), s => {
    if(!s.val()) return;
    presence();
  });
  watch(me);
  const seen=new Set();
  onValue(R('userChats/'+me), s => Object.keys(s.val()||{}).forEach(id => {
    if(seen.has(id)) return;
    seen.add(id);
    onValue(R('chats/'+id), c => { chats[id]=c.val()?.members?.[me]?c.val():null; onLast(id); Object.keys(c.val()?.members||{}).forEach(watch); renderList(); });
    onValue(R('reads/'+id), r => { reads[id]=r.val()||{}; renderList(); if(current===id) renderMsgs(false); });
  }));
});

const other = id => Object.keys(chats[id]?.members||{}).find(u=>u!==me);
const title = id => chats[id] && !other(id) ? 'پیام‌های ذخیره‌شده' : chats[id]?.name || users[other(id)]?.name || 'کاربر';
const directId = u => [me,u].sort().join('~');

function row(name, sub, badge, click, photo){
  const li=el('li'), box=el('div'), a=el('i','ava',name[0]);
  a.style.background='linear-gradient(135deg,#8b5cf6,#0891b2)';
  box.append(el('h2','',name), el('p','',sub));
  if(photo?.startsWith('data:image/')){ a.textContent=''; a.style.background=`center/cover url("${photo}")`; }
  li.append(a,box); if(badge) li.append(el('span','badge','جدید'));
  li.onclick=click; return li;
}

function renderList(){
  const q=$('search').value.trim();
  const mine=Object.keys(chats).filter(id=>chats[id]).sort((a,b)=>(pref.pin.includes(b)-pref.pin.includes(a)) || (chats[b].last?.t||0)-(chats[a].last?.t||0))
    .map(id=>{ const l=chats[id].last; return [(pref.pin.includes(id)?'📌 ':'')+(pref.mute.includes(id)?'🔇 ':'')+title(id), l?.text||'گفتگوی تازه', l && l.by!==me && l.t>(reads[id]?.[me]||0), ()=>open(id), users[other(id)]?.photo]; });
  $('list').replaceChildren(...mine.filter(x=>x[0].includes(q)).map(x=>row(...x)));
  $('people').replaceChildren(...Object.keys(chats).filter(id=>chats[id] && !chats[id].name && other(id))
    .map(id=>{ const p=users[other(id)]||{}; return row(p.name||'کاربر', p.online?'🟢 آنلاین':(p.bio||'آفلاین'), false, ()=>open(id), p.photo); }));
}

async function makeChat(id, data){
  const up={['chats/'+id]:data};
  for(const u in data.members) up[`userChats/${u}/${id}`]=true;
  await update(ref(db),up);
}
async function direct(u){
  const id=directId(u);
  if(chats[id]) return open(id);
  try { await makeChat(id,{members:{[me]:true,[u]:true}}); open(id); } catch(e){ fail(e); }
}

const norm = v => v.trim().replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[\s-]/g,'').replace(/^00/,'+').replace(/^@/,'').toLowerCase();
async function lookup(v){
  const q=norm(v);
  if(/^\+\d{8,15}$/.test(q)) return (await get(R('phones/'+q))).val();
  if(/^[a-z0-9_]{3,20}$/.test(q)) return (await get(R('usernames/'+q))).val();
  return null;
}
$('group').onclick = async () => {
  const name=prompt('اسم گروه؟')?.trim();
  const who=name && prompt('نام کاربری یا شماره اعضا، با ویرگول');
  if(!who) return;
  try {
    const found=(await Promise.all(who.split(/[,،]/).map(lookup))).filter(u=>u && u!==me);
    if(!found.length) return alert('کاربری پیدا نشد');
    const id=push(R('chats')).key, members={[me]:true};
    found.forEach(u=>members[u]=true);
    await makeChat(id,{name,members}); open(id);
  } catch(e){ fail(e); }
};

function open(id){
  close(); setReply(''); shown.clear(); current=id; $('text').value=drafts[id]||''; $('q').value=''; $('q').hidden=true; msgs={}; typing={};
  header(); renderMsgs(true);
  limit=60; listen(id,true);
  subs=[ ()=>msgOff(),
    onValue(R('typing/'+id), s => { typing=s.val()||{}; header(); }),
    onValue(R('blocked/'+id), s => $('chat').classList.toggle('blocked',s.exists()))
  ];
  $('chat').classList.add('open');
}
function close(){
  if(current) remove(R(`typing/${current}/${me}`));
  subs.forEach(off=>off()); subs=[]; current=null;
  $('chat').classList.remove('open');
}
function markRead(){ if(current && !document.hidden) set(R(`reads/${current}/${me}`),serverTimestamp()); }
document.addEventListener('visibilitychange', markRead);

function header(){
  $('name').textContent=title(current);
  const t=Object.keys(typing).find(u=>u!==me), group=chats[current]?.name;
  $('status').textContent = t ? (users[t]?.name||'')+' در حال نوشتن…'
    : group ? Object.keys(chats[current].members).length+' عضو'
    : status(users[other(current)]);
}

let replyTo='', shown=new Set();
function setReply(t){ replyTo=t; $('reply').textContent=t?'↩ '+t+'  ✕':''; $('reply').hidden=!t; }
function sheet(mid,m){
  const mine=m.uid===me, path=`messages/${current}/${mid}`, lastPath=`chats/${current}/last`;
  const isLast=mid===Object.keys(msgs).at(-1);
  const box=el('div'); box.id='sheet'; const panel=el('div','card'); box.append(panel);
  box.onclick=()=>box.remove();
  const add=(label,fn)=>{ const x=el('button','',label); x.onclick=fn; panel.append(x); };
  const bar=el('div','reacts'); panel.append(bar);
  ['❤️','👍','😂','😮','😢','🔥'].forEach(x=>{ const b=el('button','',x); b.onclick=()=>set(R(`${path}/likes/${me}`), m.likes?.[me]===x?null:x).catch(fail); bar.append(b); });
  add('↗ هدایت', ()=>setTimeout(()=>forward(m)));
  add('↩ پاسخ', ()=>{ setReply((m.text||(m.img?'📷 عکس':'🎤 صدا')).slice(0,80)); $('text').focus(); });
  if(m.img) add('🖼 نمایش بزرگ', ()=>zoom(m.img));
  if(m.text) add('📋 کپی', ()=>navigator.clipboard.writeText(m.text).catch(fail));
  if(mine && m.text) add('✏️ ویرایش', ()=>{
    const text=prompt('ویرایش پیام',m.text)?.trim();
    if(!text) return;
    update(R(path),{text,edited:true}).catch(fail);
    if(isLast) set(R(lastPath),{text:text.slice(0,60),by:me,t:m.t});
  });
  if(mine) add('🗑 حذف', ()=>{
    if(!confirm('این پیام حذف شود؟')) return;
    if(isLast) set(R(lastPath),{text:'پیام حذف شد',by:me,t:m.t});
    remove(R(path)).catch(fail);
  });
  document.body.append(box);
}

function renderMsgs(scroll){
  const box=$('msgs'); let prevDay;
  box.replaceChildren(...Object.entries(msgs).filter(([,m])=>m.uid).flatMap(([mid,m])=>{
    const mine=m.uid===me;
    const d=el('div','m '+(mine?'me':'you')+(shown.has(mid)?' still':''));
    shown.add(mid);
    if(!mine && chats[current]?.name) d.append(el('small','',users[m.uid]?.name+': '));
    if(m.reply) d.append(el('blockquote','',m.reply));
    if(m.img?.startsWith('data:image/')){ const i=el('img'); i.src=m.img; d.append(i); }
    else if(m.audio?.startsWith('data:audio/')){ const p=el('audio'); p.controls=true; p.src=m.audio; d.append(p); }
    else { d.append(...rich(m.text||'')); if(isSticker(m.text)) d.classList.add('sticker'); }
    const t=el('time','',(m.edited?'ویرایش‌شده · ':'')+new Date(m.t).toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit'})+' ');
    if(mine){
      const read=Object.entries(reads[current]||{}).some(([u,at])=>u!==me && at>=m.t);
      t.append(el('b','',read?'✓✓':'✓'));
    }
    d.append(t);
    decorate(d,mid,m);
    d.onclick=e=>{ if(!['AUDIO','A'].includes(e.target.tagName)) sheet(mid,m); };
    const day=new Date(m.t).toLocaleDateString('fa-IR',{month:'long',day:'numeric'});
    const sep=day===prevDay?[]:[el('div','day',day)]; prevDay=day;
    return [...sep,d];
  }));
  if(Object.keys(msgs).length>=limit){ const more=el('button','day','پیام‌های قدیمی‌تر'); more.onclick=()=>{ limit+=60; listen(current,false); }; box.prepend(more); }
  if(scroll) box.scrollTop=box.scrollHeight;
}

function post(data){
  if(!current) return;
  const id=current;
  set(push(R('messages/'+id)),{uid:me,t:serverTimestamp(),...data,...(replyTo?{reply:replyTo}:{})})
    .then(()=>set(R(`chats/${id}/last`),{text:data.text?.slice(0,60)||(data.img?'📷 عکس':'🎤 پیام صوتی'),by:me,t:serverTimestamp()}))
    .catch(fail);
  setReply('');
  remove(R(`typing/${id}/${me}`));
  sendFx(); chime(660);
}
function send(){ const text=$('text').value.trim(); if(text){ post({text}); $('text').value=''; delete drafts[current]; } }

$('file').onchange = async e => {
  const f=e.target.files[0]; if(!f) return;
  try {
    const bmp=await createImageBitmap(f), k=Math.min(1,800/Math.max(bmp.width,bmp.height));
    const c=el('canvas'); c.width=bmp.width*k; c.height=bmp.height*k;
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    post({img:c.toDataURL('image/jpeg',0.7)});
  } catch(x){ fail(x); }
  e.target.value='';
};
['😂','❤️','🔥','👍','😍','🎉'].forEach(x=>{ const b=el('button','',x); b.onclick=()=>$('text').value+=x; $('emoji').append(b); });
$('text').oninput=()=>{
  if(!current) return;
  const p=R(`typing/${current}/${me}`);
  set(p,true); onDisconnect(p).remove();
  clearTimeout(timer); timer=setTimeout(()=>remove(p),1500);
};
$('text').onkeydown=e=>{ if(e.key==='Enter') send(); };
$('send').onclick=send;
$('back').onclick=close;
$('search').oninput=renderList;
$('theme').onclick=()=>document.body.classList.toggle('light');
$('out').onclick=async()=>{ await update(R('users/'+me),{online:false}); await signOut(auth); location.reload(); };

/* ===== صفحه‌ها و تنظیمات ===== */
import { sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

let pref = { light:false, fx:true, enter:true, size:15, color:'#8b5cf6' };
try { Object.assign(pref, JSON.parse(localStorage.getItem('mxt'))); } catch {}
function apply(){
  document.body.classList.toggle('light', pref.light);
  document.body.classList.toggle('nofx', !pref.fx);
  document.documentElement.style.setProperty('--a', pref.color);
  document.documentElement.style.setProperty('--fs', pref.size+'px');
  ['light','fx','enter'].forEach(k => $(k).checked = pref[k]);
  $('size').value = pref.size;
  try { localStorage.setItem('mxt', JSON.stringify(pref)); } catch {}
}
['light','fx','enter'].forEach(k => $(k).onchange = e => { pref[k]=e.target.checked; apply(); });
$('size').oninput = e => { pref.size=+e.target.value; apply(); };
$('theme').onclick = () => { pref.light=!pref.light; apply(); };
['#8b5cf6','#2563eb','#db2777','#059669','#ea580c'].forEach(c => {
  const b=el('button'); b.type='button'; b.style.background=c; b.setAttribute('aria-label','رنگ '+c);
  b.onclick=()=>{ pref.color=c; apply(); }; $('colors').append(b);
});
apply();
$('text').onkeydown = e => { if(e.key==='Enter' && pref.enter) send(); };

document.querySelectorAll('nav button').forEach((b,i) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('act', x===b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('show', p.id===b.dataset.p));
  document.querySelector('nav b').style.transform = `translateX(${-i*100}%)`;
});

function fillMe(){
  const p=users[me]||{};
  $('myava').textContent=p.photo?'':(p.name||'?')[0];
  if(p.photo?.startsWith('data:image/')) $('myava').style.background=`center/cover url("${p.photo}")`;
  if(filled || !p.name) return;
  filled=true; $('myname').value=p.name; $('mybio').value=p.bio||''; $('myuser').value=p.username||''; $('byphone').checked=!!p.byphone;
}
$('save').onclick = async () => {
  const name=$('myname').value.trim(), u=norm($('myuser').value), old=users[me]?.username, num=auth.currentUser.phoneNumber;
  if(!name) return alert('نام را بنویس');
  if(u && !/^[a-z0-9_]{3,20}$/.test(u)) return alert('نام کاربری: ۳ تا ۲۰ حرف انگلیسی، عدد یا _');
  if($('byphone').checked && !num) return alert('برای این گزینه باید با شماره وارد شده باشی');
  try {
    if(u && (await get(R('usernames/'+u))).val()!==me){
      try { await set(R('usernames/'+u),me); } catch { return alert('این نام کاربری گرفته شده'); }
    }
    if(old && old!==u) await remove(R('usernames/'+old));
    if(num){
      if($('byphone').checked) await set(R('phones/'+num),me);
      else if((await get(R('phones/'+num))).val()===me) await remove(R('phones/'+num));
    }
    await update(R('users/'+me),{name, bio:$('mybio').value.trim(), username:u||null, byphone:$('byphone').checked});
    alert('ذخیره شد ✅');
  } catch(e){ fail(e); }
};
$('forgot').onclick = async () => {
  if(!$('email').value) return $('err').textContent='اول ایمیل را بنویس';
  try { await sendPasswordResetEmail(auth, $('email').value); $('err').textContent='اگر این ایمیل ثبت شده باشد، لینک بازیابی فرستاده می‌شود'; }
  catch(e){ $('err').textContent=friendly(e.code); }
};
document.addEventListener('pointerdown', e => {
  const t=e.target.closest('li,.btn');
  if(!t || !pref.fx) return;
  const r=t.getBoundingClientRect(), s=el('i','ripple');
  s.style.left=e.clientX-r.left+'px'; s.style.top=e.clientY-r.top+'px';
  t.append(s); setTimeout(()=>s.remove(), 600);
});

/* ===== پیام صوتی و نصب ===== */
let rec;
$('reply').onclick=()=>setReply('');
$('mic').onclick=async()=>{
  if(rec?.state==='recording') return rec.stop();
  const id=current;
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const parts=[], r=rec=new MediaRecorder(stream,{audioBitsPerSecond:24000});
    const stop=setTimeout(()=>r.state==='recording' && r.stop(),60000);
    r.ondataavailable=e=>parts.push(e.data);
    r.onstop=()=>{
      clearTimeout(stop); stream.getTracks().forEach(t=>t.stop()); $('mic').textContent='🎤';
      if(current!==id) return;
      const f=new FileReader();
      f.onload=()=>post({audio:f.result});
      f.readAsDataURL(new Blob(parts,{type:r.mimeType}));
    };
    r.start(); $('mic').textContent='⏹';
  } catch(e){ fail(e); }
};
$('back').onclick=()=>{ if(rec?.state==='recording'){ close(); rec.stop(); } else close(); };
setTimeout(()=>document.body.classList.add('ready'),3500);
navigator.serviceWorker?.register('sw.js').catch(()=>{});

/* ===== شماره، جستجو، صفحه‌ها و افکت ===== */
import { signInWithPhoneNumber, RecaptchaVerifier } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
let verifier, confirmation;
auth.languageCode='fa';
$('sms').onclick=async()=>{
  const num=norm($('phone').value);
  if(!/^\+\d{8,15}$/.test(num)) return $('err').textContent='شماره را با + و کد کشور بنویس';
  try {
    verifier ||= new RecaptchaVerifier(auth,'recaptcha',{size:'invisible'});
    confirmation=await signInWithPhoneNumber(auth,num,verifier);
    $('code').hidden=$('verify').hidden=false; $('err').textContent='کد ارسال شد';
  } catch(e){ verifier?.clear(); verifier=null; $('err').textContent=friendly(e.code); }
};
$('verify').onclick=async()=>{
  try {
    const c=await confirmation.confirm(norm($('code').value)), name=$('uname').value.trim();
    if(name) await update(R('users/'+c.user.uid),{name});
  } catch(e){ $('err').textContent='کد درست نیست یا منقضی شده'; }
};
$('go').onclick=async()=>{
  try {
    const u=await lookup($('find').value);
    if(!u || u===me) return $('found').replaceChildren(el('li','','کاربری پیدا نشد'));
    const p=(await get(R('users/'+u))).val()||{};
    $('found').replaceChildren(row(p.name||'کاربر','برای شروع گفتگو بزن',false,()=>profile(u)));
  } catch(e){ fail(e); }
};
$('find').onkeydown=e=>{ if(e.key==='Enter') $('go').click(); };
function info(head,text){
  const box=el('div'); box.id='sheet'; const p=el('div','card');
  p.append(el('h2','',head), el('p','',text)); box.append(p);
  box.onclick=()=>box.remove(); document.body.append(box);
}
$('name').onclick=()=>{
  const p=users[other(current)];
  if(p && !chats[current].name) info(p.name||'کاربر', [p.username&&'@'+p.username, p.bio].filter(Boolean).join(' — ')||'بدون توضیح');
};
$('saved').onclick=()=>direct(me);
$('priv').onclick=()=>info('حریم خصوصی','فهرست کاربران نمایش داده نمی‌شود. دیگران تو را با نام کاربری دقیق، یا اگر خودت فعال کنی با شماره، پیدا می‌کنند. پیام‌ها رمزنگاری سرتاسری ندارند.');
$('help').onclick=()=>info('راهنما','روی پیام بزن تا پاسخ، ویرایش و حذف را ببینی. برای پیدا شدن، در تنظیمات نام کاربری بساز.');
$('share').onclick=()=>navigator.share ? navigator.share({title:'MXT',url:location.href}).catch(()=>{}) : info('دعوت',location.href);

document.addEventListener('pointermove',e=>{
  const c=e.target.closest('.card');
  if(!c || !pref.fx) return;
  const r=c.getBoundingClientRect();
  c.style.transform=`perspective(600px) rotateY(${(e.clientX-r.left-r.width/2)/22}deg) rotateX(${(r.top+r.height/2-e.clientY)/14}deg)`;
  c.onpointerleave=c.onpointerup=c.onpointercancel=()=>c.style.transform='';
});

/* ===== استودیو افکت، تنظیمات و امکانات ===== */
const defaults={bg:'net',count:55,speed:1,sendfx:'fire',radius:18,blur:18,wall:'none',emoji:true,sound:true,vibe:true,notify:false,pin:[],mute:[]};
for(const k in defaults) pref[k] ??= defaults[k];
const drafts={}, lastSeen={};
const scroll=document.querySelector('#settings .scroll');
function card(label, input){ const l=el('label','card line',label); l.append(input); scroll.append(l); return input; }
function control(key, label, type, opts){
  const i=el(type==='select'?'select':'input');
  if(type==='select') opts.forEach(([v,t])=>{ const o=el('option','',t); o.value=v; i.append(o); });
  else { i.type=type; if(opts){ i.min=opts[0]; i.max=opts[1]; i.step=opts[2]; } }
  card(label,i);
  i[type==='checkbox'?'checked':'value']=pref[key];
  i.oninput=()=>{ pref[key]= type==='checkbox'?i.checked : type==='range'?+i.value : i.value; apply(); style(); };
}
control('bg','پس‌زمینه زنده','select',[['net','شبکه نئون'],['snow','برف'],['matrix','ماتریکس'],['warp','سفر فضایی'],['bubble','حباب'],['off','خاموش']]);
control('count','تعداد ذرات','range',[10,140,5]);
control('speed','سرعت ذرات','range',[0.2,3,0.2]);
control('sendfx','افکت ارسال','select',[['fire','آتش‌بازی'],['confetti','کاغذ رنگی'],['heart','قلب'],['none','هیچ']]);
control('emoji','باران ایموجی','checkbox');
control('radius','گردی حباب‌ها','range',[4,26,1]);
control('blur','مات بودن شیشه','range',[0,30,2]);
control('wall','کاغذ دیواری چت','select',[['none','ساده'],['grid','شبکه'],['dots','نقطه‌ای'],['sunset','غروب']]);
control('sound','صدا','checkbox');
control('vibe','لرزش','checkbox');
control('notify','اعلان (وقتی برنامه باز است)','checkbox');
const photo=el('input'); photo.type='file'; photo.accept='image/*'; card('عکس پروفایل',photo);
photo.onchange=async()=>{
  try {
    const b=await createImageBitmap(photo.f
