/* Dashboard de participación · Supabase */
(() => {
"use strict";
const sb = supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_KEY);

// ---------- utilidades ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => Number(n || 0).toLocaleString("es-PE");
const pct = (a, b) => b ? (a / b) * 100 : 0;
const pctText = (a, b) => pct(a, b).toLocaleString("es-PE", {minimumFractionDigits:1, maximumFractionDigits:1}) + "%";
const fdate = d => d ? new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("es-PE") : "";
const today = () => { const d=new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const AGE_ORDER = ["Menor de 18","18 a 29","30 a 49","50 a 69","70 años en adelante","Sin dato"];
const ROLES = {admin:3, editor:2, lector:1, pendiente:0};
const ROL_TXT = {admin:"Administrador", editor:"Editor", lector:"Lector", pendiente:"Pendiente"};
const RE = {
  dni: /^[0-9]{8}$/, doc: /^[A-Za-z0-9]{6,15}$/,
  correo: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, tel: /^\+?[0-9 ]{6,20}$/
};

const S = { session:null, perfil:null, personas:[], cat:{}, charts:{}, current:[], page:1, tab:"dashboard" };
const can = min => S.perfil && ROLES[S.perfil.rol] >= ROLES[min];

function toast(msg, err=false){ const t=$("toast"); t.textContent=msg; t.className="toast"+(err?" err":""); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.add("hidden"), err?6000:3000); }
function busy(on){ $("loading").classList.toggle("hidden", !on); }

function errMsg(e){
  if (!e) return "Error desconocido";
  const m = e.message || String(e);
  if (e.code === "23505") return "Ya existe un registro con esos datos (documento, nombre o código duplicado).";
  if (e.code === "23503") return "No se puede completar: el registro está relacionado con otros datos (en uso).";
  if (e.code === "23514") {
    const map = {persona_dni_formato:"El DNI debe tener 8 dígitos.", persona_doc_formato:"El documento debe tener entre 6 y 15 letras o números.",
      persona_correo_formato:"El correo no es válido.", persona_telefono_formato:"El teléfono no es válido.",
      persona_fnac_valida:"La fecha de nacimiento no es válida.", persona_nombre_manual:"Nombres y apellidos son obligatorios.",
      persona_edad_manual:"Indica la fecha de nacimiento o la edad.", persona_doc_completo:"Indica tipo y número de documento juntos."};
    for (const k in map) if (m.includes(k)) return map[k];
    return "Algún dato no cumple las validaciones.";
  }
  if (e.code === "42501" || /permission|row-level/i.test(m)) return "No tienes permiso para esta acción.";
  return m;
}

// ---------- modal ----------
function modal(title, html, {ok="Guardar", onOk=null, okClass="primary", hideOk=false}={}){
  const d=$("modal"); $("modalTitle").textContent=title; $("modalBody").innerHTML=html;
  const err=$("modalError"); err.classList.add("hidden");
  const btn=$("modalOk"); btn.textContent=ok; btn.className=okClass; btn.classList.toggle("hidden", hideOk); btn.disabled=false; $("modalCancel").textContent = hideOk ? "Cerrar" : "Cancelar";
  $("modalForm").onsubmit = async ev => {
    ev.preventDefault();
    if (!onOk) { d.close(); return; }
    btn.disabled = true;
    try { const r = await onOk(); if (r !== false) d.close(); }
    catch(e){ err.textContent = errMsg(e); err.classList.remove("hidden"); }
    finally { btn.disabled = false; }
  };
  $("modalCancel").onclick = () => d.close();
  d.showModal();
  return d;
}
const fail = msg => { throw new Error(msg); };
function confirmar(title, msg, okText="Confirmar", danger=true){
  return new Promise(res => {
    const d = modal(title, `<p>${msg}</p>`, {ok: okText, okClass: danger?"danger":"primary", onOk: async()=>{ res(true); }});
    d.addEventListener("close", () => res(false), {once:true});
  });
}
const val = id => { const el=$(id); if(!el) return null; const v=(el.value??"").trim(); return v===""?null:v; };
const opts = (list, sel, empty) => (empty!==undefined?`<option value="">${esc(empty)}</option>`:"") +
  list.map(x=>`<option value="${x.id}" ${String(x.id)===String(sel)?"selected":""}>${esc(x.nombre)}</option>`).join("");

// ---------- autenticación ----------
function showAuth(which){
  $("authView").classList.remove("hidden"); $("appView").classList.add("hidden"); $("userBox").classList.add("hidden");
  ["authLogin","authSignup","authForgot","authReset","authPending"].forEach(id=>$(id).classList.toggle("hidden", id!==which));
}
document.querySelectorAll("[data-auth]").forEach(a=>a.addEventListener("click",e=>{e.preventDefault(); showAuth({login:"authLogin",signup:"authSignup",forgot:"authForgot"}[a.dataset.auth]);}));

$("formLogin").onsubmit = async e => { e.preventDefault();
  const email=val("lEmail"), password=$("lPass").value;
  if(!email||!password) return toast("Ingresa correo y contraseña", true);
  busy(true); const {error}=await sb.auth.signInWithPassword({email,password}); busy(false);
  if(error) toast(/confirm/i.test(error.message)?"Debes confirmar tu correo antes de ingresar (revisa tu bandeja).":"Correo o contraseña incorrectos.", true);
};
$("formSignup").onsubmit = async e => { e.preventDefault();
  const nombre=val("sNombre"), email=val("sEmail"), password=$("sPass").value;
  if(!nombre||!email||!RE.correo.test(email)) return toast("Completa nombre y un correo válido", true);
  if(password.length<8) return toast("La contraseña debe tener al menos 8 caracteres", true);
  busy(true); const {data,error}=await sb.auth.signUp({email,password,options:{data:{nombre},emailRedirectTo:location.origin+location.pathname}}); busy(false);
  if(error) return toast(errMsg(error), true);
  if(!data.session){ toast("Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión."); showAuth("authLogin"); }
};
$("formForgot").onsubmit = async e => { e.preventDefault();
  const email=val("fEmail"); if(!email) return;
  busy(true); const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname}); busy(false);
  error?toast(errMsg(error),true):toast("Si el correo existe, recibirás un enlace para cambiar la contraseña.");
};
$("formReset").onsubmit = async e => { e.preventDefault();
  const password=$("rPass").value; if(password.length<8) return toast("Mínimo 8 caracteres", true);
  const {error}=await sb.auth.updateUser({password}); if(error) return toast(errMsg(error),true);
  toast("Contraseña actualizada"); boot();
};
$("btnLogout").onclick = async () => { await sb.auth.signOut(); };
$("btnPendingRetry").onclick = () => boot();

let recovering=false;
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === "PASSWORD_RECOVERY") { recovering=true; showAuth("authReset"); return; }
  if (ev === "SIGNED_IN" && !recovering && (!S.session || S.session.user.id !== session.user.id)) { S.session=session; setTimeout(boot,0); }
  if (ev === "SIGNED_OUT") { S.session=null; S.perfil=null; showAuth("authLogin"); }
});

