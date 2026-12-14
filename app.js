// Fiets Inruil Calculator – app.js (remtype uit data.json + bestaande fixes)
const LIC_STORAGE_KEY = 'fsid_license_v1';
const DATA_SOURCE = '/data.json';
const fmtEUR = (v) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(v);

async function fetchJSON(url) {
  const resp = await fetch(url, { cache: 'no-cache' });
  if (!resp.ok) throw new Error('Laden mislukt: ' + url);
  return await resp.json();
}

// v9.6 - helper: toon/verberg Km-stand in offerte op basis van type
function setOfferKmVisibility(isElectricType, km) {
  try {
    const offerKmEl = document.getElementById('offerKm');
    if (!offerKmEl) return;
    const offerKmLabelEl = offerKmEl.previousElementSibling; // Km-stand:
    if (isElectricType) {
      offerKmEl.style.display = '';
      if (offerKmLabelEl) offerKmLabelEl.style.display = '';
      if (km != null && !Number.isNaN(km)) {
        try { offerKmEl.textContent = Number(km).toLocaleString('nl-NL') + ' km'; }
        catch { offerKmEl.textContent = String(km); }
      }
    } else {
      offerKmEl.textContent = '';
      offerKmEl.style.display = 'none';
      if (offerKmLabelEl) offerKmLabelEl.style.display = 'none';
    }
  } catch (e) { /* noop */ }
}

function getKmStandFactor(km, factors) {
  if (typeof km !== 'number' || isNaN(km) || km < 0) return 1.0;
  for (const band of (factors ?? [])) {
    if (band.max_km === null) return band.factor; // bovenste catch-all
    if (km <= band.max_km) return band.factor;
  }
  return 1.0;
}

// ----------------- Licentie -----------------
// Private server integration. Deploy only after migration and server availability.
const PRIVATE_LICENSE_API='https://beheer.fietsserviceid.nl/api/license/';
const DEVICE_KEY='fietsserviceid_device_v1', TRIAL_TERMS='fsi-annual-99-ex-vat-manual-renewal-v1';
let verifiedLicense=null, trialCandidate=null, conversionBusy=false;
function deviceId(){let value=localStorage.getItem(DEVICE_KEY);if(!value){value=crypto.randomUUID();localStorage.setItem(DEVICE_KEY,value)}return value}
function readLocalLicense(){try{const x=JSON.parse(localStorage.getItem(LIC_STORAGE_KEY)||'null');return typeof x?.code==='string'&&x.code.trim()?x:null}catch{return null}}
function dutchDay(value=new Date()){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day}
function validDateOnly(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value}
function getLocalLicense(){return verifiedLicense&&verifiedLicense.serverExpiryDate>=dutchDay()?verifiedLicense:null}
function displayLicenseExpiry(lic){return lic.serverExpiryDate.split('-').reverse().join('-')}
async function privateLicenseCall(path,code,extra={}){
 const response=await fetch(PRIVATE_LICENSE_API+path,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,device:deviceId(),...extra}),signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Licentieserver kon het verzoek niet bevestigen');
 return response.json();
}
function updateTrialUI(){
 const active=document.getElementById('trialPanel'),expired=document.getElementById('expiredTrialPanel');
 if(!active||!expired)return;
 active.hidden=!(getLocalLicense()?.kind==='trial');expired.hidden=!(trialCandidate&&!getLocalLicense());
 if(!active.hidden)document.getElementById('trialExpiry').textContent=displayLicenseExpiry(getLocalLicense());
}
function openLicenseGate(message){const gate=document.getElementById('licenseGate');gate.hidden=false;gate.style.display='';document.getElementById('licMsg').textContent=message;updateTrialUI()}
async function verifyPrivateLicense(code){
 verifiedLicense=null;trialCandidate=null;
 const result=await privateLicenseCall('check',code);
 if(result.valid===true&&validDateOnly(result.expires)&&result.expires>=dutchDay()&&['annual','trial'].includes(result.kind)){
  verifiedLicense={code,serverExpiryDate:result.expires,dealerName:String(result.dealer||''),kind:result.kind};
  localStorage.setItem(LIC_STORAGE_KEY,JSON.stringify({code}));
  if(result.kind==='trial')trialCandidate=code;
  updateTrialUI();return true;
 }
 if(result.trial_convertible===true&&result.kind==='trial'&&validDateOnly(result.expires)){trialCandidate=code;localStorage.setItem(LIC_STORAGE_KEY,JSON.stringify({code}))}
 updateTrialUI();return false;
}
async function revalidateLocalLicenseAgainstServer(){const lic=readLocalLicense();if(!lic)return false;try{return await verifyPrivateLicense(lic.code)}catch{verifiedLicense=null;trialCandidate=null;updateTrialUI();return false}}
async function activateLicenseFromInput(){
 const input=document.getElementById('licCodeInput'),msg=document.getElementById('licMsg');
 msg.textContent='Bezig met valideren…';
 try{const code=input.value.trim();if(!code)throw Error('Geen code ingevuld');
  if(!await verifyPrivateLicense(code))throw Error(trialCandidate?'Uw proeflicentie is verlopen. U kunt deze hieronder omzetten.':'Code ongeldig, verlopen of geblokkeerd');
  msg.textContent='Licentie actief tot '+displayLicenseExpiry(getLocalLicense());closeLicenseGate();recalc();
 }catch(e){openLicenseGate(e.message||'Activatie mislukt')}
}
async function convertTrial(){
 if(conversionBusy||!trialCandidate)return;
 const code=trialCandidate;
 if(!confirm('Jaarlicentie aanvragen en activeren voor € 99 exclusief btw? De licentie loopt één jaar, na de resterende proefdagen. Bij een verlopen proefperiode start het jaar vandaag. Dezelfde installatiecode blijft geldig. Fiets Service ID ontvangt uw bevestiging voor handmatige facturatie. Er is geen automatische verlenging.'))return;
 conversionBusy=true;const buttons=[document.getElementById('convertTrialBtn'),document.getElementById('convertExpiredTrialBtn')];buttons.forEach(b=>b.disabled=true);
 const status=document.getElementById('trialStatus'),expiredStatus=document.getElementById('expiredTrialStatus');
 try{
  const result=await privateLicenseCall('convert-trial',code,{accept:true,price_cents:9900,terms:TRIAL_TERMS});
  if(result.ok!==true||result.kind!=='annual'||!validDateOnly(result.expires))throw Error('Omzetting niet bevestigd');
  if(!await verifyPrivateLicense(code))throw Error('Omzetting ontvangen; hercontrole van de licentie nog niet bevestigd');
  closeLicenseGate();recalc();
  document.getElementById('annualConfirmation').textContent='Uw jaarlicentie is actief tot '+displayLicenseExpiry(getLocalLicense())+'. De installatiecode is ongewijzigd. Fiets Service ID heeft uw bevestiging ontvangen.';
 }catch(e){const text='Omzetting kon niet volledig worden bevestigd. Probeer opnieuw of neem contact op via info@fietsserviceid.nl. U wordt niet dubbel geregistreerd.';status.textContent=text;expiredStatus.textContent=text}
 finally{conversionBusy=false;buttons.forEach(b=>b.disabled=false)}
}
async function pasteFromClipboard() {
  const input = document.getElementById('licCodeInput');
  const msg = document.getElementById('licMsg');
  try {
    const text = await navigator.clipboard.readText();
    input.value = (text ?? '').trim();
    msg.textContent = 'Code geplakt';
  } catch {
    msg.textContent = 'Plakken wordt door de browser geblokkeerd. Plak handmatig (lang indrukken) of typ de code.';
  }
}

