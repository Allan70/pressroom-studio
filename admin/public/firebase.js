// Firebase REST keeps credentials and tokens out of Pressroom's Worker and browser storage.
export function startFirebase({apiKey}, onSession) {
  const form=document.getElementById('signinForm'), error=document.getElementById('authError'), out=document.getElementById('signout');
  let session=null, generation=0, pendingRefresh;
  function signOut(){generation++;session=null;pendingRefresh=null;out.hidden=true;onSession(null);}
  async function getToken(){
    if(!session)throw Error('Sign in again.');
    if(session.until>Date.now()+60000)return session.id;
    if(!pendingRefresh){
      const g=generation;
      pendingRefresh=(async()=>{
        try {
          const res=await fetch('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(apiKey),{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:session.refresh})});
          if(!res.ok)throw Error('Sign in again.');
          const d=await res.json();if(g!==generation)throw Error('Sign in again.');
          session={id:d.id_token,refresh:d.refresh_token,until:Date.now()+Number(d.expires_in)*1000};return session.id;
        }catch(error){if(g===generation)signOut();throw error;}finally{if(g===generation)pendingRefresh=null;}
      })();
    }return pendingRefresh;
  }
  form.onsubmit=async e=>{
    e.preventDefault();const data=new FormData(form), submit=form.querySelector('button');submit.disabled=true;error.textContent='';
    try{
      const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:data.get('email'),password:data.get('password'),returnSecureToken:true})});
      if(!res.ok)throw Error('Could not sign in. Check your email and password.');
      const d=await res.json();
      const check=await fetch('/api/session',{headers:{Authorization:'Bearer '+d.idToken,'X-Pressroom-Console':'1'}});
      if(!check.ok)throw Error(check.status===503?'Staff sign-in is not available right now.':'This verified account is not approved for Pressroom admin.');
      generation++;session={id:d.idToken,refresh:d.refreshToken,until:Date.now()+Number(d.expiresIn)*1000};
      out.hidden=false;onSession(getToken);
    }catch(err){error.textContent=err.message;}finally{form.elements.password.value='';submit.disabled=false;}
  };
  out.onclick=signOut;
  signOut();
  return {signOut};
}