let booting=null;
function boot(){ if(!booting) booting=_boot().finally(()=>{booting=null;}); return booting; }
async function _boot(){
  recovering=false;
  const {data:{session}} = await sb.auth.getSession();
  S.session = session;
  if(!session) return showAuth("authLogin");
  const {data:perfil, error} = await sb.from("perfil").select("*").eq("user_id", session.user.id).maybeSingle();
  if(error || !perfil) { toast("No se pudo leer tu perfil.", true); return showAuth("authPending"); }
  S.perfil = perfil;
  if(perfil.rol==="pendiente" || !perfil.activo) return showAuth("authPending");
  $("authView").classList.add("hidden"); $("appView").classList.remove("hidden"); $("userBox").classList.remove("hidden");
  $("userName").textContent = perfil.nombre || perfil.correo; $("userRol").textContent = ROL_TXT[perfil.rol];
  applyRoleUI();
  await loadAll();
  showTab(S.tab);
}
function applyRoleUI(){ document.querySelectorAll("[data-min]").forEach(el=>el.classList.toggle("hidden", !can(el.dataset.min))); }

// ---------- carga de datos ----------
async function fetchAll(table, select="*", order="id"){
  const out=[]; const size=1000;
  for(let from=0;;from+=size){
    const {data,error}=await sb.from(table).select(select).order(order).range(from, from+size-1);
    if(error) throw error; out.push(...data); if(data.length<size) break;
  }
  return out;
}
async function loadCatalogs(){
  const [sexo,estado_civil,distrito,ocupacion,red,lider] = await Promise.all([
    fetchAll("sexo","*","nombre"), fetchAll("estado_civil","*","orden"), fetchAll("distrito","*","nombre"),
    fetchAll("ocupacion","*","nombre"), fetchAll("red","*","letra"), fetchAll("v_lider","*","codigo")]);
  S.cat = {sexo,estado_civil,distrito,ocupacion,red,lider};
}
async function loadPersonas(){ S.personas = await fetchAll("v_persona"); }
async function loadAll(){
  busy(true);
  try { await Promise.all([loadCatalogs(), loadPersonas()]); buildFilters(); }
  catch(e){ toast(errMsg(e), true); }
  finally { busy(false); }
}
async function refresh(){ await loadAll(); renderTab(S.tab); }

// ---------- pestañas ----------
document.querySelectorAll("#tabs button").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));
function showTab(t){
  if(document.querySelector(`#tabs [data-tab="${t}"]`).classList.contains("hidden")) t="dashboard";
  S.tab=t;
  document.querySelectorAll("#tabs button").forEach(b=>b.classList.toggle("active", b.dataset.tab===t));
  document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("hidden", x.id!=="tab-"+t));
  renderTab(t);
}
function renderTab(t){
  ({dashboard:renderDashboard, personas:renderPersonas, cursos:()=>renderEventos("curso"), resets:()=>renderEventos("reset"),
    redes:renderRedes, catalogos:renderCatalogo, papelera:renderPapelera, usuarios:renderUsuarios}[t] || (()=>{}))();
}

// =====================================================================
// DASHBOARD
// =====================================================================
const F = ["fSexo","fEdad","fCivil","fDistrito","fOcupacion","fRedLetra","fGenero","fRed","fCursos","fResets"];
function uniq(key){ return [...new Set(S.personas.map(x=>String(x[key]??"Sin dato")))].sort((a,b)=>a.localeCompare(b,"es")); }
function fill(id, vals, labels){ const el=$(id); const keep=el.value; el.length=1; vals.forEach((v,i)=>{const o=document.createElement("option");o.value=v;o.textContent=labels?labels[i]:v;el.appendChild(o)}); el.value=vals.map(String).includes(keep)?keep:""; }
function buildFilters(){
  fill("fSexo", uniq("sexo"));
  fill("fEdad", AGE_ORDER.filter(x=>S.personas.some(d=>d.rango_edad===x)));
  const civ=S.cat.estado_civil.map(x=>x.nombre).filter(n=>S.personas.some(d=>d.estado_civil===n));
  fill("fCivil", civ.concat(uniq("estado_civil").filter(x=>!civ.includes(x))));
  fill("fDistrito", uniq("distrito")); fill("fOcupacion", uniq("ocupacion"));
  fill("fRedLetra", S.cat.red.map(r=>r.letra), S.cat.red.map(r=>r.nombre));
  fill("fRed", uniq("red"));
}
F.forEach(id=>$(id).addEventListener("change", renderDashboard));
function filtered(){
  const v=Object.fromEntries(F.map(id=>[id,$(id).value]));
  return S.personas.filter(d=>{
    if(v.fSexo&&d.sexo!==v.fSexo) return false;
    if(v.fEdad&&d.rango_edad!==v.fEdad) return false;
    if(v.fCivil&&d.estado_civil!==v.fCivil) return false;
    if(v.fDistrito&&d.distrito!==v.fDistrito) return false;
    if(v.fOcupacion&&d.ocupacion!==v.fOcupacion) return false;
    if(v.fRedLetra&&d.red_letra!==v.fRedLetra) return false;
    if(v.fGenero&&String(d.red_genero)!==v.fGenero) return false;
    if(v.fRed&&d.red!==v.fRed) return false;
    if(v.fCursos==="si"&&!(d.cursos_total>0)) return false;
    if(v.fCursos==="no"&&d.cursos_total>0) return false;
    if(v.fResets==="si"&&!(d.resets_total>0)) return false;
    if(v.fResets==="no"&&d.resets_total>0) return false;
    return true;
  });
}
function summarize(rows,key,order=null,limit=null){
  const m=new Map();
  rows.forEach(d=>{const k=String(d[key]??"Sin dato"); if(!m.has(k)) m.set(k,{name:k,n:0,c:0,r:0}); const x=m.get(k); x.n++; if(d.cursos_total>0)x.c++; if(d.resets_total>0)x.r++;});
  let a=[...m.values()];
  if(order) a.sort((x,y)=>{const ix=order.indexOf(x.name),iy=order.indexOf(y.name);return (ix<0?999:ix)-(iy<0?999:iy)||x.name.localeCompare(y.name,"es")});
  else a.sort((x,y)=>y.n-x.n||x.name.localeCompare(y.name,"es"));
  return limit?a.slice(0,limit):a;
}
function segTable(id,rows,first){
  $(id).innerHTML=`<thead><tr><th>${first}</th><th class="num">Personas</th><th class="num">% del total</th><th class="num">% en cursos</th><th class="num">% en Resets</th></tr></thead><tbody>`+
    rows.map(x=>`<tr><td>${esc(x.name)}</td><td class="num">${fmt(x.n)}</td><td class="num">${pctText(x.n,S.current.length)}</td><td class="num">${pctText(x.c,x.n)}</td><td class="num">${pctText(x.r,x.n)}</td></tr>`).join("")+"</tbody>";
}
function makeChart(id,type,labels,datasets,o={}){
  if(S.charts[id]) S.charts[id].destroy();
  if(typeof Chart==="undefined") return;
  S.charts[id]=new Chart($(id),{type,data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,indexAxis:o.horizontal?"y":"x",
    plugins:{legend:{display:datasets.length>1,position:"bottom"}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{beginAtZero:true,ticks:{autoSkip:false}}}}});
}
function renderDashboard(){
  const cur=S.current=filtered(); const n=cur.length;
  const ages=cur.filter(x=>Number.isFinite(x.edad)).map(x=>x.edad);
  const nc=cur.filter(x=>x.cursos_total>0).length, nr=cur.filter(x=>x.resets_total>0).length;
  $("kTotal").textContent=fmt(n);
  $("kEdad").textContent=ages.length?(ages.reduce((a,b)=>a+b,0)/ages.length).toLocaleString("es-PE",{maximumFractionDigits:1})+" años":"—";
  $("kCursos").textContent=pctText(nc,n); $("kCursosN").textContent=fmt(nc)+" personas con al menos un curso";
  $("kResets").textContent=pctText(nr,n); $("kResetsN").textContent=fmt(nr)+" personas con al menos un Reset";
  const civOrder=S.cat.estado_civil.map(x=>x.nombre);
  const s=summarize(cur,"sexo"), a=summarize(cur,"rango_edad",AGE_ORDER), c=summarize(cur,"estado_civil",civOrder),
        d=summarize(cur,"distrito",null,10), r=summarize(cur,"red",null,10), o=summarize(cur,"ocupacion");
  segTable("tSexo",s,"Sexo"); segTable("tEdad",a,"Rango de edad"); segTable("tCivil",c,"Estado civil");
  segTable("tDistrito",d,"Distrito"); segTable("tRed",r,"Líder"); segTable("tOcupacion",o,"Ocupación");
  makeChart("cEdad","bar",a.map(x=>x.name),[{label:"% en cursos",data:a.map(x=>pct(x.c,x.n)),backgroundColor:"#2864dc"},{label:"% en Resets",data:a.map(x=>pct(x.r,x.n)),backgroundColor:"#159b91"}]);
  makeChart("cDistrito","bar",d.map(x=>x.name),[{label:"Personas",data:d.map(x=>x.n),backgroundColor:"#5276b9"}],{horizontal:true});
  makeChart("cCivil","bar",c.map(x=>x.name),[{label:"Personas",data:c.map(x=>x.n),backgroundColor:"#8064c8"}],{horizontal:true});
  makeChart("cSexo","bar",s.map(x=>x.name),[{label:"% en cursos",data:s.map(x=>pct(x.c,x.n)),backgroundColor:"#2864dc"},{label:"% en Resets",data:s.map(x=>pct(x.r,x.n)),backgroundColor:"#159b91"}]);
}
function resetFilters(){ F.forEach(id=>$(id).value=""); renderDashboard(); }
function downloadCSV(){
  const H=["ID","Sexo","Edad","Rango de edad","Estado civil","Distrito","Ocupación","Red","Cursos","Resets"];
  const lines=[H.join(";"),...S.current.map(d=>[d.id,d.sexo,d.edad,d.rango_edad,d.estado_civil,d.distrito,d.ocupacion,d.red,d.cursos_total,d.resets_total]
    .map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";"))];
  const url=URL.createObjectURL(new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a"); a.href=url; a.download="participacion_filtrada.csv"; a.click(); URL.revokeObjectURL(url);
}