// Show release notes once after license access.
const RELEASE_NOTES_KEY = 'fietsserviceid_release_seen_11_2';
let releaseNotesSeenThisSession = false;
function showReleaseNotes(force = false) {
  const gate = document.getElementById('licenseGate');
  const dialog = document.getElementById('whatsNewDialog');
  const reopen = document.getElementById('whatsNewReopen');
  if (!gate?.hidden || !getLocalLicense() || !dialog || typeof dialog.showModal !== 'function') return false;
  if (!dialog.dataset.bound) {
    dialog.dataset.bound = '1';
    dialog.addEventListener('close', () => {
      releaseNotesSeenThisSession = true;
      try { localStorage.setItem(RELEASE_NOTES_KEY, '1'); } catch {}
    });
    if (reopen) reopen.addEventListener('click', () => showReleaseNotes(true));
  }
  if (reopen) reopen.hidden = false;
  let seen = releaseNotesSeenThisSession;
  try { seen = seen || localStorage.getItem(RELEASE_NOTES_KEY) === '1'; } catch {}
  if ((!force && seen) || dialog.open) return false;
  try { dialog.showModal(); return true; } catch { return false; }
}

// Central public notifications. Keep the existing 11.0 welcome popup separate.
let centralNotice=null, centralNoticeLoad=null;
const seenCentralNotices=new Set();
function validCentralNotice(n){
  return n && typeof n.id==='string' && /^[a-zA-Z0-9-]{8,80}$/.test(n.id) &&
    typeof n.title==='string' && n.title.trim().length>0 && n.title.length<=160 &&
    typeof n.body==='string' && n.body.trim().length>0 && n.body.length<=4000;
}
function centralNoticeSeen(id){
  if(seenCentralNotices.has(id))return true;
  try{return localStorage.getItem('fietsserviceid_notice_seen_'+id)==='1'}catch{return false}
}
function showCentralNotice(force=false){
  const gate=document.getElementById('licenseGate'), dialog=document.getElementById('centralNoticeDialog');
  const welcome=document.getElementById('whatsNewDialog'), reopen=document.getElementById('centralNoticeReopen');
  if(!gate?.hidden||!getLocalLicense()||!centralNotice||!dialog||typeof dialog.showModal!=='function')return false;
  if(reopen)reopen.hidden=false;
  if(!dialog.dataset.bound){
    dialog.dataset.bound='1';
    dialog.addEventListener('close',()=>{
      const id=dialog.dataset.noticeId;
      if(id){seenCentralNotices.add(id);try{localStorage.setItem('fietsserviceid_notice_seen_'+id,'1')}catch{}}
    });
    welcome?.addEventListener('close',()=>showCentralNotice());
    reopen?.addEventListener('click',()=>showCentralNotice(true));
  }
  if(welcome?.open||dialog.open||(!force&&centralNoticeSeen(centralNotice.id)))return false;
  document.getElementById('centralNoticeTitle').textContent=centralNotice.title;
  document.getElementById('centralNoticeBody').textContent=centralNotice.body;
  dialog.dataset.noticeId=centralNotice.id;
  try{dialog.showModal();return true}catch{return false}
}
async function loadCentralNotice(){
  if(!centralNoticeLoad){
    centralNoticeLoad=(async()=>{
      try{
        const r=await fetch('/notices.json',{cache:'no-store'});
        if(!r.ok)return;
        const j=await r.json();
        if(j.schema!=='fiets-service-id-meldingen-v1'||!Array.isArray(j.notices))return;
        const last=j.notices.at(-1);
        if(validCentralNotice(last))centralNotice=last;
      }catch{}
    })();
  }
  await centralNoticeLoad;
  showCentralNotice();
}

