// Run with Node 24 and a Chrome executable path as the first argument.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const root=path.join(__dirname,'..');
const profile=path.join(root,'.qa','chrome-predictions-profile');
const cast=Array.from({length:14},(_,index)=>({id:index===4?'aggy-dune':'queen-'+index,name:index===4?'Aggy Dune':index===3?'A Queen With a Longer Name':'Queen '+(index+1)}));
const ballots=new Map([
  ['Michelle',{ranking:['aggy-dune','queen-10'],guesses:{'aggy-dune':true}}],
  ['Sarah',{ranking:['queen-10'],guesses:{'aggy-dune':true}}]
]);
const server=http.createServer(async(req,res)=>{
  const files=new Set(['predictions.html','predictions.css','predictions.js','group-session.js','site-nav.css','style.css']);
  const file=req.url.slice(1);
  if(file==='config.js'){
    res.setHeader('Content-Type','text/javascript');
    res.end('window.WATCH_CONFIG='+JSON.stringify({supabaseUrl:'http://'+req.headers.host,supabasePublishableKey:'sb_publishable_test'}));
  }else if(file==='rest/v1/rpc/predictions_board'){
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const {p_code,p_action,p_payload}=JSON.parse(raw);
    const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(p_code!=='test-code')return json(400,{message:'Invalid group code'});
    if(p_action==='save')ballots.set(p_payload.name,{ranking:p_payload.ranking,guesses:p_payload.guesses});
    json(200,{season:19,cast,people:['Alex','Michelle','Sarah'],ballots:[...ballots].map(([name,ballot])=>({name,...ballot}))});
  }else if(files.has(file)){
    try{
      const type={html:'text/html',css:'text/css',js:'text/javascript'}[path.extname(file).slice(1)];
      const body=await fs.readFile(path.join(root,file));
      res.setHeader('Content-Type',type+'; charset=utf-8');
      res.end(body);
    }catch{res.writeHead(404).end();}
  }else res.writeHead(404).end();
});

