// Keep the Firebase session in memory; a Google identity is not staff approval.
import * as sdk from './firebase.bundle.js';

export function startFirebase(config,onSession,{firebase=sdk,doc=document,request=fetch}={}) {
 const button=doc.getElementById('googleSignin');
 const error=doc.getElementById('authError');
 const logout=doc.getElementById('signout');
 const auth=firebase.initializeAuth(firebase.initializeApp(config),{
  persistence:firebase.inMemoryPersistence,
  popupRedirectResolver:firebase.browserPopupRedirectResolver,
 });
 let approved=null,generation=0;
 function clear(){generation++;approved=null;logout.hidden=true;onSession(null);}
 async function signOut(){clear();await firebase.signOut(auth);}
 function readSession(user,attempt){
  return async()=> {
   if(generation!==attempt||approved!==user||auth.currentUser!==user)throw Error('Sign in again.');
   const token=await user.getIdToken();
   if(generation!==attempt||approved!==user)throw Error('Sign in again.');
   return token;
  };
 }
 button.onclick=async()=>{
  if(button.disabled)return;
  button.disabled=true;error.textContent='';
  const attempt=++generation;
  try{
   const {user}=await firebase.signInWithPopup(auth,new firebase.GoogleAuthProvider());
   const token=await user.getIdToken();
   const check=await request('/api/session',{headers:{Authorization:'Bearer '+token,'X-Pressroom-Console':'1'}});
   if(!check.ok)throw Error(check.status===503?'Staff sign-in is unavailable right now.':'This account is not approved for Pressroom admin.');
   if(generation!==attempt||auth.currentUser!==user)return;
   approved=user;logout.hidden=false;onSession(readSession(user,attempt));
  }catch(err){
   if(generation!==attempt)return;
   clear();
   await firebase.signOut(auth).catch(()=>{});
   const messages={
    'auth/popup-closed-by-user':'Sign-in was cancelled.',
    'auth/popup-blocked':'Allow the Google sign-in pop-up and try again.',
    'auth/unauthorized-domain':'Google sign-in is not configured for this site.',
   };
   error.textContent=messages[err.code]||(String(err.message).startsWith('This account')||String(err.message).startsWith('Staff sign-in')?err.message:'Could not sign in. Try again.');
  }finally{button.disabled=false;}
 };
 logout.onclick=()=>void signOut().catch(()=>{});
 clear();
 return {signOut};
}
