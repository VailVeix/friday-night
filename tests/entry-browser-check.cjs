// Optional real-browser smoke check: node tests/entry-browser-check.cjs <chrome.exe path>
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const qa=path.join(root,'.qa');fs.mkdirSync(qa,{recursive:true});
const people=['Alex','Michelle'];
const data={watch_details_version:2,items:[{id:'tv-test',title:'A test show',type:'tv',tmdb_id:42,year:'2020',created_at:'2020-01-01',watched:false}],people,votes:[{item_id:'tv-test',name:'Alex',interest:'hold'}],progress:[],seen:[]};
const pizzaOrders=[{id:'11111111-1111-4111-8111-111111111111',restaurant:'Test pizza shop',ordered_on:'2026-12-04',total_cents:4000,reviews:[],items:[]}];
let pizzaDeletes=0;
let publicRosterRequests=0,listRequests=0;
const server=http.createServer(async(req,res)=>{
  const requested=decodeURIComponent(req.url.split('?')[0]);
  const json=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
  if(requested==='/config.js'){res.setHeader('Content-Type','text/javascript');res.end('window.WATCH_CONFIG='+JSON.stringify({supabaseUrl:'http://'+req.headers.host,supabasePublishableKey:'sb_publishable_test'}));return;}
  if(requested.startsWith('/rest/')||requested.startsWith('/functions/')){
    let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw||'{}');
    if(requested.endsWith('/watch_people')){publicRosterRequests++;return json(403,{});}
    if(requested.endsWith('/metadata'))return json(200,null);
    if(body.p_code!=='test-code')return json(400,{message:'Invalid group code'});
    if(requested.endsWith('/watch_pizza_delete')){
      assert.equal(body.p_name,'Alex');
      assert.equal(body.p_order_id,pizzaOrders[0]?.id);
      pizzaDeletes++;
      pizzaOrders.pop();
      return json(200,{people,orders:pizzaOrders});
    }
    if(requested.endsWith('/watch_pizza_history')&&body.p_action==='set_total'){
      assert.equal(body.p_payload.id,pizzaOrders[0]?.id);
      pizzaOrders[0].total_cents=body.p_payload.total_cents;
      return json(200,{people,orders:pizzaOrders});
    }
    if(body.p_action==='list'){
      listRequests++;
      if(requested.endsWith('/watch_pizza_history'))return json(200,{people,orders:pizzaOrders});
      if(requested.endsWith('/predictions_board'))return json(200,{people,season:19,cast:Array.from({length:14},(_,i)=>({id:'queen-'+i,name:'Queen '+i})),ballots:[]});
      await new Promise(resolve=>setTimeout(resolve,200));
      return json(200,data);
    }
    return json(404,{});
  }
  const file=path.resolve(root,'.'+(requested==='/'?'/index.html':requested));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(err,body)=>{if(err){res.writeHead(404).end();return;}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(body);});
});
let chrome,ws;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  chrome=spawn(process.argv[2]||'chrome',['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+path.join(qa,'chrome-entry-profile'),'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  const endpoint=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('Chrome did not start: '+log)),20000);chrome.on('error',reject);chrome.stderr.on('data',chunk=>{log+=chunk;const match=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});});
  const port=new URL(endpoint).port;
  const pages=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let id=0;const pending=new Map();const errors=[];
  ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.text);if(message.id){const p=pending.get(message.id);pending.delete(message.id);message.error?p.reject(Error(JSON.stringify(message.error))):p.resolve(message.result);}};
  const call=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});ws.send(JSON.stringify({id:next,method,params}));});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const waitFor=async expression=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out waiting for '+expression);};
  await call('Runtime.enable');await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.joinPrompts=0;
    const showModal=HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal=function(){
      if(this.id==='join-dialog')window.joinPrompts++;
      return showModal.call(this);
    };
  `});
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  const base='http://127.0.0.1:'+server.address().port;
  await call('Page.navigate',{url:base});
  await waitFor('document.querySelector("#join-dialog")?.open');
  const locked=async()=>{
    assert.equal(await evaluate('getComputedStyle(document.querySelector("main")).display'), 'none');
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#identity")).display'), 'none');
  };
  await locked();
  assert.equal(listRequests,0);assert.equal(publicRosterRequests,0);
  assert.equal(await evaluate('document.querySelector("#identity").options.length'),1);
  assert.equal(await evaluate('document.querySelector("#name").options.length'),1);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#name-label")).display'),'none');
  assert.equal(await evaluate('!!document.querySelector("#join-dialog [data-close]")'),false);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitFor('document.querySelector("#join-dialog").open');
  assert.equal(await evaluate('document.querySelector("#join-dialog").open'),true);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:5,y:5,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:5,y:5,button:'left',clickCount:1});
  assert.equal(await evaluate('document.querySelector("#join-dialog").open'),true);
  await evaluate('document.querySelector("#code").value="wrong-code";document.querySelector("#join-submit").click()');
  await waitFor('document.querySelector("#join-error").textContent.includes("didn")');
  await locked();
  assert.equal(await evaluate('document.querySelector("#name").options.length'),1);
  await evaluate('document.querySelector("#code").value="test-code";document.querySelector("#join-submit").click()');
  await waitFor('!document.querySelector("#name").disabled');
  await locked();
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#code-label")).display'),'none');
  assert.equal(await evaluate('document.querySelector("#name").options.length'),3);
  await evaluate('document.querySelector("#join-dialog").close()');
  await waitFor('document.querySelector("#join-dialog").open');
  await evaluate('document.querySelector("#name").value="Alex";document.querySelector("#join-submit").click()');
  await waitFor('!document.querySelector("#join-dialog").open');
  assert.notEqual(await evaluate('getComputedStyle(document.querySelector("main")).display'),'none');
  assert.equal(await evaluate('document.querySelector("#identity").value'),'Alex');
  await evaluate('location.reload()');
  await waitFor('document.querySelector("#identity")?.value==="Alex"&&!document.querySelector("#join-dialog").open');
  assert.equal(await evaluate('window.joinPrompts'),0,'Remembered sign-in never opens the modal while the code is checked');
  assert.equal(await evaluate('document.querySelector("#identity").hidden'),false);
  await evaluate('window.beforeSwitch=true;const identity=document.querySelector("#identity");identity.value="Michelle";identity.dispatchEvent(new Event("change"))');
  await waitFor('!window.beforeSwitch&&document.querySelector("#identity")?.value==="Michelle"');
  assert.equal(await evaluate('window.joinPrompts'),0,'Switching names reloads without asking for the group code');
  assert.equal(await evaluate('document.querySelector("#response-reminder").textContent'),'1 title to respond to');
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("friday-name"))'),'Michelle');
  await evaluate('document.querySelector("#forget-device").click()');
  await waitFor('document.querySelector("#join-dialog").open&&document.querySelector("#name").disabled');
  await locked();
  assert.equal(await evaluate('document.querySelector("#name").options.length'),1);
  assert.equal(await evaluate('document.querySelector("#attendees").textContent'),'');
  assert.equal(await evaluate('localStorage.getItem("friday-code")'),null);
  for(const [destination,ready] of [['pizza','#pizza-workspace'],['predictions','#predictions-board']]){
    await call('Page.navigate',{url:base+'/'+destination+'.html'});
    await waitFor(`location.search==='?next=${destination}'&&document.querySelector('#join-dialog')?.open`);
    await evaluate('document.querySelector("#code").value="test-code";document.querySelector("#join-submit").click()');
    await waitFor('!document.querySelector("#name").disabled');
    await evaluate('document.querySelector("#name").value="Alex";document.querySelector("#join-submit").click()');
    await waitFor(`location.pathname==='/${destination}.html'&&document.querySelector('${ready}')?.hidden===false`);
    if(destination==='pizza'){
      assert.equal(await evaluate('document.querySelector(".pizza-total-edit").textContent'),'Edit');
      assert.equal(await evaluate('document.querySelector("#pizza-total-form").hidden'),true);
      await evaluate('document.querySelector(".pizza-total-edit").click()');
      assert.equal(await evaluate('document.activeElement===document.querySelector("#pizza-total-form input")'),true);
      await evaluate('const totalForm=document.querySelector("#pizza-total-form");totalForm.elements.total.value="39.50";totalForm.requestSubmit()');
      await waitFor('document.querySelector("#pizza-status").textContent==="Order total saved."');
      assert.equal(pizzaOrders[0].total_cents,3950);
      assert.equal(await evaluate('document.querySelector("#pizza-total-form").hidden'),true);
      assert.match(await evaluate('document.querySelector(".pizza-total-heading").textContent'),/\$39\.50/);
      await evaluate('document.querySelector(".pizza-delete summary").click();document.querySelector("[data-cancel-delete]").click()');
      assert.equal(pizzaDeletes,0);
      assert.equal(await evaluate('document.querySelector(".pizza-delete").open'),false);
      await evaluate('document.querySelector(".pizza-delete summary").click();document.querySelector(".pizza-delete-confirm").click()');
      await waitFor('document.querySelector("#pizza-status").textContent==="Order deleted."');
      assert.equal(pizzaDeletes,1);
      assert.equal(await evaluate('document.querySelectorAll("[data-order-id]").length'),0);
    }
    const other=destination==='pizza'?'predictions':'pizza';
    await evaluate(`document.querySelector('.site-nav a[href="${other}.html"]').click()`);
    await waitFor(`location.pathname==='/${other}.html'&&document.querySelector('${other==='pizza'?'#pizza-workspace':'#predictions-board'}')?.hidden===false`);
    await evaluate('localStorage.removeItem("friday-code");localStorage.removeItem("friday-name");sessionStorage.removeItem("friday-code")');
  }
  await call('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.equal(publicRosterRequests,0);assert.deepEqual(errors,[]);
  console.log('PASS: protected pages, rejected codes, remembered entry without a flash, shared sign-in and return routes, forget-device reset, mobile layout.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{ws?.close();chrome?.kill();server.close();});