let browser,socket;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=spawn(process.argv[2]||'chrome',['--headless','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  const endpoint=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome did not start')),15000);
    browser.on('error',error=>{clearTimeout(timer);reject(error);});
    browser.stderr.on('data',chunk=>{
      const match=String(chunk).match(/DevTools listening on (ws:\/\/\S+)/);
      if(match){clearTimeout(timer);resolve(match[1]);}
    });
  });
  const pages=await(await fetch('http://127.0.0.1:'+new URL(endpoint).port+'/json/list')).json();
  socket=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;
  const pending=new Map();
  socket.onmessage=event=>{
    const response=JSON.parse(event.data);
    const call=pending.get(response.id);
    if(call){pending.delete(response.id);response.error?call.reject(response.error):call.resolve(response.result);}
  };
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    pending.set(++id,{resolve,reject});
    socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async expression=>{
    const result=await call('Runtime.evaluate',{expression,returnByValue:true});
    assert.equal(result.exceptionDetails,undefined,JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const waitFor=async expression=>{
    for(let i=0;i<80;i++){
      if(await evaluate(expression))return;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error('Timed out: '+expression);
  };
  await call('Emulation.setDeviceMetricsOverride',{width:360,height:640,deviceScaleFactor:1,mobile:true});
  const base='http://127.0.0.1:'+server.address().port;
  await call('Page.navigate',{url:base+'/group-session.js'});
  await waitFor(`location.origin===${JSON.stringify(base)}`);
  await evaluate(`localStorage.setItem('friday-code',JSON.stringify('test-code'));localStorage.setItem('friday-name',JSON.stringify('Alex'));`);
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/predictions.html'});
  await waitFor('document.querySelector("#predictions-board")?.hidden===false');
  assert.equal(await evaluate('document.querySelector("#predictions-board").firstElementChild.id'),'predictions-ballot');
  assert.equal(await evaluate('document.querySelector("#group-ballots").open'),false);
  await evaluate('document.querySelector("#group-ballots > summary").click()');
  assert.equal(await evaluate('document.querySelectorAll("#prediction-queens input[type=number]").length'),14);
  assert.equal(await evaluate('document.querySelectorAll("#prediction-queens button").length'),14);
  assert.equal(await evaluate('document.querySelector("#save-predictions").disabled'),true);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#group-ballot-list thead button"),button=>button.textContent)'),['Queen','Michelle','Sarah']);
  assert.equal(await evaluate('document.querySelectorAll("#group-ballot-list tbody tr").length'),14);
  await evaluate('document.querySelector("#group-ballot-list thead th:nth-child(2) button").click()');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#group-ballot-list tbody tr:nth-child(-n+3) th"),name=>name.textContent)'),['Aggy Dune','Queen 11','Queen 1']);
  assert.equal(await evaluate('document.querySelector("#group-ballot-list thead th:nth-child(2)").getAttribute("aria-sort")'),'ascending');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#group-ballot-list tbody tr:first-child td'),cell=>[cell.firstChild.textContent,cell.querySelector('.ballot-star')?.textContent])`),[['1','★'],['–','★']]);
  assert.equal(await evaluate('document.querySelector("#group-ballot-list tbody tr:first-child img").getAttribute("src")'),'https://www.them.us/media-library/aggy-dune.jpg?id=68823145&width=240');
  assert.equal(await evaluate(`(() => {
    const box=document.querySelector('#group-ballot-list');
    const pinned=box.querySelector('tbody th'), rank=box.querySelector('tbody td');
    const before=pinned.getBoundingClientRect().left, rankBefore=rank.getBoundingClientRect().left;
    box.scrollLeft=box.scrollWidth;
    return box.scrollLeft>0&&Math.abs(pinned.getBoundingClientRect().left-before)<2&&rank.getBoundingClientRect().left<rankBefore;
  })()`),true,'Queen remains pinned while voters scroll');
  await evaluate('document.querySelector("#group-ballot-list thead th:first-child button").click()');
  assert.equal(await evaluate('document.querySelector("#group-ballot-list tbody th").textContent'),'Queen 1');
  assert.equal(await evaluate('document.querySelectorAll("#group-ballot-list thead button").length'),3);
  assert.equal(ballots.size,2);
  await evaluate(`const first=document.querySelector('#rank-queen-0');
  first.value=1;
  first.dispatchEvent(new Event('change',{bubbles:true}));
  document.querySelector('button[data-queen=queen-1]').click();
  document.querySelector('#save-predictions').click()`);
  await waitFor('document.querySelector("#prediction-status").textContent==="Saved."');
  assert.deepEqual(ballots.get('Alex'),{ranking:['queen-0',...Array(13).fill(null)],guesses:{'queen-1':true}});
  assert.equal(await evaluate('document.querySelector("#predictions-board").firstElementChild.id'),'predictions-ballot');
  await evaluate('document.querySelector("#group-ballots").open=false');
  await evaluate(`document.querySelectorAll('#prediction-queens input').forEach((input,index)=>{
    input.value=index+1;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const moved=document.querySelector('#rank-queen-0');
  moved.value=2;
  moved.dispatchEvent(new Event('change',{bubbles:true}));
  document.querySelector('#save-predictions').click()`);
  await waitFor('document.querySelector("#prediction-status").textContent==="Saved."');
  assert.equal(await evaluate('document.querySelector("#predictions-board").firstElementChild.id'),'group-ballots');
  assert.equal(await evaluate('document.querySelector("#group-ballots").open'),true);
  assert.deepEqual(ballots.get('Alex').ranking.slice(0,2),['queen-1','queen-0']);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.deepEqual(ballots.get('Alex').guesses,{'queen-1':true});
  await evaluate('location.reload()');
  await waitFor('document.querySelector("#predictions-board")?.hidden===false');
  assert.equal(await evaluate('document.querySelector("#predictions-board").firstElementChild.id'),'group-ballots');
  assert.equal(await evaluate('document.querySelector("#group-ballots").open'),true);
  assert.equal(await evaluate('document.querySelector("#rank-queen-0").value'),'2');
  assert.equal(await evaluate('document.querySelector("button[data-queen=queen-1]").getAttribute("aria-pressed")'),'true');
  await evaluate(`document.querySelector('button[data-queen=queen-1]').click();
    document.querySelector('#save-predictions').click()`);
  await waitFor('document.querySelector("#prediction-status").textContent==="Saved."');
  assert.deepEqual(ballots.get('Alex').guesses,{});
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  assert.equal(await evaluate('document.querySelector("#group-ballots").offsetWidth === document.querySelector("#predictions-board").offsetWidth'),true);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  ballots.clear();
  await evaluate('location.reload()');
  await waitFor('document.querySelector("#predictions-board")?.hidden===false');
  await evaluate('document.querySelector("#group-ballots > summary").click()');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#group-ballot-list thead button"),button=>button.textContent)'),['Queen','Sample ballot 1','Sample ballot 2']);
  assert.equal(await evaluate('document.querySelectorAll("#group-ballots details").length'),0);
  assert.equal(await evaluate('document.querySelector("#group-ballot-count").textContent'),'Sample ballots');
  console.log('PASS: mobile and desktop layouts, sign-in, unified ballot, partial saves, rank swaps, group results, and reload.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{socket?.close();browser?.kill();server.close();});