function closeLicenseGate() {
  const gateEl = document.getElementById('licenseGate');
  const banner = document.getElementById('licenseBanner');
  const footer = document.getElementById('licenseFooter');
  if (gateEl) { gateEl.hidden = true; gateEl.style.display = 'none'; }
  if (banner) banner.style.display = 'none';
  if (footer) footer.textContent = '';
  updateTrialUI();
  showReleaseNotes();
  void loadCentralNotice();
  const feedbackButton=document.getElementById('feedbackOpen');if(feedbackButton)feedbackButton.hidden=false;
}

// -------------------------------------------------
let DATA = null;
function populateSelect(sel, items) {
  sel.innerHTML = '';
  items.forEach((v) => {
    const opt = document.createElement('option');
    if (typeof v === 'string') { opt.value = v; opt.textContent = v; }
    else { opt.value = v.value; opt.textContent = v.label ?? v.value; }
    sel.appendChild(opt);
  });
}

function effectiveHasAccu(typeObj, override) {
  if (override === 'ja') return true;
  if (override === 'nee') return false;
  return !!(typeObj?.has_accu_default);
}

function isRemtypeApplicable(typeName, cfg) {
  if (!cfg) return false;
  const list = Array.isArray(cfg.applicable_types) ? cfg.applicable_types : [];
  const t = (typeName || '').toLowerCase();
  return list.some((x) => (x || '').toString().toLowerCase() === t);
}

function getRemtypeFactor(typeName, brakeSel, cfg) {
  if (!cfg || !cfg.factors) return 1.0;
  if (!isRemtypeApplicable(typeName, cfg)) return 1.0;
  const v = (brakeSel?.value || '').toLowerCase();
  const factors = cfg.factors;
  const keys = Object.keys(factors);
  if (!v) return 1.0;
  const foundKey = keys.find((k) => k.toLowerCase() === v);
  return foundKey ? Number(factors[foundKey] ?? 1.0) : 1.0;
}