// =====================================================================
// PERSONAS
// =====================================================================
const nombreP = p => (p.nombres||p.apellidos) ? `${p.nombres||""} ${p.apellidos||""}`.trim() : `Registro #${p.id}`;
$("pBuscar").addEventListener("input",()=>{S.page=1;renderPersonas();});
$("pFiltroRed").addEventListener("change",()=>{S.page=1;renderPersonas();});
function renderPersonas(){
  const q=($("pBuscar").value||"").toLowerCase().trim(), fr=$("pFiltroRed").value;
  let rows=S.personas.filter(p=>(!fr||p.red_estado===fr) && (!q || [p.id,p.nombres,p.apellidos,p.numero_documento,p.ocupacion,p.distrito,p.red,p.correo].some(v=>String(v??"").toLowerCase().includes(q))));
  rows.sort((a,b)=>b.id-a.id);
  const per=50, pages=Math.max(1,Math.ceil(rows.length/per)); S.page=Math.min(S.page,pages);
  const slice=rows.slice((S.page-1)*per, S.page*per);
  const ed=can("editor");
  $("tPersonas").innerHTML=`<thead><tr><th>ID</th><th>Nombre</th><th>Documento</th><th>Sexo</th><th class="num">Edad</th><th>Distrito</th><th>Ocupación</th><th>Red</th><th class="num">Cursos</th><th class="num">Resets</th><th></th></tr></thead><tbody>`+
    slice.map(p=>`<tr><td>${p.id}</td><td>${esc(nombreP(p))}</td><td>${esc(p.numero_documento?p.tipo_documento+" "+p.numero_documento:"")}</td><td>${esc(p.sexo)}</td><td class="num">${p.edad??""}</td><td>${esc(p.distrito)}</td><td>${esc(p.ocupacion)}</td>
      <td>${p.red_estado==="por_revisar"?`<span class="pill warn" title="Código original: ${esc(p.red_codigo_original)}">Por revisar</span>`:esc(p.red)}</td>
      <td class="num">${p.cursos_total}</td><td class="num">${p.resets_total}</td>
      <td><div class="actions"><button class="sm" onclick="App.personaForm(${p.id})">${ed?"Editar":"Ver"}</button>${ed?`<button class="sm danger" onclick="App.papelera('persona',${p.id})">Eliminar</button>`:""}</div></td></tr>`).join("")+"</tbody>";
  $("pPager").innerHTML=`${fmt(rows.length)} personas · página ${S.page} de ${pages}
    <button class="sm" ${S.page<=1?"disabled":""} onclick="App.goPage(-1)">‹ Anterior</button><button class="sm" ${S.page>=pages?"disabled":""} onclick="App.goPage(1)">Siguiente ›</button>`;
}
function goPage(d){ S.page+=d; renderPersonas(); }

