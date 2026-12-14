const fs = require('fs');
const path = require('path');
const {spawn, execFileSync} = require('child_process');
const assert = require('node:assert/strict');
const root = path.dirname(__dirname);
const pass = fs.readFileSync(path.join(__dirname, 'pw'),'utf8');
const testEnv = {...process.env, PGUSER:'qrtest', PGPASSWORD:pass, PGHOST:'127.0.0.1', PGPORT:'55875',
  AUTH_SECRET:require('crypto').randomBytes(36).toString('hex'), NODE_ENV:'test', PORT:'35885',
  CORS_ORIGIN:'http://127.0.0.1:35886', DATABASE_URL:'postgres://qrtest:'+pass+'@127.0.0.1:55875/postgres',
  SANDBOX_DATABASE_URL:'postgres://qrtest:'+pass+'@127.0.0.1:55875/practice'};
const sleep = ms=>new Promise(r=>setTimeout(r,ms));
const run=(exe,args)=>execFileSync(exe,args,{env:testEnv,windowsHide:true,stdio:['ignore','pipe','pipe'],encoding:'utf8'});
const children=[];
const start=(exe,args,cwd)=>{const log=fs.openSync(path.join(__dirname,path.basename(exe)+'.log'),'a');const c=spawn(exe,args,{cwd,env:testEnv,windowsHide:true,stdio:['ignore',log,log]});children.push(c);return c};
const api='http://127.0.0.1:35885';
async function request(method,route,body,token,status){
  const res=await fetch(api+route,{method,headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  assert.equal(res.status,status,method+' '+route);
  return res.json();
}
async function main() {
  const pg=start('postgres.exe',['-D',path.join(__dirname,'db'),'-h','127.0.0.1','-p','55875'],__dirname);
  for(let i=0;i<50;i++){await sleep(200);if(pg.exitCode!==null) throw Error('test database exited');try{run('pg_isready.exe',['-q']);break}catch{}}
  for(const file of fs.readdirSync(path.join(root,'supabase/migrations')).sort()) run('psql.exe',['-d','postgres','-v','ON_ERROR_STOP=1','-f',path.join(root,'supabase/migrations',file)]);
  if(!run('psql.exe',['-At','-d','postgres','-c',"SELECT 1 FROM pg_database WHERE datname='practice'"]).trim()) {
    run('createdb.exe',['practice']);
    run('psql.exe',['-d','practice','-v','ON_ERROR_STOP=1','-f',path.join(root,'apps/web/public/downloads/campus-festival.txt')]);
  }
  const server=start(path.join(process.env.USERPROFILE,'.bun/bin/bun.exe'),['run','src/index.ts'],path.join(root,'apps/server'));
  for(let i=0;i<60;i++){await sleep(250);if(server.exitCode!==null)throw Error('API exited');if(await fetch(api+'/health').then(r=>r.ok).catch(()=>false))break}
  const suffix=Date.now(); const account=n=>({email:n+suffix+'@example.test',fullName:'Test '+n,password:'disposable-password'});
  const x=account('student'),y=account('second');
  const a=await request('POST','/api/auth/register',{...x,role:'instructor'},null,201);
  assert.equal(a.user.role,'student');
  const b=await request('POST','/api/auth/register',y,null,201);
  await request('POST','/api/auth/register',{...x,email:x.email.toUpperCase()},null,409);
  await request('POST','/api/auth/login',{...x,password:'wrong'},null,401);
  assert.equal((await request('POST','/api/auth/login',{...x,email:x.email.toUpperCase()},null,200)).user.id,a.user.id);
  assert.equal((await request('GET','/api/auth/me',null,a.token,200)).user.id,a.user.id);
  await request('GET','/api/auth/me',null,null,401);
  await request('GET','/api/admin/overview',null,a.token,403);
  const progress='/api/progress/'+a.user.id;
  const entry={problemId:1,completed:true,draftSql:'SELECT 1',notes:'private note'};
  await request('PUT',progress,{entries:[entry]},a.token,200);
  assert.equal((await request('GET',progress,null,a.token,200)).notes['1'],entry.notes);
  await request('GET',progress,null,b.token,403);
  await request('PUT',progress,{entries:[entry]},b.token,403);
  await request('GET','/trpc/admin.overview',null,b.token,403);
  await request('GET','/trpc/auth.me',null,a.token,200);
  const sql=await request('POST','/api/sql/execute',{query:'SELECT count(*) FROM public.track'},b.token,200);
  assert.equal(sql.ok,true,'sample SQL');
  const isolated=await request('POST','/api/sql/execute',{query:"SELECT to_regclass('public.app_users') IS NULL AS isolated"},b.token,200);
  assert.deepEqual(isolated.sets[0].rows,[['true']]);
  assert.match(a.user.id,/^[a-f0-9-]{36}$/);
  run('psql.exe',['-d','postgres','-c',"UPDATE app_users SET role='instructor' WHERE user_id='"+a.user.id+"'"]);
  await request('GET','/api/admin/overview',null,a.token,200);
  await request('PUT','/api/admin/users/'+a.user.id+'/role',{role:'student'},a.token,400);
  await request('PUT','/api/admin/users/'+b.user.id+'/role',{role:'instructor'},a.token,200);
  await request('GET','/api/admin/overview',null,b.token,200);
  await request('PUT','/api/admin/users/'+b.user.id+'/role',{role:'student'},a.token,200);
  await request('GET','/api/admin/overview',null,b.token,403);
  console.log('Passed live REST, tRPC, workspace isolation, practice SQL and role-change checks.');
  if(process.argv.includes('--browser')) await require('./browser.cjs')({root,start,sleep,testEnv,request,x,y,a,b});
}
main().catch(e=>{console.error(String(e.message).split('\n')[0].replaceAll(pass,'[redacted]'));process.exitCode=1}).finally(()=>{
  for(const child of children.reverse()) {if(child.spawnfile!=='postgres.exe')child.kill();}
  try{run('pg_ctl.exe',['-D',path.join(__dirname,'db'),'-m','fast','-w','stop'])}catch{}
});