// Expected per-bike margin VAT reserve; not a tax return under the globalisation method.
function calculateTradeIn(sale, repair, reserve, battery, margin, vatMode='margin', manualVat=0) {
  const values=[sale,repair,reserve,battery,margin,manualVat];
  if(values.some(v=>!Number.isFinite(v)||v<0)||margin>90||!['margin','manual'].includes(vatMode))throw Error('Ongeldige kosten of btw-instelling');
  const cents=v=>Math.round(v*100);
  const S=cents(sale), C=cents(repair)+cents(reserve)+cents(battery);
  const target=cents(Math.round(sale*margin/100));
  const vatAt=bid=>vatMode==='margin'?Math.round(Math.max(0,S-bid)*21/121):cents(manualVat);
  // S - bid - VAT - costs >= target. With margin VAT the minimum gross spread
  // is 121% of costs + target. Round down to the existing €25 quote increment.
  const ceiling=vatMode==='margin'?S-Math.ceil((C+target)*121/100):S-C-target-cents(manualVat);
  let bid=Math.max(0,Math.floor(ceiling/2500)*2500);
  // Account for cent rounding at the boundary without exceeding the target budget.
  while(bid>0&&S-bid-vatAt(bid)-C<target)bid-=2500;
  const vat=vatAt(bid), contribution=S-bid-vat-C;
  return {value:bid/100,vat:vat/100,profit:contribution/100,target:target/100,costs:C/100,shortfall:contribution<target};
}
function syncVatMode(){
  const manual=document.getElementById('vatMode').value==='manual';
  document.getElementById('manualVatWrap').hidden=!manual;
  document.getElementById('taxInput').disabled=!manual;
}
function recalc() {
  const el=id=>document.getElementById(id);
  const write=(id,v)=>{if(el(id))el(id).textContent=v;};
  if (!DATA || !getLocalLicense() || !el('licenseGate').hidden) return false;
  const number=(id, fallback, min=0,max=1000000,integer=false)=>{
    const x=el(id), raw=x.value.trim();
    const v=raw===''?fallback:Number(raw);
    if(x.validity.badInput || !Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))throw Error('Controleer '+x.closest('label').textContent.trim());
    return v;
  };
  try {
    const typeName=el('typeSelect').value, type=DATA.types.find(t=>t.type===typeName);
    if(!type)throw Error('Kies een fietstype');
    const brand=el('brandSelect').value, cfg=DATA.valuation;
    const electric=typeName==='Bakfiets'?el('hasAccuSelect').value!=='nee':(type.has_accu_default||el('hasAccuSelect').value==='ja');
    const age=number('ageInput',NaN,0,15,true);
    const price=number('priceInput',type.ref_price,0.01);
    const km=electric?number('kmStandInput',0,0,1000000,true):0;
    const curve=cfg.curves[electric?(typeName==='Bakfiets'||typeName==='Speedpedelec'?typeName:'Ebike'):(['Racefiets','ATB','Gravelfiets','Hybride'].includes(typeName)?'sport':'Stadsfiets')];
    const af=curve[age], cf=cfg.condition[el('stateSelect').value];
    const bf=DATA.brands[typeName]?.[brand]??1;
    const risk=cfg.brand_risk?.[typeName]?.[brand]??1;
    const kf=electric?Math.max(.7,1-Math.max(0,km-5000)*.00001):1;
    const rf=getRemtypeFactor(typeName,el('brakeTypeSelect'),DATA.remtype);
    const bc=electric?number('batteryCostInput',cfg.battery[el('hasAccuSelect').value==='nee'?'Defect/Geen accu':el('accuStateSelect').value]??150):0;
    const repair=number('repairInput',0), reserve=number('reserveInput',0), margin=number('marginInput',20,0,90);
    const vatMode=el('vatMode').value;
    const manualVat=vatMode==='manual'?number('taxInput',0):0;
    const sale=Math.round(price*af*cf*bf*risk*kf*rf);
    const result=calculateTradeIn(sale,repair,reserve,bc,margin,vatMode,manualVat);
    const {value,vat,profit,target,shortfall}=result;
    const costs=repair+reserve;
    if(!Number.isFinite(value))throw Error('Waardetabel ongeldig');
    write('calcError','');write('resultValue',fmtEUR(value));write('saleValue',fmtEUR(sale));write('profitValue',fmtEUR(profit));write('vatValue',fmtEUR(vat));write('targetProfit',fmtEUR(target));
    write('vatResultLabel',vatMode==='margin'?'Geschatte margebtw (21/121)':'Handmatige btw-reservering');
    write('marginWarning',shortfall?'De gewenste bijdrage is niet haalbaar bij deze verkoopwaarde en kosten, ook niet bij € 0 inruil.':'');
    el('marginWarning').hidden=!shortfall;
    write('factorAge',af.toFixed(2));write('factorState',cf.toFixed(2));write('factorBrand',(bf*risk).toFixed(2));write('factorKmStand',kf.toFixed(2));write('factorRem',rf.toFixed(2));write('factorAccu',fmtEUR(bc));write('dealerCosts',fmtEUR(costs));
    write('offerTotal',fmtEUR(value));write('offerType',typeName);write('offerBrand',brand);write('offerModel',el('modelInput').value.trim()||'—');write('offerAge',age+' jaar');write('offerState',el('stateSelect').value);
    setOfferKmVisibility(electric,km);
    write('offerDealer',getLocalLicense()?.dealerName||'');
    write('offerDate',new Date().toLocaleDateString('nl-NL'));write('offerValidity','Deze offerte is 14 dagen geldig vanaf bovenstaande datum.');
    el('resultCard').hidden=false;el('offerCard').hidden=false;return true;
  } catch(e){write('calcError',e.message);el('resultCard').hidden=true;el('offerCard').hidden=true;return false;}
}