function liderOptions(sel, estado){
  let h=`<option value="sin_red" ${estado==="sin_red"?"selected":""}>[No tiene red]</option>`;
  if(estado==="por_revisar") h+=`<option value="por_revisar" selected>Por revisar (código inválido)</option>`;
  S.cat.red.forEach(r=>{
    const ls=S.cat.lider.filter(l=>l.red_id===r.id && l.activo);
    if(ls.length) h+=`<optgroup label="${esc(r.nombre)}">`+ls.map(l=>`<option value="${l.id}" ${l.id===sel?"selected":""}>${esc(l.codigo)} · ${l.genero===1?"Hombres":"Mujeres"}${l.nombre?" · "+esc(l.nombre):""}</option>`).join("")+"</optgroup>";
  });
  return h;
}
async function personaForm(id){
  const p = id ? S.personas.find(x=>x.id===id) : {red_estado:"sin_red", origen:"manual", cursos_historico:0, resets_historico:0};
  if(!p) return toast("Registro no encontrado", true);
  const ro = !can("editor"), dis = ro?"disabled":"";
  const manual = !id || p.origen==="manual";
  const html=`<div class="form-grid">
    ${id&&p.origen==="carga_inicial"?`<p class="note wide">Registro de la carga inicial: nombres, documento y fecha de nacimiento son opcionales hasta que los completes.</p>`:""}
    <div><label class="${manual?"req":""}" for="xNombres">Nombres</label><input id="xNombres" maxlength="80" value="${esc(p.nombres)}" ${dis}></div>
    <div><label class="${manual?"req":""}" for="xApellidos">Apellidos</label><input id="xApellidos" maxlength="80" value="${esc(p.apellidos)}" ${dis}></div>
    <div><label for="xTipoDoc">Tipo de documento</label><select id="xTipoDoc" ${dis}>${["","DNI","CE","PASAPORTE","OTRO"].map(t=>`<option ${t===(p.tipo_documento||"")?"selected":""} value="${t}">${t||"—"}</option>`).join("")}</select></div>
    <div><label for="xNumDoc">Número de documento</label><input id="xNumDoc" maxlength="15" value="${esc(p.numero_documento)}" ${dis}></div>
    <div><label for="xTel">Teléfono</label><input id="xTel" maxlength="20" value="${esc(p.telefono)}" placeholder="+51 999 999 999" ${dis}></div>
    <div><label for="xCorreo">Correo</label><input id="xCorreo" type="email" value="${esc(p.correo)}" ${dis}></div>
    <div><label for="xFnac">Fecha de nacimiento</label><input id="xFnac" type="date" max="${today()}" value="${esc(p.fecha_nacimiento)}" ${dis}></div>
    <div><label for="xEdad">Edad (solo si no hay fecha de nacimiento)</label><input id="xEdad" type="number" min="0" max="120" value="${p.edad_registrada??""}" ${dis}></div>
    <div><label class="req" for="xSexo">Sexo</label><select id="xSexo" ${dis}>${opts(S.cat.sexo,p.sexo_id,"Seleccione…")}</select></div>
    <div><label for="xCivil">Estado civil</label><select id="xCivil" ${dis}>${opts(S.cat.estado_civil,p.estado_civil_id,"—")}</select></div>
    <div><label for="xDistrito">Distrito</label><select id="xDistrito" ${dis}>${opts(S.cat.distrito,p.distrito_id,"—")}</select></div>
    <div><label for="xOcup">Ocupación</label><select id="xOcup" ${dis}>${opts(S.cat.ocupacion,p.ocupacion_id,"—")}</select>
      ${p.ocupacion_original&&p.ocupacion_original!==p.ocupacion?`<small class="note">Texto original: ${esc(p.ocupacion_original)}</small>`:""}</div>
    <div class="wide"><label for="xLider">Red / líder</label><select id="xLider" ${dis}>${liderOptions(p.lider_id,p.red_estado)}</select>
      ${p.red_estado==="por_revisar"?`<small class="note">Código original: <b>${esc(p.red_codigo_original)}</b>. Elige el líder correcto o «No tiene red».</small>`:""}</div>
    <div class="wide"><label for="xObs">Observaciones</label><textarea id="xObs" maxlength="1000" ${dis}>${esc(p.observaciones)}</textarea></div>
    <div class="form-sep">Participación histórica (carga inicial)</div>
    <div><label for="xHc">Cursos (histórico)</label><input id="xHc" type="number" min="0" max="10000" value="${p.cursos_historico||0}" ${dis}></div>
    <div><label for="xHr">Resets (histórico)</label><input id="xHr" type="number" min="0" max="10000" value="${p.resets_historico||0}" ${dis}></div>
    ${id?`<div class="form-sep">Asistencias registradas en el sistema</div><div class="wide" id="xAsis">Cargando…</div>`:`<p class="note wide">Guarda la persona para registrar sus asistencias a cursos y Resets.</p>`}
  </div>`;
  modal(id?`Persona #${id}`:"Nueva persona", html, {ok:"Guardar", hideOk:ro, onOk: ro?null:()=>savePersona(id, manual)});
  if(id) loadAsistenciasPersona(id);
}
async function savePersona(id, manual){
  const lid=$("xLider").value;
  const row={
    nombres:val("xNombres"), apellidos:val("xApellidos"), tipo_documento:val("xTipoDoc"),
    numero_documento:val("xNumDoc"), telefono:val("xTel"), correo:val("xCorreo"),
    fecha_nacimiento:val("xFnac"), edad_registrada:val("xEdad")!==null?Number(val("xEdad")):null,
    sexo_id:val("xSexo")?Number(val("xSexo")):null, estado_civil_id:val("xCivil")?Number(val("xCivil")):null,
    distrito_id:val("xDistrito")?Number(val("xDistrito")):null, ocupacion_id:val("xOcup")?Number(val("xOcup")):null,
    lider_id:/^\d+$/.test(lid)?Number(lid):null, red_estado:/^\d+$/.test(lid)?"asignada":lid, observaciones:val("xObs")
  };
  // validaciones
  if(manual && (!row.nombres||!row.apellidos)) fail("Nombres y apellidos son obligatorios.");
  if(!row.sexo_id) fail("Selecciona el sexo.");
  if(manual && !row.fecha_nacimiento && row.edad_registrada===null) fail("Indica la fecha de nacimiento o la edad.");
  if(!!row.tipo_documento !== !!row.numero_documento) fail("Indica tipo y número de documento juntos.");
  if(row.tipo_documento==="DNI" && !RE.dni.test(row.numero_documento)) fail("El DNI debe tener 8 dígitos.");
  if(row.numero_documento && !RE.doc.test(row.numero_documento)) fail("El documento debe tener entre 6 y 15 letras o números, sin espacios.");
  if(row.correo && !RE.correo.test(row.correo)) fail("El correo no es válido.");
  if(row.telefono && !RE.tel.test(row.telefono)) fail("El teléfono solo admite números, espacios y + al inicio.");
  if(row.fecha_nacimiento && (row.fecha_nacimiento>today()||row.fecha_nacimiento<"1900-01-01")) fail("La fecha de nacimiento no es válida.");
  if(row.edad_registrada!==null && (row.edad_registrada<0||row.edad_registrada>120||!Number.isInteger(row.edad_registrada))) fail("La edad debe ser un entero entre 0 y 120.");
  const hc=Number($("xHc").value||0), hr=Number($("xHr").value||0);
  if(!(Number.isInteger(hc)&&hc>=0&&Number.isInteger(hr)&&hr>=0)) fail("Los conteos históricos deben ser enteros ≥ 0.");
  if(row.numero_documento){
    const dup=S.personas.find(x=>x.id!==id && x.tipo_documento===row.tipo_documento && String(x.numero_documento).toUpperCase()===row.numero_documento.toUpperCase());
    if(dup) fail(`Ya existe una persona con ese documento (ID ${dup.id}).`);
  }
  let pid=id;
  if(id){ const {error}=await sb.from("persona").update(row).eq("id",id); if(error) throw error; }
  else { row.origen="manual"; const {data,error}=await sb.from("persona").insert(row).select("id").single(); if(error) throw error; pid=data.id; }
  const prev=id?S.personas.find(x=>x.id===id):null;
  if(!prev || prev.cursos_historico!==hc || prev.resets_historico!==hr){
    const {error}=await sb.from("participacion_historica").upsert({persona_id:pid,cursos:hc,resets:hr,fecha_corte:today(),fuente:id?"Ajuste manual":"Registro manual"},{onConflict:"persona_id"});
    if(error) throw error;
  }
  toast(id?"Persona actualizada":"Persona creada (ID "+pid+")");
  await refresh();
}
async function loadAsistenciasPersona(pid){
  const [c,r,cs,rs]=await Promise.all([
    sb.from("asistencia_curso").select("id,fecha_asistencia,curso:curso_id(id,nombre,eliminado_en)").eq("persona_id",pid).order("fecha_asistencia",{ascending:false}),
    sb.from("asistencia_reset").select("id,fecha_asistencia,reset:reset_id(id,nombre,fecha,eliminado_en)").eq("persona_id",pid).order("fecha_asistencia",{ascending:false}),
    fetchAll("v_curso","id,nombre","nombre"), fetchAll("v_reset","id,nombre,fecha","fecha")]);
  const box=$("xAsis"); if(!box) return;
  if(c.error||r.error) { box.textContent=errMsg(c.error||r.error); return; }
  const ed=can("editor");
  const list=(rows,kind)=>rows.length?`<table><tbody>${rows.map(a=>{const e=a[kind]; return `<tr><td>${esc(e?.nombre)}${e?.eliminado_en?' <span class="pill gray">en papelera</span>':""}</td><td>${fdate(a.fecha_asistencia)}</td><td>${ed?`<button type="button" class="sm danger" onclick="App.quitarAsis('${kind}',${a.id},${pid})">Quitar</button>`:""}</td></tr>`}).join("")}</tbody></table>`:'<p class="note">Sin registros.</p>';
  box.innerHTML=`<div class="grid2">
    <div><b>Cursos (${c.data.length})</b><div class="subtable">${list(c.data,"curso")}</div>
      ${ed?`<div class="inline" style="margin-top:8px"><select id="aCurso">${opts(cs,null,"Agregar curso…")}</select><input id="aCursoF" type="date" value="${today()}" max="${today()}"><button type="button" class="sm" onclick="App.addAsis('curso',${pid})">Agregar</button></div>`:""}</div>
    <div><b>Resets (${r.data.length})</b><div class="subtable">${list(r.data,"reset")}</div>
      ${ed?`<div class="inline" style="margin-top:8px"><select id="aReset">${opts(rs.map(x=>({id:x.id,nombre:x.nombre+" ("+fdate(x.fecha)+")"})),null,"Agregar Reset…")}</select><input id="aResetF" type="date" value="${today()}" max="${today()}"><button type="button" class="sm" onclick="App.addAsis('reset',${pid})">Agregar</button></div>`:""}</div>
  </div>`;
}
async function addAsis(kind, pid, eventoId, fecha){
  const evId = eventoId ?? Number(val(kind==="curso"?"aCurso":"aReset"));
  const f = fecha ?? (val(kind==="curso"?"aCursoF":"aResetF")||today());
  if(!evId) return toast("Selecciona un "+(kind==="curso"?"curso":"Reset"), true);
  if(f>today()) return toast("La fecha no puede ser futura", true);
  const {error}=await sb.from("asistencia_"+kind).insert({persona_id:pid,[kind+"_id"]:evId,fecha_asistencia:f});
  if(error) return toast(error.code==="23505"?"Esa persona ya tiene registrada esa asistencia.":errMsg(error), true);
  toast("Asistencia registrada");
  await loadPersonas();
  if($("xAsis")) loadAsistenciasPersona(pid);
  if($("evAsis")) loadAsistentesEvento(kind, evId);
}
async function quitarAsis(kind, asisId, pid, evId){
  if(!confirm("¿Quitar esta asistencia?")) return;
  const {error}=await sb.from("asistencia_"+kind).delete().eq("id",asisId);
  if(error) return toast(errMsg(error), true);
  toast("Asistencia eliminada"); await loadPersonas();
  if(pid && $("xAsis")) loadAsistenciasPersona(pid);
  if(evId && $("evAsis")) loadAsistentesEvento(kind, evId);
}

