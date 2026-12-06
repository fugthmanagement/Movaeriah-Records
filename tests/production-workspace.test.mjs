import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../workspace.js',import.meta.url),'utf8');
const markup = readFileSync(new URL('../workspace.html',import.meta.url),'utf8');
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.hidden=false; this.disabled=false; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children=[...items]; }
  reset() {}
}
async function page(queueEnabled = true) {
  const nodes = new Map([...markup.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,new Element(id)]));
  const document = {getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
  const found = [];
  let claims = {}, changeAccount, authUser, forcedRefresh = 0;
  const sent = [];
  const firestoreSdk = {
    doc:(_,...segments)=>segments.join('/'), collection:(_,...segments)=>segments.join('/'),
    getDoc:async()=>({data:()=>({focus:'Artist'})}),
    setDoc:async(...args)=>sent.push(['setDoc',...args]), where:(...args)=>args,
    query:(...args)=>args, limit:count=>count, serverTimestamp:()=>123,
    getDocs:async q => (found.push(q), {docs:q[1][0] === 'status' && q[1][1] === '==' ? [{
      id:'request1',data:()=>({artistId:'originalArtist',status:'submitted',title:'Original song',notes:'Original stems'})
    }] : []})
  };
  const context = vm.createContext({
    document, URL, console, FormData:class { constructor(form){this.form=form;} get(key){return this.form[key];} },
    __mockAuth:{getAuth:()=>({currentUser:authUser})},
    __connect:async (onChange,_,services)=>{changeAccount=onChange; services({firestoreSdk});return {};}
  });
  const script = source.replace(/import \{connectAccount,bindResetForm\}[^\n]+/,'const connectAccount = __connect; const bindResetForm = ()=>{};')
    .replace(/import \{productionQueueEnabled\}[^\n]+/,`const productionQueueEnabled = ${queueEnabled};`)
    .replace(/await import\('https:[^']+'\)/,'__mockAuth');
  await vm.runInContext('(async()=>{'+script+'})()',context);
  return {nodes,found,sent, signIn: async (account=null,customClaims={})=>{
    claims=customClaims;
    authUser = account ? {uid:account.uid,email:account.email,getIdTokenResult:async force=>{
      if (force) forcedRefresh++;
      return {claims};
    }} : null;
    await changeAccount(account); },
    refresh: async customClaims=>{
      claims=customClaims;
      await nodes.get('refreshAccess').onclick({currentTarget:nodes.get('refreshAccess')});
      return forcedRefresh;
    },
    switchTo:async value=>nodes.get('role').onchange({target:{value}})};
}
test('signed-out state has no producer or artist data requests',async()=>{
  const x=await page(); await x.signIn();
  assert.equal(x.nodes.get('login').hidden,false);
  assert.equal(x.nodes.get('member').hidden,true);
  assert.equal(x.found.length,0);
});
test('self-selected producer focus never queries other artists’ requests', async()=>{
  const x=await page(); await x.signIn({uid:'self',email:'self@example.test',admin:false});
  await x.switchTo('Producer');
  assert.match(x.nodes.get('producerHelp').textContent,/approval is required/);
  assert.ok(x.found.every(q=>q[1][0]==='artistId' && q[1][2]==='self'));
});
test('trusted producer sees queue metadata but preview is not offered before claim', async()=>{
  const x=await page(); await x.signIn({uid:'trusted',email:'trusted@example.test',admin:false},{producer:true});
  await x.switchTo('Producer');
  assert.ok(x.found.some(q=>q[1][0]==='status' && q[1][2]==='submitted'));
  const entry=x.nodes.get('openList').children[0];
  assert.ok(entry.children.some(child=>child.textContent==='Claim request'));
  assert.ok(!entry.children.some(child=>child.textContent==='Load original audio'));
});
test('admin defaults to Admin and selecting Artist does not rewrite profile claims', async()=>{
  const x=await page(); await x.signIn({uid:'admin',email:'admin@example.test',admin:true},{admin:true});
  assert.equal(x.nodes.get('role').value,'Admin');
  assert.equal(x.nodes.get('adminDesk').hidden,false);
  await x.switchTo('Artist');
  assert.equal(x.nodes.get('upload').hidden,false);
  assert.equal(x.nodes.get('adminDesk').hidden,true);
  assert.equal(x.sent.length,0);
});

test('choosing Management cannot unlock admin even if browser account details claim it', async()=>{
  const x=await page(false);
  await x.signIn({uid:'standard',email:'standard@example.test',admin:true},{});
  await x.switchTo('Management');
  assert.match(x.nodes.get('roleHelp').textContent,/not an Admin role/);
  assert.match(x.nodes.get('accessSummary').textContent,/Standard account/);
  assert.equal(x.nodes.get('adminGenesis').hidden,true);
  assert.equal(x.nodes.get('queueUnavailable').hidden,false);
  assert.equal(x.nodes.get('upload').hidden,true);
  assert.equal(x.found.length,0);
});
test('refresh forces a Firebase token check and unlocks only on a trusted claim', async()=>{
  const x=await page(false);
  await x.signIn({uid:'owner',email:'owner@example.test',admin:false},{});
  assert.equal(await x.refresh({}),1);
  assert.match(x.nodes.get('accessRefreshStatus').textContent,/not been assigned/);
  assert.equal(x.nodes.get('adminGenesis').hidden,true);
  assert.equal(await x.refresh({admin:true}),2);
  assert.equal(x.nodes.get('role').value,'Admin');
  assert.match(x.nodes.get('accessRefreshStatus').textContent,/access verified/);
  assert.equal(x.nodes.get('adminGenesis').hidden,false);
  assert.equal(x.nodes.get('queueUnavailable').hidden,false);
  assert.equal(x.nodes.get('upload').hidden,true);
  assert.equal(x.found.length,0);
});