async function initData() {
  DATA = await fetchJSON(DATA_SOURCE);
  // Preserve existing per-quote override behavior; only initial defaults are centrally configured.
  const defaults=DATA.valuation?.dealer_defaults??{};
  for(const [id,key,fallback,max] of [['repairInput','repair',100,1000000],['reserveInput','reserve',75,1000000],['taxInput','tax',75,1000000],['marginInput','margin',20,90]]){
    const value=defaults[key];
    const input=document.getElementById(id);
    if(input)input.value=String(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max?value:fallback);
  }
  const typeSel = document.getElementById('typeSelect');
  const brandSel = document.getElementById('brandSelect');
  const stateSel = document.getElementById('stateSelect');
  const accuStateSel = document.getElementById('accuStateSelect');
  const hasAccuSel = document.getElementById('hasAccuSelect');
  const refHint = document.getElementById('refPriceHint');
  const accuWrap = document.getElementById('accuStateWrap');
  const kmWrap = document.getElementById('kmStandWrap');
  const brakeWrap = document.getElementById('brakeTypeWrap');
  const brakeSel = document.getElementById('brakeTypeSelect');

  populateSelect(typeSel, DATA.types.map((t) => t.type));
  populateSelect(stateSel, Object.keys(DATA.cond_factors));
  populateSelect(accuStateSel, Object.keys(DATA.valuation.battery));

  // Remtype opties voeden uit data.json, indien aanwezig
  const brakeCfg = DATA.remtype || null;
  if (brakeCfg?.factors && brakeSel) {
    const opts = Object.keys(brakeCfg.factors).map((k) => ({ value: k, label: k.charAt(0).toUpperCase() + k.slice(1) }));
    populateSelect(brakeSel, opts);
  }

  function updateTypeDependent() {
    const t = DATA.types.find((x) => x.type === typeSel.value);
    const override = hasAccuSel.value;
    const hasAccu = effectiveHasAccu(t, override);

    const brandsForType = Object.keys(DATA.brands[typeSel.value] ?? { Overig: 1 });
    const previous=brandSel.value; populateSelect(brandSel, brandsForType.sort((a,b)=>a.localeCompare(b,'nl'))); if(brandsForType.includes(previous))brandSel.value=previous;
    refHint.textContent = 'Referentieprijs voor ' + typeSel.value + ': ' + fmtEUR(t?.ref_price ?? 0);
    accuWrap.style.display = hasAccu ? 'block' : 'none';

    if (kmWrap) {
      const isElectricType = t?.type==='Bakfiets'?override!=='nee':(!!t?.has_accu_default||override==='ja');
      document.getElementById('batteryCostWrap').style.display=isElectricType?'':'none';
      kmWrap.style.display = isElectricType ? 'block' : 'none';
      setOfferKmVisibility(isElectricType, 0);
    }

    if (brakeWrap) {
      const showRem = isRemtypeApplicable(typeSel.value, brakeCfg);
      brakeWrap.style.display = showRem ? 'block' : 'none';
      if (showRem && brakeSel && !brakeSel.value) {
        const firstKey = (brakeCfg && brakeCfg.factors) ? Object.keys(brakeCfg.factors)[0] : 'hydraulisch';
        brakeSel.value = firstKey || 'hydraulisch';
      }
    }
  }

  typeSel.addEventListener('change', () => { document.getElementById('modelInput').value=''; document.getElementById('priceInput').value=''; document.getElementById('batteryCostInput').value=''; hasAccuSel.value='auto'; updateTypeDependent(); try { recalc(); } catch(e) {} });
  hasAccuSel.addEventListener('change', () => { updateTypeDependent(); try { recalc(); } catch(e) {} });
  brakeSel?.addEventListener('change', () => { try { recalc(); } catch(e) {} });

  brandSel.addEventListener('change',()=>{document.getElementById('modelInput').value='';recalc();});
  for(const id of ['stateSelect','accuStateSelect','ageInput','priceInput','modelInput','repairInput','reserveInput','taxInput','marginInput','batteryCostInput'])document.getElementById(id).addEventListener('input',recalc);
  document.getElementById('vatMode').addEventListener('change',()=>{syncVatMode();recalc();});
  syncVatMode();
  updateTypeDependent();
  recalc();
  document.getElementById('calcBtn').addEventListener('click', recalc);
  try { document.getElementById('kmStandInput')?.addEventListener('input', recalc); } catch {}

  document.getElementById('year').textContent = new Date().getFullYear();

  document.getElementById('directPrintBtn').addEventListener('click',()=>{if(recalc())window.print();});
  const printBtn = document.getElementById('printOfferBtn');
  if (printBtn) printBtn.addEventListener('click', () => {
    if(!recalc())return;
    const dEl = document.getElementById('offerDate');
    if (dEl) dEl.textContent = new Date().toLocaleDateString('nl-NL');
    const validityEl = document.getElementById('offerValidity');
    if (validityEl) { validityEl.textContent = 'Deze offerte is 14 dagen geldig vanaf bovenstaande datum.'; }
    setTimeout(() => window.print(), 50);
  });
}

function bindLicenseUI() {
  const actBtn = document.getElementById('activateLicBtn');
  const pasteBtn = document.getElementById('pasteLicBtn');
  const input = document.getElementById('licCodeInput');
  actBtn?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); activateLicenseFromInput(); });
  pasteBtn?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); pasteFromClipboard(); });
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); activateLicenseFromInput(); } });
}

(function installButtonManager() {
  const installBtn = document.getElementById('installBtn');
  const banner = document.getElementById('licenseBanner');
  let deferredPrompt = null;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  function isStandalone() { return (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true); }
  function hideInstall() { if (installBtn) installBtn.hidden = true; }
  function showInstall() { if (installBtn) installBtn.hidden = false; }
  async function detectInstalledRelatedApps() { try { if (!navigator.getInstalledRelatedApps) return false; const related = await navigator.getInstalledRelatedApps(); return Array.isArray(related) && related.length > 0; } catch { return false; } }
  async function updateInstallVisibility() {
    if (isStandalone()) { try { localStorage.setItem('pwaInstalled', '1'); } catch {} hideInstall(); return; }
    if (localStorage.getItem('pwaInstalled') === '1') { hideInstall(); return; }
    if (await detectInstalledRelatedApps()) { try { localStorage.setItem('pwaInstalled', '1'); } catch {} hideInstall(); return; }
    if (isIOS) { if (banner) { banner.innerHTML = 'Op iPhone: tik Deel ▸ Zet op beginscherm.'; banner.style.display = 'block'; } hideInstall(); return; }
    if (deferredPrompt) showInstall(); else hideInstall();
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; updateInstallVisibility(); });
  installBtn?.addEventListener('click', async () => { if (!deferredPrompt) return; try { await deferredPrompt.prompt(); const choice = await deferredPrompt.userChoice; if (choice && choice.outcome === 'accepted') { try { localStorage.setItem('pwaInstalled', '1'); } catch {} } } catch {} deferredPrompt = null; await updateInstallVisibility(); });
  window.addEventListener('appinstalled', async () => { try { localStorage.setItem('pwaInstalled', '1'); } catch {} deferredPrompt = null; await updateInstallVisibility(); });
  document.addEventListener('DOMContentLoaded', () => { updateInstallVisibility(); });
  window.addEventListener('pageshow', () => { updateInstallVisibility(); });
  window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') updateInstallVisibility(); });
  setTimeout(updateInstallVisibility, 500); setTimeout(updateInstallVisibility, 1500); updateInstallVisibility();
})();