// =====================================================================
// CURSOS / RESETS
// =====================================================================
const EV = {curso:{tabla:"curso", vista:"v_curso", titulo:"curso", tbl:"tCursos"}, reset:{tabla:"reset", vista:"v_reset", titulo:"Reset", tbl:"tResets"}};
async function renderEventos(kind){
  const cfg=EV[kind];
  const {data,error}=await sb.from(cfg.vista).select("*").order(kind==="curso"?"fecha_inicio":"fecha",{ascending:false,nullsFirst:false});
  if(error) return toast(errMsg(error),true);
  S["ev_"+kind]=data; const ed=can("editor");
  $(cfg.tbl).innerHTML=`<thead><tr><th>Nombre</th>${kind==="curso"?"<th>Inicio</th><th>Fin</th>":"<th>Fecha</th><th>Lugar</th>"}<th class="num">Asistentes</th><th>Descripción</th><th></th></tr></thead><tbody>`+
    (data.length?data.map(e=>`<tr><td>${esc(e.nombre)}</td>${kind==="curso"?`<td>${fdate(e.fecha_inicio)}</td><td>${fdate(e.fecha_fin)}</td>`:`<td>${fdate(e.fecha)}</td><td>${esc(e.lugar)}</td>`}
      <td class="num">${e.asistentes}</td><td>${esc((e.descripcion||"").slice(0,60))}</td>
      <td><div class="actions"><button class="sm" onclick="App.asistentes('${kind}',${e.id})">Asistentes</button>${ed?`<button class="sm" onclick="App.eventoForm('${kind}',${e.id})">Editar</button><button class="sm danger" onclick="App.papelera('${kind}',${e.id})">Eliminar</button>`:""}</div></td></tr>`).join("")
    :`<tr><td colspan="7" class="note">Aún no hay ${kind==="curso"?"cursos":"Resets"} registrados.</td></tr>`)+"</tbody>";
}
function eventoForm(kind, id){
  const e = id ? (S["ev_"+kind]||[]).find(x=>x.id===id) : {};
  const html = kind==="curso" ? `<div class="form-grid">
      <div class="wide"><label class="req" for="eNombre">Nombre</label><input id="eNombre" maxlength="120" value="${esc(e.nombre)}"></div>
      <div><label for="eIni">Fecha de inicio</label><input id="eIni" type="date" value="${esc(e.fecha_inicio)}"></div>
      <div><label for="eFin">Fecha de fin</label><input id="eFin" type="date" value="${esc(e.fecha_fin)}"></div>
      <div class="wide"><label for="eDesc">Descripción</label><textarea id="eDesc" maxlength="1000">${esc(e.descripcion)}</textarea></div></div>`
    : `<div class="form-grid">
      <div class="wide"><label class="req" for="eNombre">Nombre</label><input id="eNombre" maxlength="120" value="${esc(e.nombre)}"></div>
      <div><label class="req" for="eFecha">Fecha</label><input id="eFecha" type="date" value="${esc(e.fecha)}"></div>
      <div><label for="eLugar">Lugar</label><input id="eLugar" maxlength="120" value="${esc(e.lugar)}"></div>
      <div class="wide"><label for="eDesc">Descripción</label><textarea id="eDesc" maxlength="1000">${esc(e.descripcion)}</textarea></div></div>`;
  modal(id?`Editar ${EV[kind].titulo}`:`Nuevo ${EV[kind].titulo}`, html, {onOk: async()=>{
    const row={nombre:val("eNombre"), descripcion:val("eDesc")};
    if(!row.nombre) fail("El nombre es obligatorio.");
    if(kind==="curso"){ row.fecha_inicio=val("eIni"); row.fecha_fin=val("eFin"); if(row.fecha_inicio&&row.fecha_fin&&row.fecha_fin<row.fecha_inicio) fail("La fecha de fin no puede ser anterior al inicio."); }
    else { row.fecha=val("eFecha"); row.lugar=val("eLugar"); if(!row.fecha) fail("La fecha es obligatoria."); }
    const q = id ? sb.from(kind).update(row).eq("id",id) : sb.from(kind).insert(row);
    const {error}=await q; if(error) throw error;
    toast("Guardado"); renderEventos(kind);
  }});
}
function asistentes(kind, id){
  const e=(S["ev_"+kind]||[]).find(x=>x.id===id); const ed=can("editor");
  modal(`Asistentes · ${e?.nombre||""}`, `
    ${ed?`<label for="evBuscar">Agregar persona (buscar por nombre, documento o ID)</label>
    <div class="inline"><input id="evBuscar" type="search" placeholder="Escribe al menos 2 caracteres…"><input id="evFecha" type="date" value="${(kind==="reset"&&e?.fecha&&e.fecha<=today())?e.fecha:today()}" max="${today()}"></div>
    <div id="evRes" class="results hidden"></div>`:""}
    <div id="evAsis" style="margin-top:12px">Cargando…</div>`, {hideOk:true});
  if(ed) $("evBuscar").addEventListener("input",()=>{
    const q=$("evBuscar").value.toLowerCase().trim(), box=$("evRes");
    if(q.length<2){box.classList.add("hidden");return;}
    const r=S.personas.filter(p=>[p.id,p.nombres,p.apellidos,p.numero_documento].some(v=>String(v??"").toLowerCase().includes(q))).slice(0,12);
    box.classList.remove("hidden");
    box.innerHTML=r.length?r.map(p=>`<div><span>#${p.id} · ${esc(nombreP(p))} ${p.numero_documento?"· "+esc(p.numero_documento):""} · ${esc(p.distrito)}</span><button type="button" class="sm" onclick="App.addAsis('${kind}',${p.id},${id},document.getElementById('evFecha').value)">Agregar</button></div>`).join(""):"<div>Sin resultados</div>";
  });
  loadAsistentesEvento(kind,id);
}
async function loadAsistentesEvento(kind,id){
  const {data,error}=await sb.from("asistencia_"+kind).select("id,fecha_asistencia,persona_id").eq(kind+"_id",id).order("fecha_asistencia",{ascending:false});
  const box=$("evAsis"); if(!box) return;
  if(error) return box.textContent=errMsg(error);
  const ed=can("editor");
  box.innerHTML=`<b>${data.length} asistente(s)</b><div class="subtable"><table><tbody>${data.map(a=>{const p=S.personas.find(x=>x.id===a.persona_id)||{id:a.persona_id};
    return `<tr><td>#${a.persona_id}</td><td>${esc(nombreP(p))}</td><td>${fdate(a.fecha_asistencia)}</td><td>${ed?`<button type="button" class="sm danger" onclick="App.quitarAsis('${kind}',${a.id},null,${id})">Quitar</button>`:""}</td></tr>`}).join("")||'<tr><td class="note">Sin asistentes.</td></tr>'}</tbody></table></div>`;
  renderEventos(kind);
}

