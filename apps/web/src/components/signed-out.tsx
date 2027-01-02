import { AgentIcon, AGENTS, type Agent } from './parts.tsx';
import { Icon } from './icon.tsx';

/** In place of every screen that wants a sign-in, the same on each (APP-315). The sign-in itself is Cloudflare's own page: a full load leads to it. */
export const SignedOut = () => (
  <section className="signin" role="alert">
    <div className="signin-ring" aria-hidden="true">{(Object.keys(AGENTS) as Agent[]).map(a => <span key={a}><AgentIcon agent={a} size={24} /></span>)}<b><Icon name="logo" size={46} /></b></div>
    <h1>You are signed out.</h1>
    <p>Pentad asks for your sign-in about once a day, so that a lost phone does not stay open.</p>
    <button type="button" className="btn primary block" onClick={() => window.location.reload()}>Sign in</button>
    <p className="signin-how">A code comes to your email. There is no password.</p>
  </section>
);