window.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('convertTrialBtn').addEventListener('click',convertTrial);
  document.getElementById('convertExpiredTrialBtn').addEventListener('click',convertTrial);

  const lic = readLocalLicense();
  const gateEl = document.getElementById('licenseGate');
  const banner = document.getElementById('licenseBanner');
  const footer = document.getElementById('licenseFooter');
  if (!lic) {
    if (gateEl) gateEl.hidden = false; if (banner) { banner.textContent = 'Licentie vereist voor gebruik.'; banner.style.display = 'block'; } if (footer) footer.textContent = '';
  } else {
    const ok = await revalidateLocalLicenseAgainstServer();
    if (ok) { closeLicenseGate(); } else { if (gateEl) gateEl.hidden = false; if (banner) { banner.textContent = 'Licentie ongeldig of verlopen.'; banner.style.display = 'block'; } if (footer) footer.textContent = ''; }
  }
  updateTrialUI();
  bindLicenseUI();
  let checking=false;
  const refreshLicense=async()=>{if(checking||conversionBusy||!readLocalLicense())return;checking=true;try{const ok=await revalidateLocalLicenseAgainstServer();if(!ok)openLicenseGate(trialCandidate?'Proeflicentie verlopen. U kunt deze omzetten.':'Online licentiecontrole niet bevestigd.');else if(!document.getElementById('licenseGate').hidden){closeLicenseGate();recalc()}}finally{checking=false}};
  setInterval(refreshLicense,60000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refreshLicense()});
  try { await initData(); } catch(e) { document.getElementById('calcError').textContent='Gegevens laden mislukt. Vernieuw de pagina.'; }
});

