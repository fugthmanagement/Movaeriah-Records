import test from 'node:test';
import assert from 'node:assert/strict';
import {changePassword,requestPasswordReset,RESET_NOTICE} from '../account.js';

test('reset returns the same notice for an existing, unknown, disabled or throttled account', async () => {
  const auth={};
  for (const code of [null,'auth/user-not-found','auth/user-disabled','auth/invalid-credential','auth/too-many-requests']) {
    let used;
    const sdk = {sendPasswordResetEmail:async (instance,email)=>{
      assert.equal(instance,auth);
      used=email;
      if (code) throw Object.assign(new Error(code),{code});
    }};
    assert.equal(await requestPasswordReset(sdk,auth,' nobody@example.test '),RESET_NOTICE);
    assert.equal(used,'nobody@example.test');
  }
});
test('reset sanitizes unexpected errors', async () => {
  await assert.rejects(requestPasswordReset({sendPasswordResetEmail:async()=>{
    throw Object.assign(new Error('Raw Firebase error with address'),{code:'auth/network-request-failed'});
  }},{},'owner@example.test'),/^Error: Password reset is temporarily unavailable/);
});
function scenario() {
  const user={email:'owner@example.test'};
  const auth={currentUser:user};
  const seen=[];
  const sdk={
    EmailAuthProvider:{credential(email,password){seen.push(['credential',email,password]);return 'credential';}},
    async reauthenticateWithCredential(who,credential){seen.push(['reauth',who,credential]);},
    async updatePassword(who,next){seen.push(['update',who,next]);}
  };
  return {auth,user,sdk,seen};
}
test('change authenticates current password before updating', async()=>{
  const {auth,user,sdk,seen}=scenario();
  await changePassword(sdk,auth,'old secret','new secret');
  assert.deepEqual(seen,[['credential',user.email,'old secret'],['reauth',user,'credential'],['update',user,'new secret']]);
});
test('wrong password and a session switch never write a new password', async()=>{
  const {auth,sdk,seen}=scenario();
  sdk.reauthenticateWithCredential=async()=>{throw Object.assign(new Error('raw'),{code:'auth/invalid-credential'});};
  await assert.rejects(changePassword(sdk,auth,'wrong one','new secret'),/Current password didn.t match/);
  sdk.reauthenticateWithCredential=async()=>{auth.currentUser={email:'other@example.test'};};
  await assert.rejects(changePassword(sdk,auth,'old secret','new secret'),/sign-in changed/);
  assert.ok(!seen.some(x=>x[0]==='update'));
});
