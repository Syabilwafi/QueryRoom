const path=require('path');
const assert=require('assert/strict');
module.exports=async({root,start,sleep,testEnv,x,y})=>{
  testEnv.NEXT_PUBLIC_SERVER_URL='http://127.0.0.1:35885';
  testEnv.NODE_ENV='development';
  const web=path.join(root,'apps/web');
  start(process.execPath,[path.join(web,'node_modules/next/dist/bin/next'),'dev','--webpack','--port','35886','--hostname','127.0.0.1'],web);
  const base='http://127.0.0.1:35886';
  for(let i=0;i<60;i++){
    const res=await fetch(base+'/login').catch(()=>null);
    if(res){assert.equal(res.status,200,'Next.js login page');break}
    await sleep(300);
  }
  start('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--no-first-run','--disable-gpu','--disable-background-networking','--remote-debugging-port=35887','--user-data-dir='+path.join(__dirname,'edge-test'),'about:blank'],__dirname);
  let target;
  for(let i=0;i<35;i++){const tabs=await fetch('http://127.0.0.1:35887/json/list').then(r=>r.json()).catch(()=>[]);target=tabs.find(t=>t.type==='page');if(target)break;await sleep(300)}
  assert.ok(target,'headless Edge available');
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  const pending=new Map();let id=0;
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id)pending.get(m.id)?.(m)};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,m=>{pending.delete(n);if(m.error)reject(Error(m.error.message));else resolve(m.result)});ws.send(JSON.stringify({id:n,method,params}))});
  const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  const wait=async(expr,label)=>{for(let i=0;i<180;i++){if(await evaluate(expr))return;await sleep(200)}throw Error(label)};
  const goto=async(p)=>{await send('Page.navigate',{url:base+p});await wait('location.pathname==='+JSON.stringify(p)+' && document.readyState==="complete"','navigation '+p)};
  const click=async(label)=>{const expr='[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+')';await wait(expr+'!=null',label+' button');await evaluate(expr+'.click()')};
  async function signIn(u){
    await wait('document.querySelector("#authEmail") && document.querySelector(".savedLink")?.textContent.includes("Sign in")','login hydrated');
    for(const [selector,value] of [['#authEmail',u.email],['#authPassword',u.password]]){
      await evaluate('document.querySelector('+JSON.stringify(selector)+').focus()');
      await send('Input.insertText',{text:value});
    }
    await evaluate('document.querySelector("form button[type=submit]").click()');
    await wait('document.body.innerText.includes("Sign out")','sign-in');
  }
  await goto('/login');await signIn(x);
  await goto('/practice/1');
  await wait('document.querySelector("#editor")?.value==="SELECT 1"','instructor draft loaded');
  await goto('/login');await click('Sign out');
  await signIn(y);
  await goto('/practice/1');
  await wait('document.querySelector(".savedLink")?.textContent.includes("Test second") && !!document.querySelector("#editor")','student workspace loaded');
  assert.notEqual(await evaluate('document.querySelector("#editor").value'),'SELECT 1');
  await goto('/admin');await wait('document.body.innerText.includes("Instructor access required")','student admin gate');
  await goto('/login');await click('Sign out');
  await goto('/admin');await wait('document.body.innerText.includes("Sign in required")','guest admin gate');
  ws.close();
  console.log('Passed browser sign-in, refresh, account switching, private drafts, admin gates and sign-out.');
};