function downloadOffertePDF() {
  if(!recalc())return;
  const root = window.jspdf ?? {};
  const jsPDF = root.jsPDF ?? (root.jsPDF && root.jsPDF.jsPDF);
  if (!jsPDF) { alert('PDF-module is nog niet geladen. Probeer nogmaals.'); return; }
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const blue = [0, 51, 128];
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(24); doc.setTextColor(...blue);
  doc.text('Offerte – Inruilvoorstel', 20, 20); doc.setDrawColor(...blue); doc.setLineWidth(0.6); doc.line(20, 25, 190, 25);
  doc.setFontSize(16); doc.text('Klant & Fietsgegevens', 20, 35); doc.setLineWidth(0.25); doc.line(20, 37, 90, 37);

  const klant  = (document.getElementById('offerName')?.value) ?? '';
  const type   = (document.getElementById('offerType')?.textContent) ?? '';
  const merk   = (document.getElementById('offerBrand')?.textContent) ?? '';
  const staat  = (document.getElementById('offerState')?.textContent) ?? '';
  const leeftijd = (document.getElementById('offerAge')?.textContent) ?? '';
  const kmEl = document.getElementById('offerKm');
  const km   = (kmEl && kmEl.style.display !== 'none') ? (kmEl.textContent ?? '') : '';
  const prijs = (document.getElementById('offerTotal')?.textContent) ?? '';
  const dealer = (document.getElementById('offerDealer')?.textContent) ?? '';

  let dateTxt = '';
  try { const dEl = document.getElementById('offerDate'); const pageDate = (dEl && typeof dEl.textContent === 'string') ? dEl.textContent.trim() : ''; dateTxt = pageDate || new Date().toLocaleDateString('nl-NL'); } catch { dateTxt = new Date().toLocaleDateString('nl-NL'); }

  let y = 48; doc.setFont('Helvetica', ''); doc.setFontSize(12);
  const fields = [ ['Naam klant:', klant], ['Type fiets:', type], ['Merk:', merk], ['Model:', document.getElementById('offerModel').textContent], ['Staat:', staat], ['Leeftijd:', leeftijd] ];
  fields.forEach((f) => { doc.text(f[0], 20, y); const lines=doc.splitTextToSize(f[1],125); doc.text(lines,60,y); y+=Math.max(10,lines.length*5+4); });
  if (km) { doc.text('Km-stand:', 20, y); doc.text(km, 60, y); y += 10; }
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...blue); doc.text('Inruilprijs:', 20, y); doc.text(prijs, 60, y); doc.setTextColor(0,0,0); y += 15;

  doc.setFont('Helvetica', ''); doc.setFontSize(10);
  doc.text('Deze inruilwaarde is tot stand gekomen op basis van type fiets, leeftijd, algemene staat en (indien van toepassing) km-stand. Dit voorstel is indicatief en onder voorbehoud van fysieke inspectie.', 20, y, { maxWidth: 170 });
  y += 8;
  doc.text('Datum: ' + dateTxt, 20, y); y += 6;
  doc.text('Deze offerte is 14 dagen geldig vanaf bovenstaande datum.', 20, y); y += 6;
  if (dealer) { doc.text('Dealer: ' + dealer, 20, y); y += 10; } else { y += 10; }

  doc.setFontSize(12);
  doc.text('Handtekening klant:', 20, y); doc.setLineWidth(0.2); doc.line(70, y + 1, 150, y + 1); y += 20;
  doc.text('Handtekening dealer:', 20, y); doc.setLineWidth(0.2); doc.line(70, y + 1, 150, y + 1); y += 20;

  doc.save('Offerte-FietsServiceID.pdf');
}
(function(){ function bind(){ const b = document.getElementById('downloadPdfBtn'); if (b && !b.dataset.pdfBound){ b.addEventListener('click', downloadOffertePDF); b.dataset.pdfBound='1'; return true; } return false; } if(!bind()){ document.addEventListener('DOMContentLoaded', bind, { once: true }); } })();
// Dealer application: explicit submission to the private server; retain the mail fallback.
const DEALER_APPLICATION_ENDPOINT='https://beheer.fietsserviceid.nl/api/dealer/request';
function applicationMail(p,reference){
 const label=p.kind==='trial'?'7 dagen gratis proeflicentie':'Jaarlicentie (€ 99 excl. btw)';
 const subject='Aanvraag '+label+' — Fiets Service ID'+(reference?' — '+reference:'');
 const body='Beste Fiets Service ID,\n\nWij willen graag een installatiecode aanvragen voor de Fiets Inruil Calculator.\n\n'+(reference?'Aanvraagreferentie: '+reference+'\n':'')+('Gewenste licentie: '+label+'\n')+[['Bedrijfsnaam','name'],['Contactpersoon','contact'],['E-mail','email'],['Telefoon','phone'],['Adres','address'],['Postcode','postcode'],['Plaats','city'],['KvK','kvk'],['BTW','vat']].map(([label,key])=>label+': '+p[key]).join('\n')+'\n\nMet vriendelijke groet,\n'+p.contact;
 return 'mailto:info@fietsserviceid.nl?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
}
document.addEventListener('DOMContentLoaded',()=>{
 const el=id=>document.getElementById(id),button=el('dealerApplicationBtn'),status=el('dealerApplicationStatus'),mail=el('dealerApplicationMail');
 if(!button||!status||!mail)return;
 const fields={kind:'licRequestKind',name:'licBedrijfsnaam',contact:'licContact',email:'licEmail',phone:'licTel',address:'licAdres',postcode:'licPostcode',city:'licPlaats',kvk:'licKvK',vat:'licBTW'};
 const read=()=>Object.fromEntries(Object.entries(fields).map(([k,id])=>[k,el(id).value.trim()]));
 let busy=false;
 for(const id of Object.values(fields))el(id).addEventListener('input',()=>{mail.hidden=true;mail.removeAttribute('href');status.textContent=''});
 button.addEventListener('click',async()=>{
  if(busy)return;
  const p=read();
  if(!p.name||!p.city||!p.email||!el('licEmail').checkValidity()){status.textContent='Vul bedrijfsnaam, plaats en een geldig e-mailadres in.';return}
  if(!el('dealerApplicationConfirm').checked){status.textContent='Bevestig eerst dat deze gegevens voor de aanvraag mogen worden gebruikt.';return}
  busy=true;button.disabled=true;for(const id of Object.values(fields))el(id).disabled=true;
  mail.hidden=true;mail.removeAttribute('href');status.textContent='Aanvraag registreren…';
  let reference='';
  try{
   const r=await fetch(DEALER_APPLICATION_ENDPOINT,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:p.name,city:p.city,email:p.email,kind:p.kind}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('Registratie niet bevestigd');
   const result=await r.json();if(result.ok!==true||!/^AAN-[A-F0-9]{16}$/.test(result.reference))throw Error('Registratie niet bevestigd');
   reference=result.reference;
  }catch{}
  mail.href=applicationMail(p,reference);mail.hidden=false;
  status.textContent=reference?'Aanvraag geregistreerd: '+reference+'. Open en verstuur nu ook de aanvraagmail. Er is nog geen licentie geactiveerd.':'Registratie in het portaal kon niet worden bevestigd. Open en verstuur de aanvraagmail; Fiets Service ID kan de aanvraag handmatig verwerken.';
  busy=false;button.disabled=false;for(const id of Object.values(fields))el(id).disabled=false;
 });
});

// Anonymous feedback only; never collect customer, dealer or license records.
const feedbackCategories={'merk':'Ontbrekend fietsmerk','waarde':'Afwijkende inruilwaardering','techniek':'Technisch probleem','idee':'Verbeteridee'};
const feedbackTypes=['Ebike','Stadsfiets','Hybride','Racefiets','Kinderfiets','Gravelfiets','ATB','Bakfiets','Speedpedelec'];
function validateFeedback(p){
 if(!p||p.schema!=='fiets-service-id-feedback-v1'||!Object.hasOwn(feedbackCategories,p.category)||typeof p.id!=='string'||!/^fb-[a-f0-9]{32}$/.test(p.id)||typeof p.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||!Number.isFinite(Date.parse(p.date))||new Date(p.date).toISOString().slice(0,10)!==p.date)throw Error('Ongeldig feedbackformulier');
 const clean=(v,max)=>typeof v==='string'&&v.trim().length<=max;
 if(!['',...feedbackTypes].includes(p.type)||!clean(p.brand,100)||!clean(p.description,1000)||p.description.trim().length<10)throw Error('Vul een korte toelichting in (10–1000 tekens)');
 if(p.category==='merk'&&(!p.type||!p.brand.trim()))throw Error('Vul fietstype en ontbrekend merk in');
 const validAmount=n=>n===null||typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000000&&Math.abs(n*100-Math.round(n*100))<.000001;
 if(!validAmount(p.advice)||!validAmount(p.expected)||p.category==='waarde'&&(p.advice===null||p.expected===null))throw Error('Vul bij een prijsafwijking beide bedragen in');
 if(p.category==='waarde'&&p.advice===p.expected)throw Error('De bedragen zijn gelijk');
 if(p.category!=='waarde'&&(p.advice!==null||p.expected!==null))throw Error('Bedragen zijn alleen bedoeld voor prijsfeedback');
 const combined=p.brand+' '+p.description;
 if(/-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_|ghp_[A-Za-z0-9]|FSID-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}|FSI-[A-F0-9]{36}|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(combined))throw Error('Verwijder codes, e-mailadressen en geheime gegevens');
 return {schema:p.schema,id:p.id,date:p.date,category:p.category,type:p.type,brand:p.brand.trim(),description:p.description.trim(),advice:p.advice,expected:p.expected};
}

