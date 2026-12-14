// Browser regression against localhost only. Never read or serve the actual codes.json.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../',import.meta.url));
const allowed=new Set(['index.html','app.js','styles.css','data.json','sw.js','manifest.webmanifest','favicon.ico','icon-192.png','icon-512.png','logofietsserviceidtransparant-ezgif.com-resize.png']);
const fakeCode='FAKE-LOCAL-RELEASE-TEST';
const license={code:fakeCode,active:true,expires:'2099-12-31',note:'Fictieve testdealer'};
const notice={id:'release-test-20261214',title:'Testmededeling',body:'<b>Dit is alleen een lokale test.</b>'};
const mime={html:'text/html; charset=utf-8',js:'application/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',png:'image/png',ico:'image/x-icon'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'index.html';
  res.setHeader('Cache-Control','no-store');
  if(path==='codes.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({price_eur_per_year:99,codes:[license]}))}
  if(path==='notices.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({schema:'fiets-service-id-meldingen-v1',notices:[notice]}))}
  if(!allowed.has(path)){res.statusCode=404;return res.end('Not found')}
  res.setHeader('Content-Type',mime[path.split('.').at(-1)]||'application/octet-stream');
  res.end(await readFile(join(root,path)));
 }catch{res.statusCode=500;res.end('Test server error')}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1280,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam',serviceWorkers:'block'});
 // No external network or outgoing email in this test. The PDF library is outside this test's scope.
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const visible=selector=>page.locator(selector).waitFor({state:'visible'});
 const hidden=selector=>page.locator(selector).waitFor({state:'hidden'});
 const close=id=>page.locator('#'+id+' .whats-new-close').click();
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
 await visible('#licenseGate');
 assert.equal(await page.inputValue('#licRequestKind'),'trial');
 assert.deepEqual(await page.locator('#licRequestKind option').evaluateAll(nodes=>nodes.map(n=>n.value)),['trial','annual']);
 await page.selectOption('#licRequestKind','annual');assert.equal(await page.inputValue('#licRequestKind'),'annual');
 await page.selectOption('#licRequestKind','trial');
 await page.waitForFunction(()=>document.querySelectorAll('#typeSelect option').length===9);
 await page.locator('#licenseGate [data-dealer-help]').click();
 await visible('#dealerHelpDialog');
 await page.fill('#dealerHelpSearch','margebtw');
 assert.ok(await page.locator('#dealerHelpTopics details:not([hidden])').count()>0);
 await close('dealerHelpDialog');
 await page.fill('#licCodeInput','INVALID-LOCAL-TEST');
 await page.click('#activateLicBtn');
 await page.waitForFunction(()=>document.querySelector('#licMsg').textContent.includes('ongeldig'));
 await visible('#licenseGate');
 await page.fill('#licCodeInput',fakeCode);
 await page.click('#activateLicBtn');
 await hidden('#licenseGate');
 await visible('#whatsNewDialog');
 assert.equal(await page.locator('#centralNoticeDialog').evaluate(el=>el.open),false);
 await page.click('#whatsNewContinue');
 await visible('#centralNoticeDialog');
 assert.equal(await page.locator('#centralNoticeBody').textContent(),notice.body);
 await close('centralNoticeDialog');
 await hidden('#centralNoticeDialog');
 await page.selectOption('#typeSelect','Ebike');
 await page.selectOption('#brandSelect','Gazelle');
 await page.selectOption('#stateSelect','Goed');
 await page.selectOption('#accuStateSelect','Goed');
 await page.fill('#ageInput','5');
 await page.fill('#priceInput','2700');
 await page.fill('#kmStandInput','8000');
 await page.fill('#modelInput','Fictief testmodel');
 await page.fill('#repairInput','100');
 await page.fill('#reserveInput','75');
 await page.fill('#marginInput','20');
 await page.selectOption('#vatMode','margin');
 await page.click('#calcBtn');
 await visible('#resultCard');
 const amount=async id=>(await page.locator('#'+id).textContent()).replace(/\s/g,'');
 assert.equal(await amount('resultValue'),'€525,00');
 assert.equal(await amount('vatValue'),'€94,59');
 assert.equal(await amount('profitValue'),'€225,41');
 assert.equal(await page.locator('#offerModel').textContent(),'Fictief testmodel');
 await page.selectOption('#vatMode','manual');
 await page.fill('#taxInput','75');
 assert.equal(await amount('resultValue'),'€550,00');
 await page.selectOption('#vatMode','margin');
 await page.fill('#ageInput','16');
 await hidden('#resultCard');
 await page.fill('#ageInput','5');
 await visible('#resultCard');
 await page.locator('footer [data-dealer-help]').click();
 await visible('#dealerHelpDialog');
 await page.fill('#dealerHelpSearch','geen-resultaat-xyz');
 assert.equal(await page.locator('#dealerHelpTopics details:not([hidden])').count(),0);
 await close('dealerHelpDialog');
 await page.click('#feedbackOpen');
 await visible('#feedbackDialog');
 await page.selectOption('#feedbackCategory','waarde');
 await page.fill('#feedbackAdvice','525');
 await page.fill('#feedbackExpected','500');
 await page.fill('#feedbackDescription','Fictieve testfeedback zonder klantgegevens.');
 await page.check('#feedbackConfirm');
 await page.locator('#feedbackForm button[type=submit]').click();
 await visible('#feedbackPreview');
 const feedback=JSON.parse(await page.inputValue('#feedbackText'));
 assert.equal(feedback.advice,525);assert.equal(feedback.expected,500);
 assert.equal(feedback.brand,'Gazelle');
 assert.ok(!JSON.stringify(feedback).includes(fakeCode));
 assert.ok(!JSON.stringify(feedback).includes('Fictieve testdealer'));
 await close('feedbackDialog');
 assert.equal(await page.inputValue('#modelInput'),'Fictief testmodel');
 // Previously expired local record adopts a manually extended central expiry online.
 await page.evaluate(()=>{const k='fsid_license_v1',x=JSON.parse(localStorage.getItem(k));x.expiresAt='2000-01-01T00:00:00Z';x.serverExpiryDate='2000-01-01';localStorage.setItem(k,JSON.stringify(x))});
 await page.reload({waitUntil:'domcontentloaded'});
 await hidden('#licenseGate');
 await page.waitForFunction(()=>document.querySelectorAll('#typeSelect option').length===9);
 assert.equal(await page.locator('#whatsNewDialog').evaluate(el=>el.open),false);
 assert.equal(await page.locator('#centralNoticeDialog').evaluate(el=>el.open),false);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('fsid_license_v1')).serverExpiryDate),'2099-12-31');
 await page.setViewportSize({width:390,height:844});
 await page.locator('footer [data-dealer-help]').click();
 await visible('#dealerHelpDialog');
 assert.ok(await page.locator('#dealerHelpDialog').evaluate(el=>el.getBoundingClientRect().width<=window.innerWidth));
 await close('dealerHelpDialog');
 // Revocation is picked up on reload, and the local record is removed.
 license.active=false;
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#licenseBanner').textContent.includes('ongeldig'));
 await visible('#licenseGate');
 assert.equal(await page.evaluate(()=>localStorage.getItem('fsid_license_v1')),null);
 assert.deepEqual(errors,[]);
 console.log('Browserintegratie geslaagd: lokale licentie, popups, taxatie, btw, feedback, kenniscentrum, mobiel en blokkering.');
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
