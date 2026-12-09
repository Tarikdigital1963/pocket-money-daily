import { useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, supabase } from './supabase';
import { messages } from './i18n';

const money = (value, currency, locale) => new Intl.NumberFormat(locale === 'ar' ? 'ar-MA' : locale === 'en' ? 'en-GB' : 'fr-MA', { style:'currency', currency, maximumFractionDigits:2 }).format(Number(value || 0));
const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
const monthEnd = () => new Date(new Date().getFullYear(), new Date().getMonth()+1, 1).toISOString();
const todayStart = () => new Date(new Date().getFullYear(),new Date().getMonth(),new Date().getDate()).toISOString();
const dayCount = () => Math.max(1, Math.ceil((new Date(new Date().getFullYear(),new Date().getMonth()+1,1)-new Date())/86400000));
const APP_URL = 'https://pocket-money-daily.vercel.app';
const categories = ['Food','Transport','Housing','Health','Personal','Bills','Leisure','Other'];
const categoryLabel = (c,t) => ({Food:t.food,Transport:t.transport,Housing:t.fixed,Health:t.needs,Personal:t.needs,Bills:t.fixed,Leisure:t.extras,Other:t.category}[c] || c);

export default function App() {
  const [lang,setLang] = useState(localStorage.getItem('pm-lang') || 'fr');
  const [currency,setCurrency] = useState(localStorage.getItem('pm-currency') || 'MAD');
  const [session,setSession] = useState(null);
  const [authMode,setAuthMode] = useState('login');
  const [auth,setAuth] = useState({email:'',password:'',name:''});
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [showResend,setShowResend] = useState(false);
  const [tab,setTab] = useState('dashboard');
  const [transactions,setTransactions] = useState([]);
  const [goals,setGoals] = useState([]);
  const [plan,setPlan] = useState(null);
  const [form,setForm] = useState({kind:'expense',amount:'',description:'',category:'Food'});
  const [budgetForm,setBudgetForm] = useState({monthly_income:'',fixed_remaining:'',savings_target:''});
  const [goalForm,setGoalForm] = useState({title:'',target_amount:''});
  const [installPrompt,setInstallPrompt] = useState(null);
  const [loading,setLoading] = useState(true);
  const t = messages[lang] || messages.fr;
  const rtl = lang === 'ar';

  useEffect(() => {
    localStorage.setItem('pm-lang',lang);
    document.documentElement.lang=lang;
    document.documentElement.dir=rtl?'rtl':'ltr';
  },[lang,rtl]);
  useEffect(() => { localStorage.setItem('pm-currency',currency); },[currency]);
  useEffect(() => {
    if (!session?.user?.id || !supabase) return;
    supabase.from('profiles').upsert({id:session.user.id,display_name:session.user.user_metadata?.display_name || session.user.email?.split('@')[0] || null,preferred_language:lang,preferred_currency:currency},{onConflict:'id'}).then(({error})=>{if(error) setNotice(error.message);});
  },[lang,currency,session?.user?.id]);
  useEffect(() => {
    const handler = e => { e.preventDefault(); setInstallPrompt(e); };
    window.addEventListener('beforeinstallprompt',handler);
    return () => window.removeEventListener('beforeinstallprompt',handler);
  },[]);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false);});
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event,next)=>{setSession(next);});
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(() => { if(session?.user) loadData(); else {setTransactions([]);setGoals([]);setPlan(null);} },[session?.user?.id]);
  async function loadData() {
    setLoading(true);
    const uid=session.user.id;
    const [tx,g,b,p] = await Promise.all([
      supabase.from('transactions').select('*').eq('user_id',uid).order('occurred_at',{ascending:false}).limit(200),
      supabase.from('savings_goals').select('*').eq('user_id',uid).order('created_at',{ascending:false}),
      supabase.from('budget_plans').select('*').eq('user_id',uid).maybeSingle(),
      supabase.from('profiles').select('*').eq('id',uid).maybeSingle()
    ]);
    if(tx.error||g.error||b.error) setNotice(tx.error?.message||g.error?.message||b.error?.message||'');
    setTransactions(tx.data||[]);setGoals(g.data||[]);setPlan(b.data||null);
    if(b.data) setBudgetForm({monthly_income:b.data.monthly_income||'',fixed_remaining:b.data.fixed_remaining||'',savings_target:b.data.savings_target||''});
    if(p.data?.preferred_currency) setCurrency(p.data.preferred_currency);
    if(p.data?.preferred_language) setLang(p.data.preferred_language);
    setLoading(false);
  }
  async function authenticate(e) {
    e.preventDefault();
    if (!supabase) { setNotice(t.setupText); return; }
    setBusy(true);setNotice('');setShowResend(false);
    try {
      if(authMode==='signup') {
        const {data,error}=await Promise.race([supabase.auth.signUp({
          email:auth.email.trim(),
          password:auth.password,
          options:{
            data:{display_name:auth.name.trim()},
            emailRedirectTo:APP_URL
          }
        }),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Le serveur ne répond pas. Réessayez dans un instant.')),15000))]);
        if(error) throw error;
        if(data.session && data.user) {
          await supabase.from('profiles').upsert({id:data.user.id,display_name:auth.name.trim(),preferred_language:lang,preferred_currency:currency},{onConflict:'id'});
        }
        setNotice(t.confirmEmail);
      } else {
        const {error}=await Promise.race([supabase.auth.signInWithPassword({email:auth.email.trim(),password:auth.password}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Le serveur ne répond pas. Réessayez dans un instant.')),15000))]);
        if(error) throw error;
      }
    } catch(err) {
      const code=err?.code||'';
      const message=err?.message||t.error;
      if(code==='email_not_confirmed'||message.toLowerCase().includes('email not confirmed')) setShowResend(true);
      setNotice(message);
    } finally {setBusy(false);}
  }
  async function resendConfirmation() {
    if (!supabase) { setNotice(t.setupText); return; }
    if (!auth.email.trim()) { setNotice(t.email); return; }
    setBusy(true);setNotice('');setShowResend(false);
    try {
      const result = await Promise.race([
        supabase.auth.resend({
          type:'signup',
          email:auth.email.trim(),
          options:{emailRedirectTo:APP_URL}
        }),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('Délai dépassé. Vérifiez votre connexion puis réessayez.')),15000))
      ]);
      if(result.error) throw result.error;
      setNotice(t.resendSent);
    } catch(err) {
      setNotice(err?.message||t.error);
      setShowResend(true);
    } finally { setBusy(false); }
  }
  async function oauth(provider) {
    setBusy(true);setNotice('');setShowResend(false);
    const {error}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo:APP_URL}});
    if(error){setNotice(error.message);setBusy(false);}
  }
  async function signOut(){await supabase.auth.signOut();setTab('dashboard');}
  async function addTransaction(e) {
    e.preventDefault(); if(!session?.user)return;
    const amount=Number(form.amount);
    if(!amount||amount<=0){setNotice(t.amount);return;}
    setBusy(true);
    const {error}=await supabase.from('transactions').insert({user_id:session.user.id,kind:form.kind,amount,currency,description:form.description.trim()||categoryLabel(form.category,t),category:form.category});
    if(error)setNotice(error.message);else{setForm({kind:'expense',amount:'',description:'',category:'Food'});setNotice('');await loadData();}
    setBusy(false);
  }
  async function savePlan(e) {
    e.preventDefault();const values={user_id:session.user.id,monthly_income:Number(budgetForm.monthly_income)||0,fixed_remaining:Number(budgetForm.fixed_remaining)||0,savings_target:Number(budgetForm.savings_target)||0,currency,period_start:new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10),period_end:new Date(new Date().getFullYear(),new Date().getMonth()+1,0).toISOString().slice(0,10)};
    if(values.fixed_remaining+values.savings_target>values.monthly_income){setNotice(t.budgetError);return;}
    setBusy(true);const {error}=await supabase.from('budget_plans').upsert(values,{onConflict:'user_id'});
    setNotice(error?.message||'');if(!error)await loadData();setBusy(false);
  }
  async function addGoal(e) {
    e.preventDefault();const target=Number(goalForm.target_amount);if(!target||target<=0)return;
    setBusy(true);const {error}=await supabase.from('savings_goals').insert({user_id:session.user.id,title:goalForm.title.trim()||t.goalTitle,target_amount:target,currency,current_amount:0});
    setNotice(error?.message||'');if(!error){setGoalForm({title:'',target_amount:''});await loadData();}setBusy(false);
  }
  async function updateGoal(goal) {
    const raw=window.prompt(t.saved, String(goal.current_amount||0));if(raw===null)return;
    const amount=Number(raw);if(!Number.isFinite(amount)||amount<0||amount>Number(goal.target_amount))return;
    const {error}=await supabase.from('savings_goals').update({current_amount:amount}).eq('id',goal.id);
    if(error)setNotice(error.message);else await loadData();
  }
  async function deleteTransaction(id){if(!window.confirm(t.delete+'?'))return;const {error}=await supabase.from('transactions').delete().eq('id',id);if(error)setNotice(error.message);else await loadData();}
  async function install(){if(!installPrompt){setNotice(lang==='fr'?'Ouvrez le menu de votre navigateur puis choisissez « Ajouter à l’écran d’accueil ».':lang==='ar'?'افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية».':'Open your browser menu and choose “Add to Home screen”.');return;}await installPrompt.prompt();setInstallPrompt(null);}
  const monthTx=useMemo(()=>transactions.filter(x=>x.occurred_at>=monthStart()&&x.occurred_at<monthEnd()),[transactions]);
  const income=monthTx.filter(x=>x.kind==='income').reduce((s,x)=>s+Number(x.amount),0);
  const expenses=monthTx.filter(x=>x.kind==='expense').reduce((s,x)=>s+Number(x.amount),0);
  const spentToday=transactions.filter(x=>x.kind==='expense'&&x.occurred_at>=todayStart()).reduce((s,x)=>s+Number(x.amount),0);
  const plannedIncome=Number(plan?.monthly_income||income);
  const available=Math.max(0,plannedIncome-Number(plan?.fixed_remaining||0)-Number(plan?.savings_target||0));
  const left=Math.max(0,available-expenses);
  const daily=left/dayCount();
  const allocation=[['food',.50],['transport',.20],['needs',.15],['reserve',.10],['extras',.05]];
  const suggestions=allocation.map(([key,share])=>({key,amount:daily*share}));
  const coachMessage=!plan?t.noPlan:spentToday>daily?t.overspend:t.onTrack;
  const fmt=v=>money(v,currency,lang);
  if(loading) return <div className="loading-screen">{t.loading}</div>;
  if(!isSupabaseConfigured) return <main className="setup-screen"><div className="brand-mark">P</div><h1>{t.setup}</h1><p>{t.setupText}</p><code>VITE_SUPABASE_URL<br/>VITE_SUPABASE_ANON_KEY</code><p>Projet Supabase : <strong>smart-money</strong></p></main>;
  if(!session) return <main className="auth-wrap">
    <section className="auth-card">
      <div className="brand-mark">P</div><p className="eyebrow">{t.personalFinance}</p><h1>{t.appName}</h1><p className="muted">{t.tagline}</p>
      <div className="language-row"><label>{t.language}</label><select value={lang} onChange={e=>setLang(e.target.value)}><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option></select></div>
      <div className="auth-tabs"><button className={authMode==='login'?'active':''} onClick={()=>setAuthMode('login')}>{t.login}</button><button className={authMode==='signup'?'active':''} onClick={()=>setAuthMode('signup')}>{t.signup}</button></div>
      <form onSubmit={authenticate}>
        {authMode==='signup'&&<label>{t.name}<input required value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})}/></label>}
        <label>{t.email}<input type="email" required autoComplete="email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})}/></label>
        <label>{t.password}<input type="password" minLength="8" required autoComplete={authMode==='login'?'current-password':'new-password'} value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})}/></label>
        <button className="primary wide" disabled={busy}>{busy?t.loading:authMode==='login'?t.signIn:t.create}</button>
      </form>
      <div className="or"><span>{t.or}</span></div>
      <button className="social" onClick={()=>oauth('google')} disabled={busy}><b>G</b>{t.google}</button>
      <button className="social" onClick={()=>oauth('facebook')} disabled={busy}><b>f</b>{t.facebook}</button>
      {notice&&<p className="notice" role="status">{notice}</p>}
      {authMode==='login'&&<button className="text-btn" type="button" onClick={resendConfirmation} disabled={busy}>{t.resendEmail}</button>}
      <p className="tiny">{t.authHint}</p>
    </section>
  </main>;
  return <div className="app-shell">
    <header className="topbar"><div className="brand"><span className="brand-mark small">P</span><div><strong>{t.appName}</strong><small>{t.tagline}</small></div></div><div className="top-actions"><select aria-label={t.language} value={lang} onChange={e=>setLang(e.target.value)}><option value="fr">FR</option><option value="en">EN</option><option value="ar">ع</option></select><select aria-label={t.currency} value={currency} onChange={e=>setCurrency(e.target.value)}><option value="MAD">MAD</option><option value="EUR">EUR</option><option value="USD">USD</option></select><button className="ghost" onClick={signOut}>{t.signOut}</button></div></header>
    <main className="main-content">
      <div className="welcome-row"><div><p className="eyebrow">{t.welcome}</p><h1>{session.user.user_metadata?.display_name||session.user.email?.split('@')[0]}</h1></div><button className="install-btn" onClick={install}>⇩ {t.install}</button></div>
      <nav className="tabs">{[['dashboard',t.dashboard],['transactions',t.transactions],['budget',t.budget],['savings',t.savings]].map(([id,label])=><button key={id} className={tab===id?'selected':''} onClick={()=>setTab(id)}>{label}</button>)}</nav>
      {notice&&<div className="notice banner" role="status">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
      {tab==='dashboard'&&<>
        <section className="stats-grid">
          <article className="stat-card accent"><span>{t.balance}</span><strong>{fmt(left)}</strong><small>{t.monthlySummary}</small></article>
          <article className="stat-card"><span>{t.income}</span><strong>{fmt(income)}</strong><small>{t.thisMonth}</small></article>
          <article className="stat-card"><span>{t.expenses}</span><strong>{fmt(expenses)}</strong><small>Ce mois</small></article>
          <article className="stat-card"><span>{t.spentToday}</span><strong>{fmt(spentToday)}</strong><small>{t.today}</small></article>
        </section>
        <section className="panel coach-panel"><div className="panel-heading"><div><p className="eyebrow">{t.pocketCoach}</p><h2>{t.coach}</h2></div><span className="spark">✦</span></div><p className="muted">{t.coachIntro}</p>
          {plan?<><div className="daily-amount"><strong>{fmt(daily)}</strong><span>{t.perDay}</span></div><div className="coach-alert">{spentToday>daily?'⚠':'✓'} {coachMessage}</div><div className="allocation-grid">{suggestions.map(s=><div className="allocation" key={s.key}><span>{t[s.key]}</span><strong>{fmt(s.amount)}</strong><div className="bar"><i style={{width:(s.amount/daily*100)+'%'}}/></div></div>)}</div><p className="tiny">{dayCount()} {t.remainingDays}. {t.savingsLeft}: {fmt(Math.max(0,Number(plan.savings_target||0)-goals.reduce((s,g)=>s+Number(g.current_amount||0),0)))}</p></>:<div className="empty-state">{t.noPlan}<button className="primary" onClick={()=>setTab('budget')}>{t.plan}</button></div>}
        </section>
        <section className="panel"><div className="panel-heading"><h2>{t.recent}</h2><button className="text-btn" onClick={()=>setTab('transactions')}>{t.all} →</button></div><TransactionList items={transactions.slice(0,5)} fmt={fmt} t={t} onDelete={deleteTransaction}/></section>
      </>}
      {tab==='transactions'&&<section className="panel"><h2>{t.addTransaction}</h2><form className="transaction-form" onSubmit={addTransaction}><div className="segmented"><button type="button" className={form.kind==='expense'?'active':''} onClick={()=>setForm({...form,kind:'expense'})}>{t.expense}</button><button type="button" className={form.kind==='income'?'active':''} onClick={()=>setForm({...form,kind:'income'})}>{t.addIncome}</button></div><label>{t.amount}<input type="number" min="0.01" step="0.01" required inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label>{t.description}<input value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label><label>{t.category}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{categories.map(c=><option key={c} value={c}>{categoryLabel(c,t)}</option>)}</select></label><button className="primary" disabled={busy}>{t.save}</button></form><div className="panel-heading list-heading"><h2>{t.recent}</h2></div><TransactionList items={transactions} fmt={fmt} t={t} onDelete={deleteTransaction}/></section>}
      {tab==='budget'&&<section className="panel"><p className="eyebrow">{t.monthlyPlanner}</p><h2>{t.plan}</h2><p className="muted">{t.coachIntro}</p><form className="budget-form" onSubmit={savePlan}><label>{t.monthlyIncome}<input type="number" min="0" step="0.01" required value={budgetForm.monthly_income} onChange={e=>setBudgetForm({...budgetForm,monthly_income:e.target.value})}/></label><label>{t.fixed}<input type="number" min="0" step="0.01" value={budgetForm.fixed_remaining} onChange={e=>setBudgetForm({...budgetForm,fixed_remaining:e.target.value})}/></label><label>{t.savingTarget}<input type="number" min="0" step="0.01" value={budgetForm.savings_target} onChange={e=>setBudgetForm({...budgetForm,savings_target:e.target.value})}/></label><button className="primary" disabled={busy}>{t.calculate}</button></form>{plan&&<div className="plan-result"><span>{t.daily}</span><strong>{fmt(daily)}</strong><p>{t.coachIntro}</p>{suggestions.map(s=><div className="plan-line" key={s.key}><span>{t[s.key]}</span><b>{fmt(s.amount)}</b></div>)}</div>}</section>}
      {tab==='savings'&&<section className="panel"><h2>{t.goalTitle}</h2><form className="goal-form" onSubmit={addGoal}><label>{t.description}<input value={goalForm.title} onChange={e=>setGoalForm({...goalForm,title:e.target.value})} placeholder={t.goalTitle}/></label><label>{t.target}<input type="number" min="1" step="0.01" required value={goalForm.target_amount} onChange={e=>setGoalForm({...goalForm,target_amount:e.target.value})}/></label><button className="primary" disabled={busy}>{t.addGoal}</button></form>{goals.length===0?<p className="muted">{t.empty}</p>:goals.map(g=><article className="goal-card" key={g.id}><div className="goal-title"><strong>{g.title}</strong><span>{fmt(g.current_amount)} / {fmt(g.target_amount)}</span></div><div className="bar"><i style={{width:Math.min(100,Number(g.current_amount)/Number(g.target_amount)*100)+'%'}}/></div><div className="goal-foot"><small>{t.progress}: {Math.round(Number(g.current_amount)/Number(g.target_amount)*100)}%</small><button className="text-btn" onClick={()=>updateGoal(g)}>{t.update}</button></div></article>)}</section>}
      <footer>{t.installHelp} <span>•</span> Pocket Money</footer>
    </main>
  </div>;
}

function TransactionList({items,fmt,t,onDelete}) {
  if(!items.length)return <p className="empty-state">{t.noTransactions}</p>;
  return <div className="transaction-list">{items.map(item=><div className="transaction-row" key={item.id}><span className={'tx-icon '+item.kind}>{item.kind==='income'?'↙':'↗'}</span><div className="tx-description"><strong>{item.description||item.category}</strong><small>{item.category} · {new Date(item.occurred_at).toLocaleDateString()}</small></div><strong className={item.kind==='income'?'positive':'negative'}>{item.kind==='income'?'+':'−'}{fmt(item.amount)}</strong><button className="delete-btn" aria-label={t.delete} onClick={()=>onDelete(item.id)}>×</button></div>)}</div>;
}