function bindDealerFeedback(){
 const el=id=>document.getElementById(id),dialog=el('feedbackDialog'),form=el('feedbackForm'),button=el('feedbackOpen');
 if(!dialog||!form||!button)return;
 button.addEventListener('click',()=>{
  if(!getLocalLicense()||!el('licenseGate').hidden)return;
  form.reset();el('feedbackError').textContent='';el('feedbackPreview').hidden=true;el('feedbackText').value='';
  el('feedbackType').value=feedbackTypes.includes(el('typeSelect').value)?el('typeSelect').value:'';
  const brand=el('brandSelect').value;
  el('feedbackBrand').value=Object.hasOwn(DATA?.brands?.[el('feedbackType').value]??{},brand)?brand:'';
  toggle();dialog.showModal();
 });
 function toggle(){const price=el('feedbackCategory').value==='waarde';el('feedbackAmounts').hidden=!price;for(const id of ['feedbackAdvice','feedbackExpected']){el(id).disabled=!price;el(id).required=price;if(!price)el(id).value=''}el('feedbackPreview').hidden=true;el('feedbackText').value=''}
 el('feedbackCategory').addEventListener('change',toggle);
 form.addEventListener('input',()=>{el('feedbackPreview').hidden=true;el('feedbackText').value='';el('feedbackError').textContent=''});
 form.addEventListener('submit',e=>{
  e.preventDefault();el('feedbackError').textContent='';
  try{
   if(!getLocalLicense()||!el('licenseGate').hidden)throw Error('Licentie vereist');
   if(!el('feedbackConfirm').checked)throw Error('Bevestig dat er geen klantgegevens zijn ingevuld');
   const amount=id=>{const x=el(id);return x.disabled||!x.value.trim()?null:Number(x.value)};
   const bytes=crypto.getRandomValues(new Uint8Array(16));
   const p=validateFeedback({schema:'fiets-service-id-feedback-v1',id:'fb-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),date:new Date().toISOString().slice(0,10),category:el('feedbackCategory').value,type:el('feedbackType').value,brand:el('feedbackBrand').value,description:el('feedbackDescription').value,advice:amount('feedbackAdvice'),expected:amount('feedbackExpected')});
   el('feedbackText').value=JSON.stringify(p,null,2);el('feedbackPreview').hidden=false;
  }catch(err){el('feedbackError').textContent=err.message}
 });
 el('feedbackCopy').addEventListener('click',async()=>{const t=el('feedbackText');if(!t.value)return;try{await navigator.clipboard.writeText(t.value);el('feedbackError').textContent='Feedback gekopieerd.'}catch{t.focus();t.select();el('feedbackError').textContent='Kopieer de geselecteerde tekst handmatig.'}});
 el('feedbackMail').addEventListener('click',()=>{if(!el('feedbackText').value||!getLocalLicense()||!el('licenseGate').hidden)return;const subject='Dealerfeedback — Fiets Service ID';location.href='mailto:info@fietsserviceid.nl?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent('Beste Fiets Service ID,\n\nHierbij mijn feedback over de calculator.\n\n'+el('feedbackText').value);});
 dialog.addEventListener('close',()=>{form.reset();el('feedbackText').value='';el('feedbackPreview').hidden=true;el('feedbackError').textContent='';});
}
document.addEventListener('DOMContentLoaded',bindDealerFeedback);

// Dealer knowledge centre: static content; no data or calculation changes.
document.addEventListener('DOMContentLoaded',()=>{
 const d=document.getElementById('dealerHelpDialog'),q=document.getElementById('dealerHelpSearch'),count=document.getElementById('dealerHelpCount');
 if(!d||!q||!count)return;
 const items=[...d.querySelectorAll('.help-topic')];
 const filter=()=>{const terms=q.value.toLocaleLowerCase('nl-NL').trim().split(/\s+/).filter(Boolean);let n=0;
 for(const item of items){const match=terms.every(t=>item.textContent.toLocaleLowerCase('nl-NL').includes(t));item.hidden=!match;if(match){n++;if(terms.length)item.open=true;}if(!terms.length)item.open=false;}count.textContent=n+' van '+items.length+' onderwerpen';};
 for(const btn of document.querySelectorAll('[data-dealer-help]'))btn.addEventListener('click',()=>{if(d.open)return;q.value='';filter();d.showModal();q.focus();});
 q.addEventListener('input',filter);
});