// =====================================================================
// REDES Y LÍDERES
// =====================================================================
function renderRedes(){
  const ed=can("editor"), ad=can("admin");
  $("tRedes").innerHTML=`<thead><tr><th>Letra</th><th>Nombre</th><th class="num">Líderes</th><th class="num">Personas</th><th></th></tr></thead><tbody>`+
    S.cat.red.map(r=>{const ls=S.cat.lider.filter(l=>l.red_id===r.id); return `<tr><td><b>${esc(r.letra)}</b></td><td>${esc(r.nombre)}</td><td class="num">${ls.length}</td><td class="num">${fmt(ls.reduce((a,l)=>a+l.personas,0))}</td>
      <td><div class="actions">${ed?`<button class="sm" onclick="App.redForm(${r.id})">Editar</button>`:""}${ad?`<button class="sm danger" onclick="App.borrarCat('red',${r.id})">Eliminar</button>`:""}</div></td></tr>`}).join("")+"</tbody>";
  const revisar=S.personas.filter(p=>p.red_estado==="por_revisar").length;
  $("tLideres").innerHTML=`<thead><tr><th>Código</th><th>Red</th><th>Red de</th><th>Nombre</th><th>Teléfono</th><th class="num">Personas</th><th></th></tr></thead><tbody>`+
    S.cat.lider.map(l=>`<tr><td><b>${esc(l.codigo)}</b>${l.activo?"":' <span class="pill gray">inactivo</span>'}</td><td>${esc(l.red_nombre)}</td><td>${l.genero_nombre}</td><td>${esc(l.nombre)}</td><td>${esc(l.telefono)}</td><td class="num">${l.personas}</td>
      <td><div class="actions">${ed?`<button class="sm" onclick="App.liderForm(${l.id})">Editar</button><button class="sm danger" onclick="App.papelera('lider',${l.id})">Eliminar</button>`:""}</div></td></tr>`).join("")+
    (revisar?`<tr><td colspan="7"><span class="pill warn">${revisar} persona(s) con red por revisar</span> <button class="sm" onclick="App.verPorRevisar()">Ver y corregir</button></td></tr>`:"")+"</tbody>";
}
function verPorRevisar(){ $("pFiltroRed").value="por_revisar"; $("pBuscar").value=""; showTab("personas"); }
function redForm(id){
  const r=id?S.cat.red.find(x=>x.id===id):{};
  modal(id?"Editar red":"Nueva red",`<div class="form-grid">
    <div><label class="req" for="rLetra">Letra</label><input id="rLetra" maxlength="1" value="${esc(r.letra)}" ${id?"disabled":""} style="text-transform:uppercase"></div>
    <div><label class="req" for="rNombre">Nombre</label><input id="rNombre" maxlength="80" value="${esc(r.nombre)}"></div>
    <div class="wide"><label for="rDesc">Descripción</label><textarea id="rDesc">${esc(r.descripcion)}</textarea></div></div>
    ${id?'<p class="note">La letra no se puede cambiar porque forma parte de los códigos de los líderes.</p>':""}`,{onOk:async()=>{
    const row={nombre:val("rNombre"),descripcion:val("rDesc")};
    if(!row.nombre) fail("El nombre es obligatorio.");
    if(!id){ row.letra=(val("rLetra")||"").toUpperCase(); if(!/^[A-Z]$/.test(row.letra)) fail("La letra debe ser una sola letra A-Z."); }
    const {error}=await (id?sb.from("red").update(row).eq("id",id):sb.from("red").insert(row)); if(error) throw error;
    toast("Red guardada"); await refresh();
  }});
}
function liderForm(id){
  const l=id?S.cat.lider.find(x=>x.id===id):{genero:2,activo:true};
  modal(id?`Editar líder ${l.codigo}`:"Nuevo líder",`<div class="form-grid">
    <div><label class="req" for="lRed">Red</label><select id="lRed">${opts(S.cat.red,l.red_id,"Seleccione…")}</select></div>
    <div><label class="req" for="lGen">Red de</label><select id="lGen"><option value="1" ${l.genero===1?"selected":""}>Hombres (1)</option><option value="2" ${l.genero===2?"selected":""}>Mujeres (2)</option></select></div>
    <div><label class="req" for="lCod">Código del líder</label><input id="lCod" maxlength="4" value="${esc(l.codigo_lider)}" style="text-transform:uppercase" placeholder="Ej.: 1, A, S"></div>
    <div><label>Código completo</label><input id="lFull" disabled></div>
    <div><label for="lNom">Nombre del líder</label><input id="lNom" maxlength="120" value="${esc(l.nombre)}"></div>
    <div><label for="lTel">Teléfono</label><input id="lTel" maxlength="20" value="${esc(l.telefono)}"></div>
    <div><label for="lAct">Estado</label><select id="lAct"><option value="1" ${l.activo?"selected":""}>Activo</option><option value="0" ${!l.activo?"selected":""}>Inactivo</option></select></div></div>
    ${id&&l.personas?`<p class="note">Cambiar la red, el género o el código actualizará el código de las ${l.personas} persona(s) asignadas.</p>`:""}`,{onOk:async()=>{
    const row={red_id:Number(val("lRed")),genero:Number(val("lGen")),codigo_lider:(val("lCod")||"").toUpperCase(),nombre:val("lNom"),telefono:val("lTel"),activo:val("lAct")==="1"};
    if(!row.red_id) fail("Selecciona la red.");
    if(!/^[A-Z0-9]{1,4}$/.test(row.codigo_lider)) fail("El código del líder debe tener de 1 a 4 letras o números.");
    if(row.telefono && !RE.tel.test(row.telefono)) fail("El teléfono no es válido.");
    const {error}=await (id?sb.from("lider").update(row).eq("id",id):sb.from("lider").insert(row)); if(error) throw error;
    toast("Líder guardado"); await refresh();
  }});
  const upd=()=>{const r=S.cat.red.find(x=>String(x.id)===$("lRed").value); $("lFull").value=(r?r.letra:"?")+$("lGen").value+($("lCod").value||"").toUpperCase();};
  ["lRed","lGen","lCod"].forEach(i=>$(i).addEventListener("input",upd)); upd();
}

