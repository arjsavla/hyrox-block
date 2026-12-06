// Train together: crews, shared workouts, live timers and the exercise library.
// Uses the same Firebase project and Google sign in as the rest of the app.
// Data lives under crews/{crewId}: members/{uid}, plans/{planId}, logs/{uid}.
(function(){
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MN=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DN=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const dkey=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const parseKey=k=>{const[y,m,d]=k.split("-").map(Number);return new Date(y,m-1,d)};
const todayKey=()=>dkey(new Date());
function clock(ms){ms=Math.max(0,ms|0);const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return(h?h+":"+String(m).padStart(2,"0"):m)+":"+String(x).padStart(2,"0")}
const elapsed=(e,now)=>e?(e.acc||0)+(e.start?Math.max(0,now-e.start):0):0;
function toast(t){const el=document.createElement("div");el.className="shtoast";el.setAttribute("role","status");el.textContent=t;document.body.appendChild(el);setTimeout(()=>el.remove(),4000)}
const CODE_ABC="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(){const a=new Uint32Array(10);crypto.getRandomValues(a);return[...a].map(n=>CODE_ABC[n%CODE_ABC.length]).join("")}
const cleanCode=s=>String(s||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16);
function initials(n){const p=String(n||"?").trim().split(/\s+/);return((p[0]||"?")[0]+(p[1]?p[1][0]:"")).toUpperCase()}
function avatarFor(name,photo,uid){
  if(photo)return photo;
  let h=0;for(const c of String(uid||name))h=(h*31+c.charCodeAt(0))|0;const hue=Math.abs(h)%360;
  return"data:image/svg+xml,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="20" fill="hsl(${hue},55%,45%)"/><text x="20" y="25" font-family="sans-serif" font-size="15" font-weight="700" fill="#fff" text-anchor="middle">${esc(initials(name))}</text></svg>`)}

/* ---------- state ---------- */
const view=$("view-team");
let fb=null,fdb=null,auth=null,me=null,meUser=null;
let crewId=null,crew=null,members={},plans=[],logs={},myLog={entries:{}};
let unsubs=[],loaded=false,stale=false,openIds=new Set(),openedDefault=false,form=null,pendingJoin=null,busy=false;
const ready=()=>!!(fdb&&me&&crewId&&crew);
function stopAll(){unsubs.forEach(u=>{try{u()}catch(e){}});unsubs=[];plans=[];logs={};members={};crew=null;loaded=false;stale=false;openedDefault=false;myLog={entries:{}};HX.dates=new Set();HX.canShare=false;HX.rerender()}

/* ---------- saving my own progress: one write at a time ---------- */
let saving=false,dirty=false;
async function saveMine(){
  dirty=true;if(saving||!ready())return;saving=true;const ref=fdb.doc(`crews/${crewId}/logs/${me}`);
  try{while(dirty){dirty=false;await ref.set(JSON.parse(JSON.stringify(myLog)))}}
  catch(e){toast("Couldn't save your progress. Check your connection and try again.")}
  finally{saving=false}
}
function myEntry(pid){return myLog.entries[pid]||(myLog.entries[pid]={acc:0,start:null,done:{},fin:false})}

/* ---------- crews ---------- */
async function setMyCrew(id){await fdb.doc(`users/${me}/private/crew`).set({crewId:id||null,updated:Date.now()})}
function myProfile(){return{name:(meUser.displayName||meUser.email||"Someone").slice(0,60),photo:meUser.photoURL||"",joined:Date.now()}}
async function createCrew(name){
  if(busy)return;busy=true;
  try{const id=newCode();
    await fdb.doc(`crews/${id}`).set({name:(name||"").trim().slice(0,40)||"Our crew",owner:me,created:Date.now()});
    await fdb.doc(`crews/${id}/members/${me}`).set(myProfile());
    await setMyCrew(id);switchCrew(id)}
  catch(e){toast("Couldn't create the crew. Check your connection, and that the new Firestore rules are published.")}
  finally{busy=false;renderAll()}
}
async function joinCrew(code){
  code=cleanCode(code);if(code.length<6){toast("Enter the invite code you were sent.");return}
  if(busy)return;busy=true;
  try{const s=await fdb.doc(`crews/${code}`).get();
    if(!s.exists){toast("No crew with that code. Check it and try again.");return}
    await fdb.doc(`crews/${code}/members/${me}`).set(myProfile());
    await setMyCrew(code);pendingJoin=null;clearJoinHash();switchCrew(code);toast("You joined "+(s.data().name||"the crew")+".")}
  catch(e){toast("Couldn't join. Check your connection, and that the new Firestore rules are published.")}
  finally{busy=false;renderAll()}
}
async function leaveCrew(){
  if(!crewId)return;const id=crewId;
  try{await fdb.doc(`crews/${id}/members/${me}`).delete()}catch(e){}
  try{await setMyCrew(null)}catch(e){}
  crewId=null;stopAll();renderAll()
}
function switchCrew(id){
  stopAll();crewId=id;if(!id){renderAll();return}
  const timer=setTimeout(()=>{if(!loaded){stale=true;renderAll()}},10000);
  unsubs.push(fdb.doc(`crews/${id}`).onSnapshot(s=>{
    if(!s.exists){crewId=null;stopAll();setMyCrew(null).catch(()=>{});renderAll();return}
    crew=s.data();HX.canShare=true;HX.rerender();renderAll()},err=>{crewId=null;stopAll();renderAll()}));
  unsubs.push(fdb.collection(`crews/${id}/members`).onSnapshot(s=>{
    const M={};s.forEach(d=>{M[d.id]=d.data()});members=M;
    if(crew&&me&&!M[me]&&!s.metadata.fromCache){crewId=null;stopAll();setMyCrew(null).catch(()=>{});toast("You're no longer in that crew.")}
    renderAll()},()=>{}));
  unsubs.push(fdb.collection(`crews/${id}/plans`).orderBy("date").limit(300).onSnapshot(s=>{
    plans=s.docs.map(d=>({id:d.id,...d.data()})).filter(p=>p.date&&p.title);
    if(!s.metadata.fromCache){loaded=true;stale=false;clearTimeout(timer)}else if(plans.length)loaded=true;
    HX.dates=new Set(plans.map(p=>p.date));HX.rerender();renderPlans()},()=>{clearTimeout(timer);loaded=true;renderPlans()}));
  unsubs.push(fdb.collection(`crews/${id}/logs`).onSnapshot(s=>{
    const L={};s.forEach(d=>{const v=d.data();if(v&&v.entries&&typeof v.entries==="object")L[d.id]=v});logs=L;
    if(L[me]&&!saving&&!dirty)myLog=JSON.parse(JSON.stringify(L[me]));
    if(!myLog.entries)myLog={entries:{}};
    renderPlans()},()=>{}));
}
function inviteLink(){return location.origin+location.pathname+"#join-"+crewId}
function clearJoinHash(){if(/^#join-/.test(location.hash))history.replaceState(null,"",location.pathname+"#team")}

/* ---------- plans ---------- */
function textToGroups(t){const groups=[];let g=null;
  t.split("\n").map(l=>l.trim()).filter(Boolean).forEach(l=>{
    if(/:$/.test(l)&&l.length<60){g={h:l.slice(0,-1).trim(),i:[]};groups.push(g)}
    else{if(!g){g={h:"",i:[]};groups.push(g)}g.i.push(l.replace(/^[-*•]\s*/,""))}});
  return groups.filter(g=>g.i.length)}
function groupsToText(gs){return gs.map(g=>(g.h?g.h+":\n":"")+g.i.join("\n")).join("\n\n")}
function makeItems(groups){let n=0;return groups.map(g=>({h:g.h,items:g.i.map(t=>({id:"i"+(n++)+"_"+Math.random().toString(36).slice(2,6),t}))}))}
async function savePlan(){
  const date=$("pfDate").value,title=$("pfTitle").value.trim(),text=$("pfText").value,note=$("pfNote").value.trim();
  const groups=textToGroups(text);
  if(!date||!title||!groups.length){toast("Add a date, a title and at least one exercise with a name.");return}
  const btn=$("pfSave");btn.disabled=true;
  try{
    if(form.id){
      const old=plans.find(p=>p.id===form.id);
      const pool={};(old?.groups||[]).forEach(g=>g.items.forEach(it=>{(pool[it.t]=pool[it.t]||[]).push(it.id)}));
      const ng=makeItems(groups).map(g=>({h:g.h,items:g.items.map(it=>({id:(pool[it.t]&&pool[it.t].shift())||it.id,t:it.t}))}));
      await fdb.doc(`crews/${crewId}/plans/${form.id}`).update({date,title,note,groups:ng,edited:Date.now()});
    }else{
      const ref=fdb.collection(`crews/${crewId}/plans`).doc();
      await ref.set({date,title,note,groups:makeItems(groups),by:me,created:Date.now()});
      openIds.add(ref.id);
    }
    form=null;renderPlans();
  }catch(e){btn.disabled=false;toast("Couldn't save the workout. Check your connection and try again.")}
}
async function deletePlan(id,btn){
  if(!btn.dataset.arm){btn.dataset.arm="1";btn.textContent="Tap again to delete";setTimeout(()=>{if(btn.isConnected){delete btn.dataset.arm;btn.textContent="Delete"}},4000);return}
  btn.disabled=true;
  try{await fdb.doc(`crews/${crewId}/plans/${id}`).delete();if(myLog.entries[id]){delete myLog.entries[id];saveMine()}}
  catch(e){btn.disabled=false;toast("Couldn't delete this workout.")}
}
function act(pid,what,itemId){
  const now=Date.now(),e=myEntry(pid);
  if(what==="start"){e.fin=false;if(!e.start)e.start=now}
  if(what==="pause"&&e.start){e.acc=elapsed(e,now);e.start=null}
  if(what==="finish"){e.acc=elapsed(e,now);e.start=null;e.fin=true}
  if(what==="reset"){myLog.entries[pid]={acc:0,start:null,done:{},fin:false}}
  if(what==="tick"){e.prev=e.prev||{};
    if(tchoice&&tchoice.pid===pid&&tchoice.itemId===itemId){tchoice=null;renderPlans();return}
    if(e.done[itemId]!=null){if(e.done[itemId]>0)e.prev[itemId]=e.done[itemId];delete e.done[itemId]}
    else{const nt=elapsed(e,now);if(e.prev[itemId]>0){tchoice={pid,itemId,t:nt};renderPlans();return}e.done[itemId]=nt}}
  (myLog.entries[pid]||e).upd=now;saveMine();renderPlans();
}

/* ---------- exercise library (no photos) ---------- */
const HYX=[
 ["SkiErg","ski","back, shoulders, triceps, core","ski erg"],["Sled push","push","quads, glutes, calves","sled"],["Sled pull","pull","back, biceps, hamstrings","sled, rope"],
 ["Burpee broad jumps","bbj","full body","body only"],["Row (erg)","row","back, legs, arms","rowing machine"],["Farmers carry","farm","grip, traps, core","kettlebells"],
 ["Sandbag lunges","lunge","quads, glutes","sandbag"],["Wall balls","wb","quads, shoulders","medicine ball"],["Run","run","legs, cardio","body only"]
].map(([n,g,m,e])=>({k:"hx:"+g,n,g,m:m.split(", "),s:[],e,c:"HYROX",l:"",ins:[],hx:true}));
let LIB=null,libLoading=null,libIdx={},openAdd=null;
function loadLib(){
  if(libLoading)return libLoading;
  const fin=list=>{LIB=list;LIB.forEach(x=>{x.q=(x.n+" "+x.c+" "+x.e+" "+x.m.join(" ")+" "+x.s.join(" ")).toLowerCase();libIdx[x.k]=x});for(const k in exCache)delete exCache[k];renderPlans();return LIB};
  libLoading=fetch("exercises.json").then(r=>{if(!r.ok)throw 0;return r.json()})
    .then(rows=>fin(HYX.concat(rows.map((r,i)=>({k:"x"+i,n:r[0],c:r[1],e:r[2]||"",m:r[3]||[],s:r[4]||[],l:r[5],ins:r[6]||[]})))))
    .catch(()=>{libLoading=null;return fin(HYX.slice())});
  return libLoading}
const exCache={};
function matchEx(t){
  if(!LIB)return null;const s=String(t).toLowerCase();if(s in exCache)return exCache[s];
  let best=null;for(const x of LIB){const n=x.n.toLowerCase();if(s.startsWith(n)&&/^($|[\s·:,(\-x0-9])/.test(s.slice(n.length))&&(!best||(x.hx&&!best.hx)||(x.hx===best.hx&&n.length>best.n.length)))best=x}
  return exCache[s]=best}
function initLib(){
  const q=$("libQ"),M=$("libM"),E=$("libE"),R=$("libR");
  const cap=s=>s[0].toUpperCase()+s.slice(1);
  const fill=()=>{if(!LIB)return;const ms=[...new Set(LIB.flatMap(x=>x.m))].sort(),es=[...new Set(LIB.map(x=>x.e).filter(Boolean))].sort();
    M.innerHTML='<option value="">Any muscle</option>'+ms.map(m=>`<option value="${esc(m)}">${esc(cap(m))}</option>`).join("");
    E.innerHTML='<option value="">Any equipment</option>'+es.map(m=>`<option value="${esc(m)}">${esc(cap(m))}</option>`).join("")};
  const show=()=>{
    if(!LIB){R.innerHTML='<div class="hint">Loading library…</div>';return}
    const toks=q.value.toLowerCase().split(/\s+/).filter(Boolean),m=M.value,e=E.value;
    let list=LIB.filter(x=>toks.every(t=>x.q.includes(t))&&(!m||x.m.includes(m)||x.s.includes(m))&&(!e||x.e===e));
    if(toks.length)list.sort((a,b)=>(b.hx-a.hx)||(a.n.toLowerCase().startsWith(toks[0])?0:1)-(b.n.toLowerCase().startsWith(toks[0])?0:1));
    const tot=list.length;list=list.slice(0,40);
    let h=list.map(x=>`<div class="lx" data-k="${x.k}"><div class="lt"><div class="tgln">${esc(x.n)}${x.hx?'<span class="badge">HYROX</span>':""}<small>${esc([x.m.slice(0,2).join(", "),x.e].filter(Boolean).join(" · "))}</small></div>
      <button type="button" class="xi" data-lact="info">How to</button><button type="button" class="pbtn small" data-lact="add">Add</button></div>
      ${openAdd===x.k?`<div class="lf"><label>Sets<input id="lfS" inputmode="numeric" placeholder="4"></label><label>Reps or time<input id="lfR" placeholder="10 or 60s"></label><label>Load or distance<input id="lfL" placeholder="60kg or 500m"></label><button type="button" class="pbtn small go" data-lact="put">Add to workout</button></div>`:""}</div>`).join("");
    if(!tot)h=`<div class="hint">No match.</div>`;
    if(q.value.trim())h+=`<div class="lx"><div class="lt"><div class="tgln">Add "${esc(q.value.trim())}" as your own exercise</div><button type="button" class="pbtn small ghost" data-lact="custom">Add</button></div></div>`;
    if(tot>40)h+=`<div class="hint">Showing 40 of ${tot}. Keep typing to narrow it down.</div>`;
    R.innerHTML=h;if($("lfS"))$("lfS").focus()};
  const append=line=>{if(!form)return;(form.rows=form.rows||[]).push(lineToRow(line));renderRows();toast("Added: "+line)};
  q.oninput=()=>{openAdd=null;show()};M.onchange=show;E.onchange=show;
  R.onclick=ev=>{const b=ev.target.closest("[data-lact]");if(!b)return;const row=b.closest("[data-k]"),a=b.dataset.lact,k=row&&row.dataset.k;
    if(a==="info"){showEx(k);return}
    if(a==="add"){openAdd=openAdd===k?null:k;show();return}
    if(a==="custom"){append(q.value.trim());q.value="";openAdd=null;show();return}
    if(a==="put"){const x=libIdx[k],S=$("lfS").value.trim(),Rr=$("lfR").value.trim(),L=$("lfL").value.trim();
      const parts=[x.n];if(S&&Rr)parts.push(S+" × "+Rr);else if(S)parts.push(S+" sets");else if(Rr)parts.push(Rr);if(L)parts.push(L);
      append(parts.join(" · "));openAdd=null;show()}};
  R.onkeydown=ev=>{if(ev.key==="Enter"&&ev.target.closest(".lf")){ev.preventDefault();R.querySelector('[data-lact="put"]').click()}};
  loadLib().then(()=>{if($("libR")===R){fill();show()}});if(LIB){fill();show()}
}
function showEx(k){
  const x=libIdx[k];if(!x)return;
  if(x.hx&&x.g!=="run"){HX.openGuide(x.g);return}
  let d=$("exd");if(!d){d=document.createElement("dialog");d.id="exd";d.className="exd";document.body.appendChild(d);d.addEventListener("click",e=>{if(e.target===d||e.target.closest("[data-close]"))d.close()})}
  const ins=x.hx?["Run at your planned pace. Stay relaxed through the shoulders and keep a quick, light cadence.","In a race you run 1 km between each station, 8 times in total."]:x.ins;
  d.innerHTML=`<div class="eh"><div><div class="eyebrow">${esc([x.c,x.l].filter(Boolean).join(" · "))}</div><h3>${esc(x.n)}</h3></div><button type="button" class="mclose" data-close>Close</button></div>
    <div class="eb"><div class="chips">${x.m.map(m=>`<span class="chip">${esc(m)}</span>`).join("")}${x.s.map(m=>`<span class="chip" style="opacity:.7">${esc(m)}</span>`).join("")}${x.e?`<span class="chip">${esc(x.e)}</span>`:""}</div>
    ${ins.length?`<div class="block"><h4>How to do it</h4><ol>${ins.map(i=>`<li>${esc(i)}</li>`).join("")}</ol></div>`:'<div class="hint">No instructions for this one.</div>'}</div>`;
  d.showModal()}

/* ---------- render ---------- */
function nm(u){return u===me?"You":((members[u]&&members[u].name)||"Former member")}
function av(u){const m=members[u]||{};return avatarFor(m.name,m.photo,u)}
function countItems(p){return(p.groups||[]).reduce((s,g)=>s+(g.items||[]).length,0)}
function ppl(pid){return Object.keys(logs).filter(u=>logs[u]?.entries?.[pid]).map(u=>({u,e:logs[u].entries[pid]}))}

let pendingAll=false;
function renderAll(){
  if(!view)return;
  if(crew&&crewId&&(HX.dragging||typingSplit())){pendingAll=true;return}
  let h=`<div class="vhead"><div class="eyebrow">Train together</div><h2 class="vtitle">Shared workouts</h2>
    <p class="hint" style="font-size:14px;max-width:62ch;margin:0">Plan a workout for a day with your crew. Each person ticks off their own exercises and runs their own timer, and you can watch each other's progress live.</p></div>`;
  if(!fb){view.innerHTML=h+`<div class="shared"><div class="shmsg">Google sign in isn't set up for this copy of the app, so sharing is off. Follow Part 2 of the README to turn it on.</div></div>`;return}
  if(!me){view.innerHTML=h+`<div class="shared"><div class="shmsg">Sign in with Google to create a crew or join one.${pendingJoin?" You've been invited to a crew, so you'll join it right after signing in.":""}</div><div><button class="pbtn" id="tgSignIn" type="button">Sign in with Google</button></div></div>`;
    $("tgSignIn").onclick=()=>$("signIn").click();return}
  if(!crewId){
    view.innerHTML=h+`<div class="shared">
      <div class="pform"><h3 style="font-size:22px;text-transform:uppercase">Join a crew</h3><div class="hint">Enter the invite code your partner sent you, or open their invite link.</div>
        <div class="tgrow"><label>Invite code<input id="tgCode" autocomplete="off" autocapitalize="characters" maxlength="16" placeholder="ABCD2345EF" value="${esc(pendingJoin||"")}"></label></div>
        <div class="acts"><button class="pbtn" id="tgJoin" type="button"${busy?" disabled":""}>Join crew</button></div></div>
      <div class="pform"><h3 style="font-size:22px;text-transform:uppercase">Start a crew</h3><div class="hint">You'll get an invite link to send to your training partner.</div>
        <div class="tgrow"><label>Crew name<input id="tgName" maxlength="40" placeholder="Vancouver HYROX crew"></label></div>
        <div class="acts"><button class="pbtn ghost" id="tgCreate" type="button"${busy?" disabled":""}>Create crew</button></div></div></div>`;
    $("tgJoin").onclick=()=>joinCrew($("tgCode").value);$("tgCreate").onclick=()=>createCrew($("tgName").value);
    $("tgCode").onkeydown=e=>{if(e.key==="Enter")joinCrew(e.target.value)};return}
  if(!crew){view.innerHTML=h+`<div class="shared"><div class="shmsg">${stale?"Can't reach your crew yet. It will appear when the connection comes back.":"Loading your crew…"}</div></div>`;return}
  const mids=Object.keys(members).sort((a,b)=>(members[a].joined||0)-(members[b].joined||0));
  h+=`<div class="shared">
    <div class="shtop"><div><div class="eyebrow">Your crew</div><h2>${esc(crew.name||"Our crew")}</h2>
      <div class="faces" style="margin-top:8px">${mids.map(u=>`<img class="face" src="${esc(av(u))}" alt="${esc(nm(u))}" title="${esc(nm(u))}">`).join("")}</div>
      <p>${mids.length} member${mids.length===1?"":"s"}${mids.length<2?". Invite your partner with the link below.":""}</p></div>
      <button class="pbtn" id="newPlanBtn" type="button"${form?" hidden":""}>New shared workout</button></div>
    <div class="pacts" style="align-items:center"><span class="hint">Invite code <b class="mono" style="color:var(--ink);font-size:15px">${esc(crewId)}</b></span>
      <button class="pbtn small ghost" id="tgCopy" type="button">Copy invite link</button>
      ${navigator.share?'<button class="pbtn small ghost" id="tgShare" type="button">Share invite</button>':""}
      <button class="pbtn small warn" id="tgLeave" type="button">Leave crew</button></div>
    <div id="pfWrap"></div><div id="plWrap" style="display:grid;gap:12px"></div></div>`;
  const keepForm=form&&$("pform")?{date:$("pfDate").value,title:$("pfTitle").value,text:$("pfText").value,note:$("pfNote").value}:null;
  if(keepForm)Object.assign(form,keepForm);
  view.innerHTML=h;
  $("newPlanBtn").onclick=()=>openForm({date:todayKey(),title:"",text:"",note:""});
  $("tgCopy").onclick=async()=>{try{await navigator.clipboard.writeText(inviteLink());toast("Invite link copied. Send it to your partner.")}catch(e){prompt("Copy this invite link:",inviteLink())}};
  if($("tgShare"))$("tgShare").onclick=()=>navigator.share({title:"Join my HYROX crew",text:"Train with me on HYROX Block. Invite code "+crewId,url:inviteLink()}).catch(()=>{});
  $("tgLeave").onclick=e=>{const b=e.target;if(!b.dataset.arm){b.dataset.arm="1";b.textContent="Tap again to leave";setTimeout(()=>{if(b.isConnected){delete b.dataset.arm;b.textContent="Leave crew"}},4000);return}leaveCrew()};
  renderPlans();
}
function formHTML(){
  const f=form;
  return `<div class="pform" id="pform">
    <div class="tgrow">
      <label>Date<input type="date" id="pfDate" value="${esc(f.date)}"></label>
      <label style="flex:2 1 240px">Title<input type="text" id="pfTitle" maxlength="80" value="${esc(f.title)}" placeholder="Saturday hybrid together"></label>
    </div>
    ${HX.routineList&&HX.routineList().length?`<div class="tgrow"><label style="flex:1 1 100%">Start from one of my routines<select id="pfRoutine" style="font:15px var(--body);color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:8px 10px;text-transform:none;letter-spacing:0"><option value="">Choose a routine</option>${HX.routineList().map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select></label></div>`:""}
    <div class="lib"><h4>Add from exercise library</h4>
      <div class="tglrow"><input type="search" id="libQ" placeholder="Search name, muscle or equipment" autocomplete="off" style="font:15px var(--body);color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:8px 10px">
        <select id="libM" aria-label="Muscle"><option value="">Any muscle</option></select><select id="libE" aria-label="Equipment"><option value="">Any equipment</option></select></div>
      <div class="lres" id="libR"><div class="hint">Loading library…</div></div>
      <div class="lcredit">HYROX stations plus about 870 exercises from the open free-exercise-db library.</div></div>
    <div class="pfx"><div class="pfxh"><h4>Exercises</h4><span class="hint">Drag ⋮⋮ to change the order</span></div>
      <div id="pfRows" class="pfrows"></div>
      <div class="acts"><button class="pbtn small" id="pfAddX" type="button">+ Add exercise</button><button class="pbtn small ghost" id="pfAddH" type="button">+ Add section</button></div>
      <datalist id="pfNames"></datalist><textarea id="pfText" hidden>${esc(f.text)}</textarea></div>
    <label>Notes (optional)<input type="text" id="pfNote" maxlength="400" value="${esc(f.note)}" placeholder="Meet at the gym at 7"></label>
    <div class="acts"><button class="pbtn" id="pfSave" type="button">${f.id?"Save changes":"Share workout"}</button><button class="pbtn ghost" id="pfCancel" type="button">Cancel</button></div>
  </div>`}
function planHTML(p,now){
  const d=parseKey(p.date),isOpen=openIds.has(p.id),tot=countItems(p),people=ppl(p.id),tk=todayKey();
  const mine=myLog.entries[p.id],faces=people.slice(0,4).map(x=>`<img class="face" src="${esc(av(x.u))}" alt="${esc(nm(x.u))}">`).join("");
  let h=`<article class="plan${p.date===tk?" istoday":""}" data-pid="${esc(p.id)}">
    <button class="psum" type="button" data-act="toggle" aria-expanded="${isOpen}">
      <div class="pd">${DN[d.getDay()]}<b>${MN[d.getMonth()]} ${d.getDate()}</b></div>
      <div class="pt"><h3>${esc(p.title)}</h3><small>${tot} exercise${tot===1?"":"s"} · planned by ${esc(nm(p.by))}${p.date===tk?" · Today":""}</small></div>
      <div class="faces">${faces}</div>
    </button>`;
  if(!isOpen)return h+"</article>";
  const ord=mine&&mine.order;
  const items=(p.groups||[]).map((g,gi)=>`${g.h?`<h4>${esc(g.h)}</h4>`:""}<div class="itgrp" data-g="${gi}">${sortItems(g.items||[],ord).map(it=>{
      const pend=tchoice&&tchoice.pid===p.id&&tchoice.itemId===it.id,was=mine&&mine.prev&&mine.prev[it.id]>0?mine.prev[it.id]:0;
      const on=pend||(mine&&mine.done&&mine.done[it.id]!=null),others=people.filter(x=>x.u!==me&&x.e.done&&x.e.done[it.id]!=null),x=matchEx(it.t);
      const spl=pend?"":on&&mine.done[it.id]>0?`<span class="spl">${clock(mine.done[it.id])}</span>`:(was?`<span class="spl prevt" title="Your earlier time is kept">was ${clock(was)}</span>`:"");
      const chooser=pend?`<div class="tchoice" role="group" aria-label="Which time to keep"><span>You already had a time for this.</span><button type="button" class="pbtn small" data-act="keepold" data-item="${esc(it.id)}">Keep old ${clock(was)}</button><button type="button" class="pbtn small ghost" data-act="usenew" data-item="${esc(it.id)}">Use new ${clock(tchoice.t)}</button><button type="button" class="xi" data-act="choicecancel">Cancel</button></div>`:"";
      return `<div class="itw"><label class="it${on?" on":""}"><button type="button" class="drag" data-k="${esc(it.id)}" aria-label="Drag to reorder ${esc(it.t)}. Or use the up and down arrow keys." title="Drag to reorder">⋮⋮</button><input type="checkbox" data-act="tick" data-item="${esc(it.id)}"${on?" checked":""}><span class="tx">${esc(it.t)}</span>${x?`<button type="button" class="xi" data-act="exinfo" data-ex="${esc(x.k)}" aria-label="How to do ${esc(x.n)}">How to</button>`:""}${spl}<span class="tgwho">${others.map(o=>`<img src="${esc(av(o.u))}" alt="" title="${esc(nm(o.u))} done">`).join("")}</span></label>${chooser}${splitHTML(p,it)}</div>`}).join("")}</div>`).join("");
  const e=mine,run=e&&e.start,fin=e&&e.fin,ms=elapsed(e,now);
  const clockBox=`<div class="clock"><div class="lab">Your time${fin?" · finished":run?" · running":""}</div>
      <div class="big" data-clock="${esc(p.id)}" data-u="${esc(me)}">${clock(ms)}</div>
      <div class="acts">${run?`<button class="pbtn small" data-act="pause" type="button">Pause</button><button class="pbtn small go" data-act="finish" type="button">Finish</button>`
        :`<button class="pbtn small go" data-act="start" type="button">${ms>0?"Resume":"Start"}</button>${ms>0&&!fin?`<button class="pbtn small" data-act="finish" type="button">Finish</button>`:""}`}
        ${e&&(ms>0||Object.keys(e.done||{}).length)?(resetArm===p.id?`<button class="pbtn small resetarm" data-act="reset" type="button">Tap again to erase your time</button>`:`<button class="pbtn small ghost" data-act="reset" type="button" title="Erases your time and ticks for this workout">Reset</button>`):""}</div>
      ${resetArm===p.id?`<div class="resetwarn">This erases your time and ticks for this workout. Tap the red button again within 5 seconds to confirm.</div>`:""}
      ${e&&(ms>0||Object.keys(e.done||{}).length)?`<button class="pbtn small sharebtn" data-act="sharecard" type="button">Share to Instagram</button>`:""}</div>`;
  const ids=new Set((p.groups||[]).flatMap(g=>g.items.map(i=>i.id)));
  const rows=people.length?people.sort((a,b)=>(a.u===me?-1:b.u===me?1:0)).map(x=>{
      const n=Object.keys(x.e.done||{}).filter(id=>ids.has(id)).length,
        st=x.e.fin?'<span class="st fin">Done</span>':x.e.start?'<span class="st run">Live</span>':(elapsed(x.e,now)>0?'<span class="st">Paused</span>':"");
      const part=hasSplit(p.id,x.u),who=x.u===me?"my":firstName(nm(x.u))+"'s";
      return `<div class="prow"><img src="${esc(av(x.u))}" alt=""><div class="nm">${esc(nm(x.u))}<small>${n} of ${tot} done · <button type="button" class="xi" data-act="saveperson" data-u="${esc(x.u)}" title="Saves ${esc(who)} order${part?` and ${esc(who)} share of each split exercise`:""} to your routines">Save ${esc(who)} ${part?"part":"version"}</button></small></div>${st}<span class="tm" data-clock="${esc(p.id)}" data-u="${esc(x.u)}">${clock(elapsed(x.e,now))}</span></div>`}).join("")
    :`<div class="hint">Nobody has started yet.</div>`;
  const canManage=p.by===me||(crew&&crew.owner===me);
  h+=`<div class="pbody">
      <div class="items">${items}<div class="pacts itsave"><button class="pbtn small" data-act="saveroutine" type="button">Save as my routine</button></div></div>
      <div class="pside">${clockBox}<div class="people"><h4>Everyone</h4>${rows}</div>
        ${p.note?`<div class="pnote">${esc(p.note)}</div>`:""}
        <div class="hint">Drag ⋮⋮ to put the exercises in your own order. Only your list changes.</div>
        <div class="pacts">${canManage?`<button class="pbtn small ghost" data-act="edit" type="button">Edit</button><button class="pbtn small warn" data-act="delete" type="button">Delete</button>`:""}</div>
      </div></div></article>`;
  return h;
}
let tchoice=null,resetArm=null,resetT=0,pendingRender=false,confirmReplace=false,loadedTitle="",showAllPast=false;
function renderPlans(){
  if(HX.dragging||typingSplit()){pendingRender=true;return}
  const fw=$("pfWrap"),pw=$("plWrap");if(!fw||!pw||!ready())return;
  if($("newPlanBtn"))$("newPlanBtn").hidden=!!form;
  if(form&&!$("pform")){fw.innerHTML=formHTML();$("pfSave").onclick=savePlan;
    bindRows();renderRows();
    if($("pfRoutine"))$("pfRoutine").onchange=e=>{const w=HX.routineWorkout&&HX.routineWorkout(e.target.value);if(!w)return;
      if((form.rows||[]).length&&!confirmReplace){confirmReplace=true;toast("Choose it again to replace the exercises you've added.");e.target.value="";return}
      confirmReplace=false;form.rows=textToRows(groupsToText(w.groups));renderRows();const ti=$("pfTitle");if(!ti.value.trim()||ti.value===loadedTitle){ti.value=w.title;form.title=w.title}loadedTitle=w.title;toast("Loaded "+w.title)};$("pfCancel").onclick=()=>{form=null;fw.innerHTML="";renderPlans()};initLib()}
  if(!form&&fw.innerHTML)fw.innerHTML="";
  if(!loaded){pw.innerHTML=`<div class="shmsg">${stale?"Can't reach shared workouts yet. They'll appear when the connection comes back.":"Loading shared workouts…"}</div>`;return}
  const now=Date.now(),tk=todayKey();
  if(!openedDefault){openedDefault=true;const nxt=plans.find(p=>p.date>=tk);if(nxt)openIds.add(nxt.id)}
  const up=plans.filter(p=>p.date>=tk),allPast=plans.filter(p=>p.date<tk).reverse(),past=showAllPast?allPast:allPast.slice(0,12);
  let h="";
  if(!plans.length&&!form)h+=`<div class="shmsg">No shared workouts yet. Tap <b>New shared workout</b>, or open any day in your training plan and tap <b>Share with my crew</b>.</div>`;
  h+=`<div class="plist">${up.length?`<div class="plgroup">Coming up</div>`+up.map(p=>planHTML(p,now)).join(""):""}${past.length?`<div class="plgroup">Past</div>`+past.map(p=>planHTML(p,now)).join(""):""}${allPast.length>past.length?`<button class="pbtn ghost" type="button" id="tgOlder">Show older workouts (${allPast.length-past.length} more)</button>`:""}</div>`;
  if(stale)h+=`<div class="hint">Connection is slow, so this may be out of date.</div>`;
  pw.innerHTML=h;
}
function openForm(f){if(!f.rows)f.rows=textToRows(f.text||"");form=f;if($("pfWrap"))$("pfWrap").innerHTML="";renderPlans();if($("pform")){$("pform").scrollIntoView({block:"start"});$("pfTitle").focus()}}

/* live clocks only change text, they never write */
setInterval(()=>{if(view.hidden)return;const now=Date.now();view.querySelectorAll("[data-clock]").forEach(el=>{
  const pid=el.dataset.clock,u=el.dataset.u,e=u===me?myLog.entries[pid]:logs[u]?.entries?.[pid];
  if(e&&e.start)el.textContent=clock(elapsed(e,now))})},500);

view.addEventListener("click",e=>{
  if(e.target.closest("#tgOlder")){showAllPast=true;renderPlans();return}
  const b=e.target.closest("[data-act]");if(!b)return;const card=b.closest("[data-pid]");if(!card)return;const pid=card.dataset.pid,a=b.dataset.act;
  if(a==="toggle"){openIds.has(pid)?openIds.delete(pid):openIds.add(pid);renderPlans();return}
  if(a==="exinfo"){e.preventDefault();showEx(b.dataset.ex);return}
  if(a==="tick")return;
  if(a==="keepold"||a==="usenew"){if(!tchoice||tchoice.pid!==pid)return;const en=myEntry(pid);en.prev=en.prev||{};const id=tchoice.itemId;
    en.done[id]=a==="keepold"?en.prev[id]:tchoice.t;delete en.prev[id];en.upd=Date.now();tchoice=null;saveMine();renderPlans();
    toast(a==="keepold"?"Kept your earlier time.":"Saved the new time.");return}
  if(a==="choicecancel"){tchoice=null;renderPlans();return}
  if(a==="edit"){const p=plans.find(x=>x.id===pid);if(!p)return;openForm({id:pid,date:p.date,title:p.title,note:p.note||"",text:groupsToText((p.groups||[]).map(g=>({h:g.h,i:g.items.map(i=>i.t)})))});return}
  if(a==="delete"){deletePlan(pid,b);return}
  if(a==="sharecard"){openShare(pid);return}
  if(a==="saveroutine"){saveAsRoutine(pid);return}
  if(a==="saveperson"){saveAsRoutine(pid,b.dataset.u,true);return}
  if(a==="splittoggle"){const k=pid+":"+b.dataset.item;openSplit.has(k)?openSplit.delete(k):openSplit.add(k);renderPlans();return}
  if(a==="spliteven"){splitEven(pid,b.dataset.item);return}
  if(a==="reset"){if(resetArm!==pid){resetArm=pid;clearTimeout(resetT);resetT=setTimeout(()=>{resetArm=null;renderPlans()},5000);renderPlans();return}
    resetArm=null;clearTimeout(resetT);act(pid,"reset");toast("Your time for this workout was reset.");return}
  if(resetArm){resetArm=null;clearTimeout(resetT)}
  if(["start","pause","finish"].includes(a))act(pid,a);
});
view.addEventListener("change",e=>{const si=e.target.closest("[data-split]");if(si){const box=si.closest(".split"),card=si.closest("[data-pid]");if(box&&card)setSplit(card.dataset.pid,box.dataset.item,si.dataset.split,si.value);return}
  const b=e.target.closest('[data-act="tick"]');if(!b)return;act(b.closest("[data-pid]").dataset.pid,"tick",b.dataset.item)});


/* ---------- share card: a transparent overlay for Instagram stories ---------- */
const num=x=>parseFloat(x);
function parseLine(t){
  // Pulls sets, reps, load and distance out of lines like "Sled push · 4 × 25m · 152kg" or "Wall balls 3 × 20 (6kg, 3m target)"
  const s=String(t).toLowerCase().replace(/,(?=\d{3}\b)/g,"");
  let load=0,m;
  if((m=s.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*kg/)))load=num(m[1])*num(m[2]);           // 2 x 24kg
  else if((m=s.match(/(\d+(?:\.\d+)?)\s*kg/)))load=num(m[1]);
  const noPair=s.replace(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*kg/g," ");
  let sets=0,reps=0,dist=0;
  if((m=noPair.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(km|m|s|sec|min)?(?![a-z])/))){
    const a=num(m[1]),b=num(m[2]),u=m[3]||"";
    sets=a;if(u==="km")dist=a*b*1000;else if(u==="m")dist=a*b;else if(!u)reps=a*b}
  else{
    const d=[...noPair.matchAll(/(\d+(?:\.\d+)?)\s*(km|m)(?![a-z])(?!\s*target)/g)].map(x=>x[2]==="km"?num(x[1])*1000:num(x[1])).filter(v=>v>=10);
    if(d.length)dist=d[0];
    if((m=noPair.match(/(\d+)\s*(reps|rep)\b/)))reps=num(m[1]);
    else if(!d.length&&(m=noPair.match(/^[a-z][a-z\s()'’-]*?\s(\d{1,3})(?:\s*$|\s*[·(,])/)))reps=num(m[1]);   // "Wall balls 100"
  }
  let moved=0;
  if(load){if(reps)moved=load*reps;else if(sets)moved=load*sets;else moved=load}
  return{moved,dist}}
function workoutStats(p,e){
  const all=(p.groups||[]).flatMap(g=>g.items||[]),done=e&&e.done?all.filter(i=>e.done[i.id]!=null):[];
  const use=done.length?done:(e&&e.fin?all:[]);
  let moved=0,dist=0;use.forEach(i=>{const r=parseLine(i.t);moved+=r.moved;dist+=r.dist});
  return{time:elapsed(e,Date.now()),moved:Math.round(moved),dist:Math.round(dist),done:done.length,total:all.length}}
const fmtKg=v=>v.toLocaleString("en-US")+" kg";
const fmtDist=v=>v>=1000?(Math.round(v/100)/10).toLocaleString("en-US")+" km":v+" m";
const firstName=n=>String(n||"").trim().split(/\s+/)[0]||"Partner";

let shareStyle="light";
try{shareStyle=localStorage.getItem("hx-share-style")||"light"}catch(e){}
const SHARE_STYLES={
  light:{label:"White text",ink:"#FFFFFF",muted:"rgba(255,255,255,.82)",line:"rgba(255,255,255,.55)",acc:"#F2B705",shadow:true,bg:null},
  dark:{label:"Black text",ink:"#15171A",muted:"rgba(21,23,26,.75)",line:"rgba(21,23,26,.45)",acc:"#B8860B",shadow:false,bg:null},
  card:{label:"Solid card",ink:"#F2F3EF",muted:"rgba(242,243,239,.72)",line:"rgba(242,243,239,.25)",acc:"#F2B705",shadow:false,bg:"#15171A"}};

async function drawCard(data,styleKey){
  const S=SHARE_STYLES[styleKey]||SHARE_STYLES.light,W=1080,PAD=72;
  try{await Promise.all(["800 100px 'Barlow Condensed'","700 40px 'Barlow Condensed'","500 40px 'IBM Plex Mono'","600 30px 'IBM Plex Sans'"].map(f=>document.fonts.load(f)))}catch(e){}
  const DISP="'Barlow Condensed','Arial Narrow',Arial,sans-serif",MONO="'IBM Plex Mono',ui-monospace,monospace",BODY="'IBM Plex Sans',system-ui,sans-serif";
  const c=document.createElement("canvas");c.width=W;c.height=2400;const x=c.getContext("2d");
  const shadow=on=>{if(S.shadow&&on){x.shadowColor="rgba(0,0,0,.55)";x.shadowBlur=18;x.shadowOffsetY=3}else{x.shadowColor="transparent";x.shadowBlur=0;x.shadowOffsetY=0}};
  const text=(t,X,Y,font,color,align="left",ls=0)=>{x.font=font;x.fillStyle=color;x.textAlign=align;try{x.letterSpacing=ls+"px"}catch(e){}x.fillText(t,X,Y);try{x.letterSpacing="0px"}catch(e){}};
  const wrap=(t,font,maxW,maxLines)=>{x.font=font;const words=t.split(/\s+/),lines=[];let cur="";
    for(const w of words){const tryL=cur?cur+" "+w:w;if(x.measureText(tryL).width<=maxW||!cur)cur=tryL;else{lines.push(cur);cur=w}}if(cur)lines.push(cur);
    if(lines.length>maxLines){lines.length=maxLines;let l=lines[maxLines-1];while(x.measureText(l+"…").width>maxW&&l.length)l=l.slice(0,-1);lines[maxLines-1]=l.replace(/\s+$/,"")+"…"}return lines};
  const inner=S.bg?PAD+28:PAD,cw=W-inner*2;let y=S.bg?PAD+60:40;
  shadow(true);
  text("HYROX BLOCK  ·  TRAIN TOGETHER",inner,y+30,`700 34px ${DISP}`,S.acc,"left",5);y+=76;
  const T=data.title.toUpperCase();let fs=112,tl=null;
  for(;fs>=76;fs-=8){x.font=`800 ${fs}px ${DISP}`;const t=wrap(T,x.font,cw,9);if(t.length<=2){tl=t;break}}
  if(!tl){fs=76;tl=wrap(T,`800 ${fs}px ${DISP}`,cw,3)}
  tl.forEach(l=>{y+=Math.round(fs*0.93);text(l,inner,y,`800 ${fs}px ${DISP}`,S.ink)});
  y+=68;text(data.dateLabel.toUpperCase(),inner,y,`700 40px ${DISP}`,S.muted,"left",3);y+=40;
  // stats grid
  const stats=[["TIME",clock(data.time)],data.moved?["WEIGHT MOVED",fmtKg(data.moved)]:null,data.dist?["DISTANCE",fmtDist(data.dist)]:null,["EXERCISES",data.done+" / "+data.total]].filter(Boolean);
  const colW=cw/2;
  for(let i=0;i<stats.length;i+=2){
    y+=34;shadow(false);x.fillStyle=S.line;x.fillRect(inner,y,cw,3);shadow(true);y+=64;
    for(let j=0;j<2&&i+j<stats.length;j++){const [lab,val]=stats[i+j],X=inner+j*colW;
      text(lab,X,y,`700 32px ${DISP}`,S.muted,"left",4);
      x.font=`500 84px ${MONO}`;let fs=84;while(x.measureText(val).width>colW-24&&fs>44){fs-=4;x.font=`500 ${fs}px ${MONO}`}
      text(val,X,y+fs+14,`500 ${fs}px ${MONO}`,S.ink)}
    y+=84+30}
  // training partners
  if(data.partners.length){
    y+=34;shadow(false);x.fillStyle=S.line;x.fillRect(inner,y,cw,3);shadow(true);y+=62;
    text("TRAINED WITH",inner,y,`700 32px ${DISP}`,S.muted,"left",4);y+=24;
    data.partners.slice(0,4).forEach(pt=>{
      y+=96;const cy=y-34,r=36;
      x.save();shadow(true);x.beginPath();x.arc(inner+r,cy,r,0,Math.PI*2);x.fillStyle=pt.color;x.fill();x.restore();shadow(false);
      text(initials(pt.name),inner+r,cy+13,`700 34px ${BODY}`,"#FFFFFF","center");shadow(true);
      text(firstName(pt.name),inner+r*2+26,y-18,`700 58px ${DISP}`,S.ink);
      if(pt.time>0)text(clock(pt.time),inner+cw,y-20,`500 50px ${MONO}`,S.ink,"right");
    })}
  if(data.daysLeft!=null&&data.daysLeft>0){y+=88;text(`${data.daysLeft} DAY${data.daysLeft===1?"":"S"} TO HYROX VANCOUVER`,inner,y,`700 40px ${DISP}`,S.acc,"left",4)}
  y+=S.bg?PAD+20:44;
  const out=document.createElement("canvas");out.width=W;out.height=Math.ceil(y);const o=out.getContext("2d");
  if(S.bg){o.fillStyle=S.bg;o.beginPath();(o.roundRect?o.roundRect(PAD/2,PAD/2,W-PAD,out.height-PAD,48):o.rect(PAD/2,PAD/2,W-PAD,out.height-PAD));o.fill()}
  o.drawImage(c,0,0);return out}
function hueColor(uid,name){let h=0;for(const ch of String(uid||name))h=(h*31+ch.charCodeAt(0))|0;return`hsl(${Math.abs(h)%360},55%,45%)`}
function shareData(pid){
  const p=plans.find(x=>x.id===pid);if(!p)return null;const e=myLog.entries[pid],st=workoutStats(p,e),d=parseKey(p.date);
  const partners=ppl(pid).filter(x=>x.u!==me&&(elapsed(x.e,Date.now())>0||Object.keys(x.e.done||{}).length)).map(x=>({name:(members[x.u]&&members[x.u].name)||"Partner",time:elapsed(x.e,Date.now()),color:hueColor(x.u)}));
  return{...st,title:p.title,dateLabel:`${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][d.getDay()]}, ${MN[d.getMonth()]} ${d.getDate()}`,partners,daysLeft:HX.daysToRace?HX.daysToRace():null}}
async function openShare(pid){
  const data=shareData(pid);if(!data)return;
  let d=$("shd");if(!d){d=document.createElement("dialog");d.id="shd";d.className="exd shd";document.body.appendChild(d);d.addEventListener("click",e=>{if(e.target===d||e.target.closest("[data-close]"))d.close()})}
  d.innerHTML=`<div class="eh"><div><div class="eyebrow">Share your workout</div><h3>Story overlay</h3></div><button type="button" class="mclose" data-close>Close</button></div>
    <div class="eb"><div class="shprev" id="shPrev"><div class="hint">Making your graphic…</div></div>
      <div class="shstyles" role="group" aria-label="Style">${Object.entries(SHARE_STYLES).map(([k,v])=>`<button type="button" class="pbtn small ${k===shareStyle?"":"ghost"}" data-style="${k}" aria-pressed="${k===shareStyle}">${v.label}</button>`).join("")}</div>
      <div class="acts" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="pbtn" id="shCopy">Copy image</button>${navigator.canShare?'<button type="button" class="pbtn ghost" id="shShare">Share…</button>':""}<button type="button" class="pbtn ghost" id="shSave">Download</button></div>
      <div class="hint">The background is see-through, so it sits on top of your photo. In your Instagram story, add your photo, then paste the graphic and pinch to resize. If Paste doesn't show, tap Download and add it with the Photo sticker instead.</div></div>`;
  d.showModal();
  let blob=null,canvas=null;
  const build=async()=>{canvas=await drawCard(data,shareStyle);blob=await new Promise(r=>canvas.toBlob(r,"image/png"));
    const url=URL.createObjectURL(blob),pv=$("shPrev");if(pv){pv.innerHTML=`<img alt="Preview of your story overlay: ${esc(data.title)}" src="${url}">`;pv.classList.toggle("ondark",shareStyle!=="dark")}};
  await build();
  d.querySelector(".shstyles").onclick=async e=>{const b=e.target.closest("[data-style]");if(!b)return;shareStyle=b.dataset.style;try{localStorage.setItem("hx-share-style",shareStyle)}catch(_){}
    d.querySelectorAll("[data-style]").forEach(x=>{const on=x.dataset.style===shareStyle;x.classList.toggle("ghost",!on);x.setAttribute("aria-pressed",on)});await build()};
  const fname="hyrox-"+(data.title||"workout").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40)+".png";
  $("shCopy").onclick=async()=>{
    try{if(!window.ClipboardItem||!navigator.clipboard||!navigator.clipboard.write)throw 0;
      await navigator.clipboard.write([new ClipboardItem({"image/png":blob||new Promise(r=>canvas.toBlob(r,"image/png"))})]);
      toast("Copied. Open your Instagram story and paste it on your photo.")}
    catch(e){toast("This browser can't copy images. Use Share or Download instead.")}};
  if($("shShare"))$("shShare").onclick=async()=>{
    const file=new File([blob],fname,{type:"image/png"});
    try{if(!navigator.canShare({files:[file]}))throw 0;await navigator.share({files:[file],title:data.title})}
    catch(e){if(e&&e.name==="AbortError")return;toast("Sharing isn't available here. Use Download instead.")}};
  $("shSave").onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=fname;document.body.appendChild(a);a.click();a.remove();toast("Saved "+fname)};
}

/* your own order for a shared workout, and saving it as a routine */
function sortItems(items,ord){if(!ord||!ord.length)return items;const pos=id=>{const k=ord.indexOf(id);return k<0?1e9:k};
  return items.map((it,ix)=>({it,ix})).sort((a,b)=>(pos(a.it.id)-pos(b.it.id))||(a.ix-b.ix)).map(x=>x.it)}
function teamMove(from,to,el){const card=el.closest("[data-pid]");if(!card)return;const p=plans.find(x=>x.id===card.dataset.pid);if(!p)return;
  const gi=+el.parentElement.dataset.g,ord=myLog.entries[p.id]&&myLog.entries[p.id].order;
  const groups=(p.groups||[]).map(g=>sortItems(g.items||[],ord).map(i=>i.id));const arr=groups[gi];if(!arr)return;
  const[x]=arr.splice(from,1);arr.splice(to,0,x);const e=myEntry(p.id);e.order=groups.flat();e.upd=Date.now();saveMine();renderPlans()}
function guessBid(s){return /\bsled push/.test(s)?"push":/\bsled pull/.test(s)?"pull":/skierg|\bski\b/.test(s)?"ski":/burpee/.test(s)?"bbj":/farmer/.test(s)?"farm":/lunge/.test(s)?"lunge":/wall ?ball/.test(s)?"wb":/\brow(ing|er)?\b/.test(s)?"row":/\brun\b/.test(s)?"run":null}
function lineInfo(t){const s=String(t).toLowerCase().replace(/,(?=\d{3}\b)/g,"");let m,load="",dist="",reps="";
  if((m=s.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*kg/)))load=parseFloat(m[2]);else if((m=s.match(/(\d+(?:\.\d+)?)\s*kg/)))load=parseFloat(m[1]);
  const sx=s.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(km|m)(?![a-z])/);
  const d=[...s.matchAll(/(\d+(?:\.\d+)?)\s*(km|m)(?![a-z])(?!\s*target)/g)].map(x=>x[2]==="km"?parseFloat(x[1])*1000:parseFloat(x[1])).filter(v=>v>=10);
  if(sx)dist=parseFloat(sx[1])*parseFloat(sx[2])*(sx[3]==="km"?1000:1);else if(d.length)dist=d[0];
  if((m=s.match(/(\d+)\s*reps?\b/)))reps=parseFloat(m[1]);else if(!dist&&(m=s.match(/^[a-z][a-z\s()'’-]*?\s(\d{1,3})(?:\s*$|\s*[·(,])/)))reps=parseFloat(m[1]);
  return{load,dist,reps}}
function saveAsRoutine(pid,u,part){const p=plans.find(x=>x.id===pid);if(!p||!HX.saveRoutineFromLines)return;u=u||me;
  const ent=u===me?myLog.entries[pid]:(logs[u]&&logs[u].entries&&logs[u].entries[pid]),ord=ent&&ent.order;
  const lines=(p.groups||[]).flatMap(g=>sortItems(g.items||[],ord)).map(it=>{const x=matchEx(it.t),s=String(it.t).toLowerCase(),bid=x&&x.hx?x.g:guessBid(s),inf=lineInfo(it.t);
    if(part&&hxOf(it)){const v=splitVals(pid,it.id)[u];if(v!=null){if(splitUnit(it).unit==="m"){inf.dist=v;inf.reps=""}else{inf.reps=v;inf.dist=""}}}
    return{bid,name:x?x.n:it.t,...inf}});
  const title=part?`${p.title} (${u===me?"my":firstName(nm(u))+"'s"} ${hasSplit(pid,u)?"part":"version"})`:p.title;
  HX.saveRoutineFromLines(title,lines)}

/* ---------- division: how each HYROX exercise was split between the crew ----------
   Each person writes only to their own log, so either partner can fill in everyone's numbers.
   Every number carries the time it was entered, and the most recent one wins. */
const openSplit=new Set();
function hxOf(it){const x=matchEx(it.t);return x&&x.hx?x.g:guessBid(String(it.t).toLowerCase())}
function splitUnit(it){const s=String(it.t).toLowerCase(),i=lineInfo(it.t),g=hxOf(it);let m;
  if(i.dist)return{unit:"m",total:i.dist};
  if((m=s.match(/(\d+)\s*[x×]\s*(\d+)\s*cal\b/)))return{unit:"cal",total:+m[1]*+m[2]};if((m=s.match(/(\d+)\s*cal\b/)))return{unit:"cal",total:+m[1]};
  if((m=s.match(/(\d+)\s*[x×]\s*(\d+)\s*(sec|s)\b/)))return{unit:"sec",total:+m[1]*+m[2]};if((m=s.match(/(\d+)\s*(sec|s)\b/)))return{unit:"sec",total:+m[1]};
  if((m=s.match(/(\d+)\s*[x×]\s*(\d+)\s*reps?\b/)))return{unit:"reps",total:+m[1]*+m[2]};
  if(i.reps)return{unit:"reps",total:i.reps};return{unit:g&&g!=="wb"?"m":"reps",total:null}}
function entriesFor(pid){const E={};for(const u in logs){const e=logs[u]&&logs[u].entries&&logs[u].entries[pid];if(e&&u!==me)E[u]=e}if(myLog.entries[pid])E[me]=myLog.entries[pid];return E}
function splitVals(pid,iid){const E=entriesFor(pid),out={},at={};
  for(const w in E){const d=E[w].div&&E[w].div[iid];if(!d)continue;
    for(const u in d){const raw=d[u],obj=raw&&typeof raw==="object",v=obj?raw.v:raw,ts=obj?(raw.t||0):0;if(at[u]==null||ts>at[u]){at[u]=ts;out[u]=v}}}
  for(const u in out){if(out[u]==null||out[u]===""||isNaN(+out[u]))delete out[u];else out[u]=+out[u]}
  return out}
function hasSplit(pid,u){const p=plans.find(x=>x.id===pid);if(!p)return false;return(p.groups||[]).some(g=>(g.items||[]).some(it=>splitVals(pid,it.id)[u]!=null))}
function crewIds(extra){const ids=Object.keys(members).sort((a,b)=>(members[a].joined||0)-(members[b].joined||0));(extra||[]).forEach(u=>{if(!ids.includes(u))ids.push(u)});return ids}
const fmtU=(v,unit)=>unit==="m"?fmtDist(v):v+" "+unit;
function splitStatus(sum,total,unit){if(total)return sum===total?`<b class="spok">${fmtU(total,unit)} all assigned</b>`:sum<total?`${fmtU(total-sum,unit)} left to assign`:`<b class="spover">${fmtU(sum-total,unit)} over</b>`;return sum?`${fmtU(sum,unit)} in total`:""}
function splitHTML(p,it){
  if(!String(it.t||"").trim()||hxOf(it)==="run")return"";const{total,unit}=splitUnit(it),vals=splitVals(p.id,it.id),k=p.id+":"+it.id,ids=crewIds(Object.keys(vals));
  const sum=Object.values(vals).reduce((a,b)=>a+b,0),has=Object.keys(vals).length;
  if(!openSplit.has(k)){
    const summ=has?ids.filter(u=>vals[u]!=null).map(u=>`${esc(u===me?"You":firstName(nm(u)))} <b class="mono">${unit==="m"?fmtDist(vals[u]):vals[u]}</b>`).join(" · "):`<span class="sphint">Not split yet</span>`;
    return`<div class="split" data-item="${esc(it.id)}"><span class="splab">Division</span><span class="spsumm">${summ}</span><span class="spstat">${has?splitStatus(sum,total,unit):""}</span><button type="button" class="xi" data-act="splittoggle" data-item="${esc(it.id)}">${has?"Edit":"Split"}</button></div>`}
  return`<div class="split open" data-item="${esc(it.id)}" data-total="${total||""}" data-unit="${unit}">
    <div class="sphead"><span class="splab">Division${total?` of ${fmtU(total,unit)}`:""}</span><span class="spstat" data-spstat>${splitStatus(sum,total,unit)}</span></div>
    <div class="spgrid">${ids.map(u=>`<label class="spm"><img src="${esc(av(u))}" alt=""><span class="spn">${esc(u===me?"You":nm(u))}</span><input data-split="${esc(u)}" inputmode="decimal" value="${vals[u]!=null?vals[u]:""}" placeholder="0" aria-label="${esc(u===me?"Your":nm(u)+"'s")} share, in ${unit}"><small>${unit}</small></label>`).join("")}</div>
    <div class="pacts">${total&&ids.length>1?`<button type="button" class="pbtn small ghost" data-act="spliteven" data-item="${esc(it.id)}">Split evenly</button>`:""}<button type="button" class="pbtn small" data-act="splittoggle" data-item="${esc(it.id)}">Done</button></div>
    <div class="sphint">Enter how much each person did. You can fill in your partner's share too.</div></div>`}
function setSplit(pid,iid,u,raw){const e=myEntry(pid);e.div=e.div||{};const d=e.div[iid]=e.div[iid]||{};const v=parseFloat(String(raw).replace(/[^\d.]/g,""));
  d[u]={v:String(raw).trim()===""||isNaN(v)?null:v,t:Date.now()};e.upd=Date.now();saveMine()}
function splitEven(pid,iid){const p=plans.find(x=>x.id===pid);if(!p)return;const it=(p.groups||[]).flatMap(g=>g.items||[]).find(i=>i.id===iid);if(!it)return;
  const{total}=splitUnit(it),ids=crewIds();if(!total||ids.length<2)return;const base=Math.floor(total/ids.length);let rem=total-base*ids.length;
  const e=myEntry(pid);e.div=e.div||{};const now=Date.now();e.div[iid]={};ids.forEach(u=>{e.div[iid][u]={v:base+(rem>0?1:0),t:now};rem--});e.upd=Date.now();saveMine();renderPlans()}
function typingSplit(){const a=document.activeElement;return!!(a&&a.dataset&&a.dataset.split!=null&&view.contains(a))}
view.addEventListener("input",e=>{const si=e.target.closest("[data-split]");if(!si)return;const box=si.closest(".split");if(!box)return;
  const sum=[...box.querySelectorAll("[data-split]")].reduce((s,x)=>{const v=parseFloat(x.value);return s+(isNaN(v)?0:v)},0);
  const st=box.querySelector("[data-spstat]");if(st)st.innerHTML=splitStatus(sum,+box.dataset.total||null,box.dataset.unit)});
view.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.closest("[data-split]")){e.preventDefault();e.target.blur()}});
view.addEventListener("focusout",()=>setTimeout(()=>{if(typingSplit()||HX.dragging)return;if(pendingAll){pendingAll=false;pendingRender=false;renderAll()}else if(pendingRender){pendingRender=false;renderPlans()}},0));
if(HX.sortable)HX.sortable(view,{item:".itw",handle:".drag",onMove:teamMove});
HX.dragEnd=()=>{if(pendingAll){pendingAll=false;pendingRender=false;renderAll()}else if(pendingRender){pendingRender=false;renderPlans()}};

/* ---------- shared workout builder rows ---------- */
const UNITS=["","m","km","reps","cal","sec","min"];
const HXDEF={run:[1,"km",""],ski:[1000,"m",""],row:[1000,"m",""],push:[50,"m","152"],pull:[50,"m","103"],bbj:[80,"m",""],farm:[200,"m","24"],lunge:[100,"m","20"],wb:[100,"reps","6"]};
const rkey=()=>Math.random().toString(36).slice(2,9);
function lineToRow(line){let s=String(line).trim(),load="",sets="",amt="",unit="";const parts=s.split(/\s+·\s+/);let name=parts.shift()||"";
  const takeAmt=str=>{const m=String(str).trim().match(/^(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(km|m|reps?|cal|sec|s|min)?$/i);if(!m)return false;
    sets=m[1]||"";amt=m[2];unit=(m[3]||"reps").toLowerCase();if(unit==="rep")unit="reps";if(unit==="s")unit="sec";return true};
  parts.forEach(pt=>{const k=pt.match(/^(\d+(?:\.\d+)?)\s*kg$/i);if(k&&!load){load=k[1];return}if(!amt&&takeAmt(pt))return;name+=" · "+pt});
  if(!amt){const m=name.match(/^(.*?\S)\s+((?:\d+\s*[x×]\s*)?\d+(?:\.\d+)?\s*(?:km|m|reps?|cal|sec|s|min)?)$/i);if(m&&takeAmt(m[2]))name=m[1]}
  if(!load){const m=name.match(/^(.*?\S)\s*\(?(\d+(?:\.\d+)?)\s*kg\)?$/i);if(m){name=m[1];load=m[2]}}
  return{k:rkey(),type:"x",name,sets,amt,unit,load}}
function textToRows(text){return String(text||"").split("\n").map(l=>l.trim()).filter(Boolean).map(l=>/:$/.test(l)&&l.length<60?{k:rkey(),type:"h",name:l.slice(0,-1).trim()}:lineToRow(l.replace(/^[-*•]\s*/,"")))}
function rowToLine(r){const name=String(r.name||"").trim();if(!name)return"";if(r.type==="h")return name+":";
  const u={m:"m",km:" km",reps:" reps",cal:" cal",sec:"s",min:" min"}[r.unit]||"";const a=String(r.amt||"").trim(),st=String(r.sets||"").trim();
  const amtS=a?(st&&st!=="1"?`${st} × ${a}${u}`:`${a}${u}`):"";const l=String(r.load||"").trim();
  return name+(amtS?" "+amtS:"")+(l?` · ${l}kg`:"")}
function rowsToText(rows){const out=[];rows.forEach(r=>{const l=rowToLine(r);if(!l)return;if(r.type==="h"&&out.length)out.push("");out.push(l)});return out.join("\n")}
function syncText(){const ta=$("pfText");if(!ta||!form)return;ta.value=rowsToText(form.rows||[]);form.text=ta.value}
const rowDrag=r=>`<button type="button" class="drag" data-k="${esc(r.k)}" aria-label="Drag to reorder ${esc(r.name||"row")}. Or use the up and down arrow keys." title="Drag to reorder">⋮⋮</button>`;
function renderRows(){const box=$("pfRows");if(!box||!form)return;const R=form.rows||(form.rows=[]);
  box.innerHTML=R.length?R.map((r,i)=>r.type==="h"
    ?`<div class="pfrow pfh" data-i="${i}">${rowDrag(r)}<input class="pfname" data-f="name" value="${esc(r.name)}" placeholder="Section name, e.g. Main set" aria-label="Section name"><button type="button" class="xbtn" data-rdel="${i}" aria-label="Remove section">✕</button></div>`
    :`<div class="pfrow" data-i="${i}">${rowDrag(r)}<input class="pfname" data-f="name" list="pfNames" value="${esc(r.name)}" placeholder="Exercise, e.g. Wall balls" aria-label="Exercise" autocomplete="off">
      <label class="pff">Sets<input data-f="sets" inputmode="numeric" value="${esc(r.sets)}" placeholder="1"></label>
      <label class="pff">Amount<input data-f="amt" inputmode="decimal" value="${esc(r.amt)}" placeholder="e.g. 100"></label>
      <label class="pff">Unit<select data-f="unit">${UNITS.map(u=>`<option value="${u}"${u===(r.unit||"")?" selected":""}>${u||"none"}</option>`).join("")}</select></label>
      <label class="pff">Load kg<input data-f="load" inputmode="decimal" value="${esc(r.load)}" placeholder="optional"></label>
      <button type="button" class="xbtn" data-rdel="${i}" aria-label="Remove exercise">✕</button></div>`).join("")
    :`<div class="hint">No exercises yet. Tap Add exercise, pick from the library above, or start from one of your routines.</div>`;
  syncText()}
function bindRows(){const box=$("pfRows");if(!box||box.dataset.bound)return;box.dataset.bound="1";
  const rowOf=el=>{const r=el.closest(".pfrow");return r?form.rows[+r.dataset.i]:null};
  box.addEventListener("input",e=>{const f=e.target.dataset.f,r=rowOf(e.target);if(!f||!r)return;r[f]=e.target.value;syncText()});
  box.addEventListener("change",e=>{const f=e.target.dataset.f,r=rowOf(e.target);if(!f||!r)return;r[f]=e.target.value;
    if(f==="name"&&r.type==="x"&&!r.amt){const x=matchEx(r.name),g=x&&x.hx?x.g:guessBid(r.name.toLowerCase()),d=g&&HXDEF[g];
      if(d){r.amt=String(d[0]);r.unit=d[1];if(!r.load&&d[2])r.load=d[2];renderRows();return}}
    syncText()});
  box.addEventListener("click",e=>{const b=e.target.closest("[data-rdel]");if(!b)return;form.rows.splice(+b.dataset.rdel,1);renderRows()});
  const add=type=>{(form.rows=form.rows||[]).push({k:rkey(),type,name:"",sets:"",amt:"",unit:"",load:""});renderRows();const ins=box.querySelectorAll(".pfname");if(ins.length)ins[ins.length-1].focus()};
  $("pfAddX").onclick=()=>add("x");$("pfAddH").onclick=()=>add("h");
  const fill=()=>{const dl=$("pfNames");if(dl&&LIB)dl.innerHTML=[...new Set(LIB.map(x=>x.n))].map(n=>`<option value="${esc(n)}"></option>`).join("")};
  if(LIB)fill();else loadLib().then(fill)}
if(HX.sortable)HX.sortable(view,{item:".pfrow",handle:".drag",onMove:(f,to)=>{if(!form||!form.rows)return;const[x]=form.rows.splice(f,1);form.rows.splice(to,0,x);renderRows()}});

/* hooks the main app calls */
HX.renderTeam=()=>{renderAll();loadLib()};
HX.joinCode=code=>{pendingJoin=cleanCode(code);if(me&&!crewId)joinCrew(pendingJoin);else if(me&&crewId&&crewId!==pendingJoin){renderAll();toast("You're already in a crew. Leave it first to join another.")}else renderAll()};
HX.shareDay=w=>{HX.go("team");openForm({date:w.date,title:w.title,text:groupsToText(w.groups),note:w.note||""})};

/* ---------- boot ---------- */
if(/^#join-/.test(location.hash))pendingJoin=cleanCode(location.hash.slice(6));
const CFG=window.FIREBASE_CONFIG||{};
if(window.firebase&&firebase.apps&&firebase.apps.length&&CFG.apiKey&&!/PASTE/.test(CFG.apiKey)){
  fb=firebase;auth=firebase.auth();fdb=firebase.firestore();
  auth.onAuthStateChanged(async u=>{
    stopAll();crewId=null;me=u?u.uid:null;meUser=u;renderAll();if(!u)return;
    try{const s=await fdb.doc(`users/${me}/private/crew`).get();const id=s.exists?s.data().crewId:null;
      if(pendingJoin&&pendingJoin!==id&&!id){joinCrew(pendingJoin);return}
      if(id){switchCrew(id);const p=myProfile();fdb.doc(`crews/${id}/members/${me}`).set({name:p.name,photo:p.photo},{merge:true}).catch(()=>{})}
      else renderAll()}
    catch(e){renderAll()}
  });
}
renderAll();
})();
