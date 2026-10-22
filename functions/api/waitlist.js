// Cloudflare Pages Function: POST /api/waitlist
// Stores only { email, joined } in the KV namespace bound as WAITLIST. No IP, no user agent.
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

export async function onRequestPost({ request, env }) {
  const back = (path) => Response.redirect(new URL(path, request.url).toString(), 303);
  let form;
  try { form = await request.formData(); } catch { return back('/join-error'); }
  if (form.get('website')) return back('/thanks');            // honeypot: pretend success to bots
  const email = String(form.get('email') || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return back('/join-error');
  if (!env.WAITLIST) return back('/join-error');               // KV not bound yet
  const key = 'email:' + email;
  if (!(await env.WAITLIST.get(key))) {
    await env.WAITLIST.put(key, JSON.stringify({ email, joined: new Date().toISOString().slice(0, 10) }));
  }
  return back('/thanks');
}

