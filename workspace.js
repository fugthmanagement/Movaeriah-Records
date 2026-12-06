import {connectAccount,bindResetForm} from './account.js';
import {productionQueueEnabled} from './workspace-rollout.mjs';
const $ = id => document.getElementById(id);
const roles = ['Artist','Producer','Songwriter','Composer','Management'];
const MAX = 50 * 1024 * 1024;
let client, sdk, authSdk, user, role, focus, generation = 0, drawing = 0;
const media = new Set();
const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
function status(message) { $('status').textContent = message; }
function failure(error) {
  if (error.code === 'permission-denied' || error.code === 'storage/unauthorized')
    return 'Access blocked. Check the account permissions and whether the workspace Firebase rules are deployed.';
  if (String(error.code).startsWith('auth/')) return 'Could not sign in or create the account. Check your credentials and try again.';
  return error.message || 'Something went wrong. Please retry.';
}
function resetLists() {
  for (const src of media) URL.revokeObjectURL(src);
  media.clear();
  ['ownList','openList','workList','adminList'].forEach(id => $(id).replaceChildren());
}
function fillRoles(node, values, selected) {
  node.replaceChildren(...values.map(value => {
    const opt = el('option', value || 'Choose your focus');
    opt.value = value;
    if (!value) opt.disabled = true;
    return opt;
  }));
  node.value = selected;
}
fillRoles($('signupRole'), roles, 'Artist');
const ref = id => sdk.firestoreSdk.doc(sdk.db,'productionRequests',id);
const path = (id,file) => sdk.storageSdk.ref(sdk.storage,'productionRequests/' + id + '/' + file);
const profile = uid => sdk.firestoreSdk.doc(sdk.db,'users',uid,'label','settings');
const timestamp = () => sdk.firestoreSdk.serverTimestamp();
function validAudio(file) {
  if (!file || !file.type.startsWith('audio/') || file.size < 1 || file.size >= MAX)
    throw new Error('Select an audio file under 50 MB.');
}
function action(label, fn, secondary = true) {
  const button = el('button',label);
  button.type = 'button';
  if (secondary) button.className = 'secondary';
  button.onclick = async () => {
    button.disabled = true;
    try { await fn(button); } catch (error) { status(failure(error)); }
    finally { button.disabled = false; }
  };
  return button;
}
function attachPreview(card, id, file, label) {
  card.append(action(label, async button => {
    const view = drawing;
    const blob = await sdk.storageSdk.getBlob(path(id,file),MAX);
    if (view !== drawing || !button.isConnected) return;
    const src = URL.createObjectURL(blob);
    media.add(src);
    const audio = el('audio');
    audio.controls = true;
    audio.src = src;
    button.replaceWith(audio);
  }));
}
async function updateRequest(id, state) {
  await sdk.firestoreSdk.updateDoc(ref(id),{...state,updatedAt:timestamp()});
  await draw();
}
function decorate(item, kind) {
  const data = item.data();
  const card = el('article');
  const notes = data.notes;
  card.append(el('h3',data.title),el('p', data.status[0].toUpperCase()+data.status.slice(1)),el('p',notes));
  if (kind === 'own' || kind === 'assigned' || (kind === 'admin' && data.status !== 'withdrawn')) attachPreview(card,item.id,'source','Load original audio');
  if (data.status === 'delivered') attachPreview(card,item.id,'result','Load produced audio');
  if (kind === 'own' && data.status === 'submitted') card.append(action('Withdraw from queue', ()=>updateRequest(item.id,{status:'withdrawn'})));
  if (kind === 'own' && data.status === 'draft') card.append(action('Delete unfinished submission', async ()=>{
    try { await sdk.storageSdk.deleteObject(path(item.id,'source')); }
    catch (e) { if(e.code !== 'storage/object-not-found') throw e; }
    await sdk.firestoreSdk.deleteDoc(ref(item.id)); await draw();
  }));
  if (kind === 'open' && data.artistId !== user.uid) card.append(action('Claim request', async ()=>{
    const uid = user.uid;
    await sdk.firestoreSdk.runTransaction(sdk.db,async transaction=>{
      const snap = await transaction.get(ref(item.id));
      if (!snap.exists() || snap.data().status !== 'submitted') throw new Error('This request is no longer available.');
      transaction.update(ref(item.id),{status:'claimed',producerId:uid,updatedAt:timestamp()});
    });
    await draw();
  },false));
  if (kind === 'assigned' && data.status === 'claimed') {
    const form = el('form'), label = el('label','Produced audio (under 50 MB)'), file = el('input');
    file.type = 'file'; file.accept = 'audio/*'; file.required = true;
    label.append(file);
    const submit = el('button','Deliver to artist');
    form.append(label,submit);
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        validAudio(file.files[0]);
        await sdk.storageSdk.uploadBytes(path(item.id,'result'),file.files[0],{contentType:file.files[0].type});
        await updateRequest(item.id,{status:'delivered'});
        status('Produced audio delivered privately.');
      } catch (e) { status(failure(e)); }
      finally { submit.disabled = false; }
    };
    card.append(form);
  }
  return card;
}
function renderAccess() {
  $('roleLabel').textContent = user.admin ? 'Preview workspace as' : 'Work focus';
  $('roleHelp').textContent = user.admin
    ? 'Admin is your default. Previewing another view doesn’t change your permissions.'
    : role === 'Management'
      ? 'Management is a work focus, not an Admin role. A label owner must approve access separately.'
      : 'Your work focus changes this view, not your access.';
  $('accessSummary').textContent = user.admin
    ? 'Account access: Label admin'
    : user.producer
      ? 'Account access: Approved producer'
      : 'Account access: Standard account. No label admin access is assigned.';
}
async function draw() {
  const view = ++drawing;
  resetLists();
  if (!user) return;
  const current = user;
  renderAccess();
  $('queueUnavailable').hidden = productionQueueEnabled;
  const artistView = ['Artist','Songwriter','Composer'].includes(role);
  $('upload').hidden = !artistView;
  $('mine').hidden = role === 'Admin';
  $('producer').hidden = role !== 'Producer';
  $('adminDesk').hidden = role !== 'Admin' || !current.admin;
  if ($('adminGenesis')) $('adminGenesis').hidden = !current.admin;
  if (!productionQueueEnabled) {
    for (const id of ['upload','mine','producer','adminDesk']) $(id).hidden = true;
    return;
  }
  const {collection, query, where, limit, getDocs} = sdk.firestoreSdk;
  const jobs = collection(sdk.db,'productionRequests');
  const list = async (target,kind,field,operator,value) => {
    try {
      const rows = await getDocs(query(jobs,where(field,operator,value),limit(60)));
      if (view !== drawing) return;
      const docs = [...rows.docs].sort((a,b)=>(b.data().createdAt?.seconds||0)-(a.data().createdAt?.seconds||0));
      $(target).replaceChildren(...(docs.length ? docs.map(item => decorate(item,kind)) : [el('p','No requests here yet.')]));
    } catch (e) { if (view === drawing) $(target).append(el('p',failure(e))); }
  };
  const views = [];
  if (role !== 'Admin') views.push(list('ownList','own','artistId','==',current.uid));
  if (role === 'Producer') {
    const allowed = current.producer || current.admin;
    $('producerHelp').textContent = allowed
      ? 'Claim a request to access its audio. Deliver the result privately to the artist.'
      : 'Producer focus is saved. Label approval is required before you can access submitted recordings.';
    if (allowed) views.push(list('openList','open','status','==','submitted'),list('workList','assigned','producerId','==',current.uid));
  }
  if (role === 'Admin' && current.admin) views.push(list('adminList','admin','status','in',['submitted','claimed','delivered','withdrawn']));
  await Promise.all(views);
}
async function changeAccount(account) {
  const priorUid = user?.uid;
  const priorAdmin = user?.admin;
  const priorRole = role;
  if (priorUid && account?.uid !== priorUid) {
    $('changePasswordForm').reset();
    $('changePasswordStatus').textContent = '';
    $('passwordSettings').open = false;
    $('accessRefreshStatus').textContent = '';
  }
  if (account) {
    $('resetPasswordForm').reset();
    $('resetPasswordStatus').textContent = '';
  }
  const rev = ++generation;
  drawing++;
  resetLists();
  user = null;
  $('member').hidden = true;
  $('login').hidden = !!account;
  if (!account) { status('Sign in to open your production workspace.'); return; }
  const token = await authSdk.getAuth().currentUser?.getIdTokenResult();
  if (rev !== generation) return;
  user = {...account,admin:token?.claims.admin === true,producer:token?.claims.producer === true};
  focus = '';
  try {
    const settings = await sdk.firestoreSdk.getDoc(profile(account.uid));
    if (rev !== generation) return;
    focus = settings.data()?.focus || '';
  } catch (e) { if (rev !== generation) return; status(failure(e)); }
  const allowed = user.admin ? ['Admin',...roles] : ['',...roles];
  role = user.admin ? (priorUid === user.uid && priorAdmin && allowed.includes(priorRole) ? priorRole : 'Admin') : focus;
  fillRoles($('role'),allowed,role);
  $('who').textContent = account.email + (user.admin ? ' · Label admin' : '');
  $('member').hidden = false;
  if (globalThis.location?.hash === '#passwordSettings') $('passwordSettings').open = true;
  if (focus || user.admin) status('Signed in.');
  else status('Choose your focus to start.');
  await draw();
}
$('role').onchange = async event => {
  if (!user) return;
  const choice = event.target.value;
  if (!user.admin) {
    try { await sdk.firestoreSdk.setDoc(profile(user.uid),{focus:choice}); }
    catch(e) { event.target.value = role; status(failure(e)); return; }
  }
  role = choice;
  await draw();
};
$('refreshAccess').onclick = async event => {
  const button = event.currentTarget;
  const auth = authSdk?.getAuth();
  const session = auth?.currentUser;
  if (button.disabled || !session || session.uid !== user?.uid) return;
  const report = message => {
    if (auth.currentUser?.uid === session.uid) $('accessRefreshStatus').textContent = message;
  };
  button.disabled = true;
  report('Checking account access…');
  try {
    const token = await session.getIdTokenResult(true);
    if (auth.currentUser?.uid !== session.uid) return;
    await changeAccount({uid:session.uid,email:session.email || ''});
    report(token.claims.admin === true
      ? 'Account refreshed. Label admin access verified.'
      : 'Account refreshed. Label admin access has not been assigned.');
  } catch {
    report('Could not refresh account access. Sign out and back in to retry.');
  } finally {
    button.disabled = false;
  }
};
$('signout').onclick = async () => { try { await client.signOut(); } catch(e) { status(failure(e)); } };
$('credentials').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const submit = event.submitter;
  if (!client) return;
  submit.disabled = true;
  try {
    if (submit.value === 'signup') {
      const result = await client.createAccount(fields.get('email'),fields.get('password'));
      await sdk.firestoreSdk.setDoc(profile(result.user.uid),{focus: fields.get('role')});
      await changeAccount({uid:result.user.uid,email:result.user.email,admin:false});
    } else await client.signIn(fields.get('email'),fields.get('password'));
    form.reset();
  } catch (e) { status(failure(e)); }
  finally { submit.disabled = false; }
};
bindResetForm($('resetPasswordForm'), () => client, message => { $('resetPasswordStatus').textContent = message; });
$('changePasswordForm').onsubmit = async event => {
  event.preventDefault();
  const uid = user?.uid;
  if (!uid || !client) return;
  const form = event.currentTarget;
  const submit = event.submitter ?? form.querySelector('button');
  if (submit.disabled) return;
  const fields = new FormData(form);
  const report = message => {
    if (user?.uid === uid || authSdk.getAuth().currentUser?.uid === uid) $('changePasswordStatus').textContent = message;
  };
  if (fields.get('next') !== fields.get('confirmation')) {
    report('The new passwords don’t match.');
    return;
  }
  submit.disabled = true;
  try {
    await client.changePassword(fields.get('current'), fields.get('next'));
    report('Password updated.');
  } catch (error) {
    report(error.message || 'Password couldn’t be changed.');
  } finally {
    form.reset();
    submit.disabled = false;
  }
};
$('request').onsubmit = async event => {
  event.preventDefault();
  if (!user || !productionQueueEnabled) return;
  const form = event.currentTarget, submit = event.submitter;
  const input = new FormData(form);
  const title = input.get('title').trim(), notes = input.get('notes').trim(), file = input.get('audio');
  const uid = user.uid;
  submit.disabled = true;
  try {
    if (!title) throw new Error('Enter a project title.');
    validAudio(file);
    const {addDoc, collection, updateDoc} = sdk.firestoreSdk;
    const job = await addDoc(collection(sdk.db,'productionRequests'),{
      artistId:uid,producerId:'',title,notes,status:'draft',createdAt:timestamp(),updatedAt:timestamp()
    });
    status('Saving your private recording…');
    await sdk.storageSdk.uploadBytes(path(job.id,'source'),file,{contentType:file.type});
    await updateDoc(job,{status:'submitted',updatedAt:timestamp()});
    form.reset();
    status('Submitted. The recording is not public.');
    await draw();
  } catch (e) { status(failure(e)); await draw(); }
  finally { submit.disabled = false; }
};
try {
  authSdk = await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js');
  client = await connectAccount(changeAccount, e => status(failure(e)), value => { sdk = value; });
} catch (e) { status(failure(e)); }
