export function isLocalSandboxAuthBypassEnabled(env=process.env) {
  if(env.DEV_AUTH_BYPASS!=='true'||env.NODE_ENV==='production'||env.MONO_ENV!=='sandbox')return false;
  try{return ['localhost','127.0.0.1','::1'].includes(new URL(env.DATABASE_URL||'').hostname);}catch{return false;}
}