// =====================================================================
// CATÁLOGOS
// =====================================================================
const CATF = {ocupacion:"ocupacion_id", distrito:"distrito_id", estado_civil:"estado_civil_id", sexo:"sexo_id", red:null};
$("catSel").addEventListener("change",renderCatalogo); $("catBuscar").addEventListener("input",renderCatalogo);
function renderCatalogo(){
  const t=$("catSel").value, q=($("catBuscar").value||"").toLowerCase(), f=CATF[t];
  const cnt={}; S.personas.forEach(p=>cnt[p[f]]=(cnt[p[f]]||0)+1);
  const rows=S.cat[t].filter(x=>!q||x.nombre.toLowerCase().includes(q));
  const ed=can("editor"), ad=can("admin");
  $("tCatalogo").innerHTML=`<thead><tr><th>ID</th><th>Nombre</th>${t==="distrito"?"<th>Provincia</th>":""}<th class="num">Personas</th><th></th></tr></thead><tbody>`+
    rows.map(x=>`<tr><td>${x.id}</td><td>${esc(x.nombre)}</td>${t==="distrito"?`<td>${esc(x.provincia)}</td>`:""}<td class="num">${cnt[x.id]||0}</td>
      <td><div class="actions">${ed?`<button class="sm" onclick="App.catForm(${x.id})">Editar</button>`:""}${ed&&t==="ocupacion"?`<button class="sm" onclick="App.fusionar(${x.id})">Fusionar</button>`:""}${ad?`<button class="sm danger" onclick="App.borrarCat('${t}',${x.id})">Eliminar</button>`:""}</div></td></tr>`).join("")+"</tbody>";
}
function catForm(id){
  const t=$("catSel").value, x=id?S.cat[t].find(c=>c.id===id):{};
  modal(id?"Editar valor":"Agregar valor",`<div class="form-grid"><div class="wide"><label class="req" for="cNom">Nombre</label><input id="cNom" maxlength="120" value="${esc(x.nombre)}"></div>
    ${t==="distrito"?`<div><label for="cProv">Provincia</label><input id="cProv" maxlength="60" value="${esc(x.provincia||"LIMA")}"></div>`:""}
    ${t==="estado_civil"?`<div><label for="cOrd">Orden</label><input id="cOrd" type="number" min="1" max="99" value="${x.orden||99}"></div>`:""}</div>`,{onOk:async()=>{
    const row={nombre:val("cNom")}; if(!row.nombre) fail("El nombre es obligatorio.");
    if(t==="distrito"){ row.nombre=row.nombre.toUpperCase(); row.provincia=(val("cProv")||"LIMA").toUpperCase(); }
    if(t==="estado_civil") row.orden=Number(val("cOrd")||99);
    if(S.cat[t].some(c=>c.id!==id && c.nombre.toLowerCase()===row.nombre.toLowerCase())) fail("Ese valor ya existe.");
    const {error}=await (id?sb.from(t).update(row).eq("id",id):sb.from(t).insert(row)); if(error) throw error;
    toast("Catálogo actualizado"); await refresh();
  }});
}
function fusionar(id){
  const x=S.cat.ocupacion.find(c=>c.id===id), n=S.personas.filter(p=>p.ocupacion_id===id).length;
  modal(`Fusionar «${x.nombre}»`,`<p>Las <b>${n}</b> persona(s) con esta ocupación pasarán a la ocupación elegida.${can("admin")?" Luego se eliminará «"+esc(x.nombre)+"».":""}</p>
    <label for="fDest">Ocupación destino</label><select id="fDest">${opts(S.cat.ocupacion.filter(c=>c.id!==id),null,"Seleccione…")}</select>`,{ok:"Fusionar",onOk:async()=>{
    const dest=Number(val("fDest")); if(!dest) fail("Elige la ocupación destino.");
    const {error}=await sb.from("persona").update({ocupacion_id:dest}).eq("ocupacion_id",id); if(error) throw error;
    if(can("admin")){ const r=await sb.from("ocupacion").delete().eq("id",id); if(r.error) toast("Se movieron las personas, pero no se pudo eliminar el valor: "+errMsg(r.error),true); }
    toast("Ocupaciones fusionadas"); await refresh();
  }});
}
async function borrarCat(t,id){
  const nombre=(S.cat[t].find(x=>x.id===id)||{}).nombre||"";
  if(!await confirmar("Eliminar valor",`¿Eliminar «${esc(nombre)}» definitivamente? Solo es posible si no está en uso.`,"Eliminar")) return;
  const {error}=await sb.from(t).delete().eq("id",id);
  if(error) return toast(error.code==="23503"?"No se puede eliminar: hay registros que lo usan.":errMsg(error), true);
  toast("Eliminado"); await refresh();
}

