// Only the explicitly enabled customer project is accepted. Never fall back to staff.
async function readCustomerConfig(){
 try{
  const response=await fetch(new URL('./customer-auth-config.json',import.meta.url),{cache:'no-store'});
  if(!response.ok)return null;
  const config=await response.json();
  if(config?.enabled!==true||!/^pressroom-customers(?:-[a-z0-9]+)*$/.test(config.projectId??'')||
   config.authDomain!==config.projectId+'.firebaseapp.com'||
   !/^1:\d+:web:[a-f0-9]+$/.test(config.appId??'')||
   !/^AIza[a-zA-Z0-9_-]{35}$/.test(config.apiKey??''))return null;
  const {projectId,authDomain,appId,apiKey}=config;
  return {projectId,authDomain,appId,apiKey};
 }catch{return null;}
}
const page=document.getElementById('customer-account');
const accountLink=document.querySelector('[data-customer-account]');
if(page||accountLink)void begin();
async function begin(){
 const config=await readCustomerConfig();
 if(accountLink)accountLink.hidden=!config;
 if(!page)return;
 const status=document.getElementById('account-status');
 const signin=document.getElementById('customer-sign-in');
 const signout=document.getElementById('customer-sign-out');
 const unavailable='Sign-in is not available right now.';
 if(!config){status.textContent=unavailable;return;}
 try{
  // Pinned official SDK. The editor does not import Firebase.
  const [{initializeApp},{getAuth,onAuthStateChanged,signInWithPopup,signOut,GoogleAuthProvider}]=await Promise.all([
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'),
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js')
  ]);
  const auth=getAuth(initializeApp(config,'pressroom-customers'));
  onAuthStateChanged(auth,user=>{
   status.textContent=user?'Signed in as '+(user.displayName||user.email||'a Pressroom customer')+'.':'Sign in with your Google account.';
   signin.hidden=Boolean(user);signout.hidden=!user;
  },()=>{signin.hidden=true;signout.hidden=true;status.textContent=unavailable;});
  signin.addEventListener('click',async()=>{
   signin.disabled=true;
   try{await signInWithPopup(auth,new GoogleAuthProvider());}
   catch(error){status.textContent=error?.code==='auth/popup-blocked'?'Allow pop-ups and try again.':'Could not sign in. Try again.';}
   finally{signin.disabled=false;}
  });
  signout.addEventListener('click',async()=>{
   signout.disabled=true;
   try{await signOut(auth);}
   catch{status.textContent='Could not sign out. Try again.';}
   finally{signout.disabled=false;}
  });
 }catch{status.textContent=unavailable;}
}