// =====================================================================
// PAPELERA (borrado lógico)
// =====================================================================
const PAP = {persona:"la persona", curso:"el curso", reset:"el Reset", lider:"el líder"};
async function papelera(t,id){
  const src={persona:S.personas,lider:S.cat.lider,curso:S.ev_curso||[],reset:S.ev_reset||[]}[t];
  const x=src.find(r=>r.id===id)||{id}; const nombre=t==="persona"?nombreP(x):t==="lider"?x.codigo:x.nombre;
  if(!await confirmar("Enviar a la papelera",`¿Enviar ${PAP[t]} «${esc(nombre)}» a la papelera? Dejará de aparecer en el dashboard, pero podrá restaurarse.`,"Enviar a papelera")) return;
  const {error}=await sb.from(t).update({eliminado_en:new Date().toISOString()}).eq("id",id);
  if(error) return toast(errMsg(error),true);
  toast("Enviado a la papelera"); await refresh();
}
async function renderPapelera(){
  const ad=can("admin");
  const defs=[["persona","tpPersona","id,nombres,apellidos,numero_documento,eliminado_en",p=>`#${p.id} ${esc(nombreP(p))}`],
    ["lider","tpLider","id,codigo,nombre,eliminado_en",l=>`${esc(l.codigo)} ${esc(l.nombre||"")}`],
    ["curso","tpCurso","id,nombre,eliminado_en",c=>esc(c.nombre)],["reset","tpReset","id,nombre,fecha,eliminado_en",r=>`${esc(r.nombre)} (${fdate(r.fecha)})`]];
  for(const [t,tbl,sel,label] of defs){
    const {data,error}=await sb.from(t).select(sel).not("eliminado_en","is",null).order("eliminado_en",{ascending:false});
    if(error){ $(tbl).innerHTML=`<tr><td>${esc(errMsg(error))}</td></tr>`; continue; }
    $(tbl).innerHTML=`<thead><tr><th>Registro</th><th>Eliminado</th><th></th></tr></thead><tbody>`+(data.length?data.map(x=>`<tr><td>${label(x)}</td><td>${new Date(x.eliminado_en).toLocaleString("es-PE")}</td>
      <td><div class="actions"><button class="sm" onclick="App.restaurar('${t}',${x.id})">Restaurar</button>${ad?`<button class="sm danger" onclick="App.borrarDef('${t}',${x.id})">Borrar definitivamente</button>`:""}</div></td></tr>`).join(""):'<tr><td class="note" colspan="3">Vacía</td></tr>')+"</tbody>";
  }
}
async function restaurar(t,id){
  const {error}=await sb.from(t).update({eliminado_en:null}).eq("id",id);
  if(error) return toast(errMsg(error),true);
  toast("Restaurado"); await refresh();
}
async function borrarDef(t,id){
  const extra = t==="persona"?" Se borrarán también sus asistencias e histórico.":t==="curso"||t==="reset"?" Se borrarán también sus asistencias.":"";
  if(!await confirmar("Borrado definitivo",`Esta acción <b>no se puede deshacer</b>.${extra} ¿Continuar?`,"Borrar definitivamente")) return;
  const {error}=await sb.from(t).delete().eq("id",id);
  if(error) return toast(error.code==="23503"?"No se puede borrar: otros registros dependen de él.":errMsg(error),true);
  toast("Borrado definitivamente"); await refresh();
}

// =====================================================================
// USUARIOS (admin)
// =====================================================================
async function renderUsuarios(){
  const {data,error}=await sb.from("perfil").select("*").order("creado_en");
  if(error) return toast(errMsg(error),true);
  $("tUsuarios").innerHTML=`<thead><tr><th>Correo</th><th>Nombre</th><th>Rol</th><th>Activo</th><th>Registrado</th></tr></thead><tbody>`+
    data.map(u=>`<tr><td>${esc(u.correo)}${u.user_id===S.perfil.user_id?' <span class="pill">tú</span>':""}</td><td>${esc(u.nombre)}</td>
      <td><select onchange="App.setUsuario('${u.user_id}',{rol:this.value})">${Object.keys(ROL_TXT).map(r=>`<option value="${r}" ${r===u.rol?"selected":""}>${ROL_TXT[r]}</option>`).join("")}</select></td>
      <td><input type="checkbox" ${u.activo?"checked":""} onchange="App.setUsuario('${u.user_id}',{activo:this.checked})" style="width:auto"></td>
      <td>${new Date(u.creado_en).toLocaleDateString("es-PE")}</td></tr>`).join("")+"</tbody>";
}
async function setUsuario(uid,patch){
  const {error}=await sb.from("perfil").update(patch).eq("user_id",uid);
  if(error) toast(/administrador/.test(error.message)?error.message:errMsg(error),true); else toast("Usuario actualizado");
  renderUsuarios();
}

// API pública para los onclick
window.App = {resetFilters, downloadCSV, personaForm, goPage, addAsis, quitarAsis, eventoForm, asistentes, redForm, liderForm,
  verPorRevisar, catForm, fusionar, borrarCat, papelera, restaurar, borrarDef, setUsuario};

boot();
})();
