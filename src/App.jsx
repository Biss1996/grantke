import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, configured } from './lib/supabase';
import { grants } from './config/grants';
import {
  ArrowRight, BriefcaseBusiness, HandCoins, GraduationCap, Store,
  Menu, X, ChevronRight, CheckCircle2, CircleHelp, FileText,
  ShieldCheck, Smartphone, UserRound, LockKeyhole, Mail, Eye, EyeOff,
  Clock3, CircleCheck, CircleX, Upload, LayoutDashboard, ClipboardList,
  LogOut, AlertCircle, RefreshCw, MapPinned
} from 'lucide-react';

// at top of App.jsx, after importing grants
const num = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const p = Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(p) ? p : 0;
};
const pick = (g, keys) => num(keys.map(k => g[k]).find(v => v !== undefined && v !== null && v !== ''));

const GRANTS = grants.map(g => ({
  ...g,
  grantLimit: pick(g, ['grantLimit', 'grant_limit', 'limit', 'Limit', 'amount', 'max_amount']),
  activationFee: pick(g, ['activationFee', 'activation_fee', 'activation']),
  pochiContribution: pick(g, ['pochiContribution', 'pochi_contribution', 'pochi', 'contribution']),
}));

const amountValue = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '').replace(/[^0-9.-]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};
const kes = n => `KSh ${amountValue(n).toLocaleString('en-KE')}`;
const normalizePhone = value => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  else if (digits.startsWith('7') || digits.startsWith('1')) digits = `254${digits}`;
  return digits;
};
const validPhone = value => /^254[17]\d{8}$/.test(normalizePhone(value));
const moneyType = type => type === 'activation_fee' ? 'Activation fee' : 'Pochi contribution';

export default function App() {
  const [page, setPage] = useState('home');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [grantId, setGrantId] = useState(grants[0].id);
  const [applicant, setApplicant] = useState({ name: '', phone: '', email: '', business: '', county: '', details: '' });
  const [auth, setAuth] = useState({ email: '', password: '', name: '', phone: '' });
  const [user, setUser] = useState(null);
  const [payment, setPayment] = useState(null);
  const [applicationRecord, setApplicationRecord] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [busy, setBusy] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [applicationStep, setApplicationStep] = useState(1);
  const pollRef = useRef(null);
  const grant = useMemo(() => grants.find(g => g.id === grantId) || grants[0], [grantId]);

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => {
      const sessionUser = data.session?.user || null;
      setUser(sessionUser);
      if (sessionUser) loadApplicantData(sessionUser.id);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const sessionUser = session?.user || null;
      setUser(sessionUser);
      if (sessionUser) loadApplicantData(sessionUser.id);
      else { setApplicationRecord(null); setTransactions([]); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  function navigate(next) {
    setPage(next); setMobileOpen(false); setAuthMessage(''); setPaymentError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadApplicantData(userId = user?.id) {
    if (!configured || !userId) return;
    setDashboardLoading(true);
    try {
      const [{ data: apps, error: appError }, { data: txs, error: txError }] = await Promise.all([
        supabase.from('nyota_applications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1),
        supabase.from('nyota_payment_transactions').select('*').eq('user_id', userId).order('created_at', { ascending: false })
      ]);
      if (appError) throw appError;
      if (txError) throw txError;
      setApplicationRecord(apps?.[0] || null);
      setTransactions(txs || []);
      if (apps?.[0]) {
        const a = apps[0];
        setApplicant(current => ({ ...current, name: a.applicant_name || current.name, phone: a.phone_number || current.phone, email: a.email || current.email, county: a.county || current.county, business: a.business_name || current.business, details: a.business_details || current.details }));
        setGrantId(a.grant_id || grants[0].id);
      }
    } catch (error) {
      console.error('Could not load applicant dashboard data:', error);
    } finally { setDashboardLoading(false); }
  }

  async function register() {
    setAuthMessage('');
    if (!configured) return setAuthMessage('Add your Supabase project key to .env to enable account registration.');
    if (!auth.name.trim() || !auth.email.trim() || auth.password.length < 8) return setAuthMessage('Enter your name, a valid email and a password of at least 8 characters.');
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: auth.email.trim(), password: auth.password,
        options: { data: { full_name: auth.name.trim(), phone: normalizePhone(auth.phone) } }
      });
      if (error) throw error;
      if (data.session) { setUser(data.user); setApplicant(a => ({ ...a, name: auth.name, email: auth.email, phone: auth.phone })); navigate('apply'); }
      else setAuthMessage('Account created. Check your email for the confirmation link, then log in.');
    } catch (e) { setAuthMessage(e.message || 'Registration failed.'); }
    finally { setAuthBusy(false); }
  }

  async function login() {
    setAuthMessage('');
    if (!configured) return setAuthMessage('Add your Supabase project key to .env to enable login.');
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: auth.email.trim(), password: auth.password });
      if (error) throw error;
      setUser(data.user); setApplicant(a => ({ ...a, name: data.user.user_metadata?.full_name || a.name, email: data.user.email || a.email }));
      await loadApplicantData(data.user.id);
      navigate('dashboard');
    } catch (e) { setAuthMessage(e.message || 'Login failed.'); }
    finally { setAuthBusy(false); }
  }

  async function logout() { if (configured) await supabase.auth.signOut(); setUser(null); setPage('home'); }

  async function startPayment(type) {
    setPaymentError(''); setPaymentMessage('');
    const phone = normalizePhone(applicant.phone);
    if (!applicant.name.trim()) return setPaymentError('Enter the applicant’s full name before requesting payment.');
    if (!validPhone(applicant.phone)) return setPaymentError('Enter a valid Kenyan mobile number, for example 0712345678 or 0112345678.');
    if (!user) return setPaymentError('Please log in before making a payment.');
    if (!applicationRecord?.id) return setPaymentError('Submit your application before making a payment.');
    if (type === 'pochi_savings' && !transactions.some(tx => tx.payment_type === 'activation_fee' && tx.status === 'completed' && tx.application_id === applicationRecord?.id && tx.grant_id === grant.id)) return setPaymentError('Complete and verify your activation payment before paying the Pochi contribution.');
    if (!configured) return setPaymentError('Payment is disabled in demo mode. Add your Supabase URL and anon/publishable key to .env.');
    if (pollRef.current) clearInterval(pollRef.current);
    setBusy(type); setPayment(null);
    try {
      const amount = type === 'activation_fee' ? amountValue(grant.activationFee) : amountValue(grant.pochiContribution);
      const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
        body: { phoneNumber: phone, amount, applicantName: applicant.name.trim(), feeType: type, paymentType: type, grantId: grant.id, applicationId: applicationRecord.id }
      });
      if (error) throw error;
      const checkoutId = data?.checkoutRequestId || data?.checkout_id;
      if (!data?.success || !checkoutId) throw new Error(data?.message || 'The payment provider did not accept the STK request.');
      const nextPayment = { checkoutId, reference: data.reference || checkoutId, type, amount, grantName: grant.name, status: 'pending', startedAt: Date.now() };
      setPayment(nextPayment);
      await loadApplicantData(user.id);
      setPaymentMessage(`STK prompt sent to ${applicant.phone}. Enter your M-Pesa PIN on your phone to complete ${moneyType(type).toLowerCase()}.`);
      navigate('payment');
      beginPolling(nextPayment);
    } catch (e) { setPaymentError(e.message || 'Unable to initiate payment.'); }
    finally { setBusy(''); }
  }

  function beginPolling(p) {
    let attempts = 0;
    const verify = async () => {
      attempts += 1;
      try {
        const { data, error } = await supabase.functions.invoke('payment-status', { body: { checkoutRequestId: p.checkoutId } });
        if (error) throw error;
        if (data?.status === 'completed' || data?.status === 'failed') {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setPayment(current => current ? { ...current, status: data.status, resultDescription: data.ResultDesc || data.message || '' } : current);
          await loadApplicantData(user?.id);
          setPaymentMessage(data.status === 'completed'
            ? `${moneyType(p.type)} payment confirmed successfully. Reference: ${p.reference}`
            : `Payment was not completed. ${data.ResultDesc || 'You can try again.'}`);
          return;
        }
        setPaymentMessage(`Waiting for M-Pesa confirmation… Check ${p.reference}.`);
      } catch (e) {
        setPaymentMessage('We are still waiting for confirmation. Keep this page open; you can retry verification.');
      }
      if (attempts >= 30) {
        if (pollRef.current) clearInterval(pollRef.current);
        pollRef.current = null;
        setPaymentMessage('Automatic checks have paused after two minutes. Your payment may still be processing; use “Check payment again” before making another payment.');
      }
    };
    verify();
    pollRef.current = setInterval(verify, 4000);
  }

  async function checkPaymentAgain() {
    if (!payment?.checkoutId || !configured) return;
    setBusy('verify'); setPaymentMessage('Verifying…');
    try {
      const { data, error } = await supabase.functions.invoke('payment-status', { body: { checkoutRequestId: payment.checkoutId } });
      if (error) throw error;
      if (data?.status === 'completed' || data?.status === 'failed') {
        setPayment(p => ({ ...p, status: data.status, resultDescription: data.ResultDesc || '' }));
        await loadApplicantData(user?.id);
        setPaymentMessage(data.status === 'completed' ? `Payment confirmed. Reference: ${payment.reference}` : `Payment failed: ${data.ResultDesc || 'Please try again.'}`);
      } else setPaymentMessage('This payment is pending. We will not mark it as paid until confirmation is received.');
    } catch (e) { setPaymentMessage(e.message || 'Could not verify the payment.'); }
    finally { setBusy(''); }
  }

  async function submitApplication() {
    if (!user) { setPaymentError('Please create an account or log in before submitting your application.'); return; }
    if (!applicant.name.trim() || !validPhone(applicant.phone) || !applicant.county) {
      setPaymentError('Please provide your full name, a valid Kenyan phone number and county.');
      return;
    }
    setPaymentError(''); setBusy('application');
    try {
      const payload = { user_id: user.id, grant_id: grant.id, applicant_name: applicant.name.trim(), phone_number: normalizePhone(applicant.phone), email: applicant.email || user.email || null, county: applicant.county, business_name: applicant.business.trim() || null, business_details: applicant.details.trim() || null };
      const result = await supabase.from('nyota_applications').insert(payload).select().single();
      if (result.error) throw result.error;
      setApplicationRecord(result.data);
      await loadApplicantData(user.id);
      navigate('fees');
    } catch (error) { setPaymentError(error.message || 'Could not save your application.'); }
    finally { setBusy(''); }
  }

  const navItems = [['home','Home'],['programmes','Grants'],['eligibility','Eligibility'],['how','How to Apply'],['faqs','FAQs'],['contact','Contact']];
  return <div className="min-h-screen bg-[#f8fbf7] text-slate-900">
    <header className="sticky top-0 z-40 border-b border-green-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <button onClick={() => navigate('home')} className="flex items-center gap-3 text-left"><img src="/nyota-logo.png" className="h-14 w-14 rounded-full object-contain" alt="NYOTA Grants Ke logo"/><span className="hidden sm:block"><b className="block text-lg font-black leading-tight text-[#0A5D03]">NYOTA GRANTS <span className="text-[#3E9B1F]">Ke</span></b><small className="text-xs text-slate-500">Opportunity starts here</small></span></button>
        <nav className="hidden items-center gap-6 lg:flex">{navItems.map(([id,label])=><button key={id} onClick={() => navigate(id)} className={`text-sm font-semibold hover:text-[#16851d] ${page===id?'text-[#16851d]':''}`}>{label}</button>)}</nav>
        <div className="hidden items-center gap-2 sm:flex">{user ? <><button onClick={() => navigate('dashboard')} className="rounded-full border border-green-700 px-4 py-2 text-sm font-bold text-green-800">Dashboard</button><button onClick={logout} className="rounded-full bg-[#0A5D03] px-4 py-2 text-sm font-bold text-white">Logout</button></> : <><button onClick={() => navigate('login')} className="rounded-full border border-green-700 px-4 py-2 text-sm font-bold text-green-800">Login</button><button onClick={() => navigate('register')} className="rounded-full bg-[#0A5D03] px-5 py-2 text-sm font-bold text-white">Apply Now</button></>}</div>
        <button className="rounded-lg p-2 lg:hidden" onClick={() => setMobileOpen(v=>!v)} aria-label="Toggle menu">{mobileOpen?<X/>:<Menu/>}</button>
      </div>
      {mobileOpen&&<div className="border-t border-green-100 bg-white px-5 py-4 lg:hidden">{navItems.map(([id,label])=><button key={id} onClick={()=>navigate(id)} className="block w-full py-2 text-left font-semibold">{label}</button>)}<div className="mt-3 flex gap-2"><button onClick={()=>navigate('login')} className="btn-outline flex-1">Login</button><button onClick={()=>navigate('register')} className="btn-primary flex-1">Apply Now</button></div></div>}
    </header>

    {page==='home'&&<><section className="hero-pattern relative overflow-hidden"><div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 md:grid-cols-2 md:py-24"><div className="relative z-10"><span className="mb-5 inline-flex items-center gap-2 rounded-full bg-green-100 px-4 py-2 text-xs font-extrabold tracking-wider text-green-900"><MapPinned size={15}/> EMPOWERING KENYAN YOUTH & HUSTLERS</span><h1 className="max-w-2xl text-4xl font-black leading-[1.08] tracking-tight text-[#0a3e12] sm:text-5xl md:text-6xl">Empowering Kenyan Youth <span className="text-[#168b24]">& Hustlers</span></h1><p className="mt-6 max-w-xl text-lg leading-8 text-slate-700">Explore business opportunities, support services, skills development and market access through NYOTA GRANTS Ke.</p><div className="mt-8 flex flex-wrap gap-3"><button onClick={()=>navigate('register')} className="btn-primary">Apply for an Opportunity <ArrowRight size={18}/></button><button onClick={()=>navigate('eligibility')} className="btn-outline">Check Eligibility</button></div><p className="mt-5 text-xs text-slate-600">An independently operated private platform. Programme terms, availability and eligibility apply.</p></div><div className="relative"><div className="absolute -inset-4 rounded-[2.5rem] bg-gradient-to-br from-green-300/50 to-yellow-200/50 blur-xl"/><div className="relative overflow-hidden rounded-[2rem] border-4 border-white bg-white shadow-2xl"><img src="/kenyan-activities-collage.png" alt="Kenyan entrepreneurs, learners, farmers and artisans" className="block aspect-[4/3] w-full object-cover"/><div className="bg-gradient-to-r from-[#0a5d03] via-[#2d9e2b] to-[#f5c518] p-7 text-white"><h2 className="text-2xl font-black">Your ideas. Your growth. Your opportunity.</h2><p className="mt-2 text-sm text-white/90">A simple place to explore programmes and manage your application journey.</p></div><div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">{[[BriefcaseBusiness,'Business'],[HandCoins,'Funding info'],[GraduationCap,'Skills'],[Store,'Markets']].map(([Icon,label])=><div key={label} className="rounded-xl bg-green-50 p-3 text-center"><Icon className="mx-auto text-green-700"/><b className="mt-2 block text-xs">{label}</b></div>)}</div></div></div></div></section>
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-5 sm:py-14"><SectionTitle eyebrow="REAL PEOPLE. REAL POSSIBILITIES." title="Kenyan talent in action" description="Explore the different paths applicants may be pursuing, from enterprise and farming to learning and practical skills."/><div className="activity-grid mt-7"><article className="activity-card"><div className="activity-photo activity-shop" role="img" aria-label="Kenyan shop owner serving a customer"/><div className="p-4"><h3 className="font-extrabold">Small businesses</h3><p className="mt-1 text-sm text-slate-600">Building and growing local enterprises.</p></div></article><article className="activity-card"><div className="activity-photo activity-learning" role="img" aria-label="Kenyan learners practicing digital skills"/><div className="p-4"><h3 className="font-extrabold">Education & digital skills</h3><p className="mt-1 text-sm text-slate-600">Learning skills for new opportunities.</p></div></article><article className="activity-card"><div className="activity-photo activity-farming" role="img" aria-label="Kenyan farmer working in a field"/><div className="p-4"><h3 className="font-extrabold">Agriculture</h3><p className="mt-1 text-sm text-slate-600">Creating livelihoods through farming.</p></div></article><article className="activity-card"><div className="activity-photo activity-tailoring" role="img" aria-label="Kenyan tailor working in a sewing workshop"/><div className="p-4"><h3 className="font-extrabold">Creative & technical trades</h3><p className="mt-1 text-sm text-slate-600">Turning practical skills into income.</p></div></article></div></section>
      <section className="mx-auto max-w-7xl px-5 py-14"><SectionTitle eyebrow="WHAT YOU CAN EXPLORE" title="Opportunities to move forward"/><div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{[[BriefcaseBusiness,'Business Opportunities','Explore business support pathways.'],[HandCoins,'Funding Information','Review available programme terms.'],[GraduationCap,'Skills & Training','Discover learning and capacity building.'],[Store,'Market Access','Find ways to connect with markets.']].map(([Icon,title,desc])=><div className="feature-card" key={title}><span className="icon-tile"><Icon size={25}/></span><h3 className="mt-4 font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{desc}</p></div>)}</div></section>
      <section className="bg-white py-16"><div className="mx-auto max-w-7xl px-5"><SectionTitle eyebrow="GET STARTED" title="A clear application journey"/><div className="mt-9 grid gap-6 md:grid-cols-3">{[['01','Choose a programme','Review the programme description, eligibility and applicable terms.'],['02','Complete your details','Provide accurate applicant and business information.'],['03','Track your progress','Keep your reference and follow application and payment updates.']].map(([n,t,d])=><div className="rounded-2xl border border-green-100 p-6" key={n}><b className="text-4xl font-black text-[#F5C518]">{n}</b><h3 className="mt-3 text-lg font-extrabold">{t}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{d}</p></div>)}</div></div></section></>}

{page === 'programmes' && (  <main className="page-wrap">    <SectionTitle      eyebrow="AVAILABLE PROGRAMMES"
      title="Explore grant opportunities"
      description="Explore available programmes and their indicative funding limits."
    />

    <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {grants.map(g => (
        <div className="program-card" key={g.id}>
          <div className="icon-tile">
            <BriefcaseBusiness />
          </div>

          <h3 className="mt-4 text-xl font-black text-[#0A5D03]">
            {g.name}
          </h3>

          <p className="mt-3 min-h-12 text-sm leading-6 text-slate-600">
            {g.description}
          </p>

          <div className="mt-5 border-t border-green-100 pt-4">
            <p className="text-sm text-slate-500">Grant Limit</p>
            <p className="mt-1 text-2xl font-black text-[#0A5D03]">
              {g.grantLimit}
            </p>
          </div>

          <button
            onClick={() => {
              setGrantId(g.id);
              navigate(user ? 'apply' : 'register');
            }}
            className="btn-primary mt-6 w-full"
          >
            Select programme <ArrowRight size={16} />
          </button>
        </div>
      ))}
    </div>
  </main>
)}
    {page==='eligibility'&&<main className="page-wrap"><SectionTitle eyebrow="BEFORE YOU APPLY" title="Eligibility and programme requirements" description="Eligibility criteria are programme-specific. Review the published terms for the opportunity you intend to select."/><div className="mt-8 grid gap-6 md:grid-cols-2"><InfoCard title="Applicant information" items={['Provide accurate personal contact details.','Use a mobile number that can receive M-Pesa prompts.','Provide the requested business or project information.']}/><InfoCard title="Before submitting" items={['Read the programme description and eligibility terms.','Review all fees, payment recipients and refund conditions.','Prepare any supporting documents requested by the programme.']}/></div><div className="notice mt-8"><ShieldCheck/><div><b>Important</b><p>Submitting an application or making a payment does not guarantee approval, funding or selection. Decisions are subject to the programme’s published terms.</p></div></div><button onClick={()=>navigate('register')} className="btn-primary mt-8">Create an account <ArrowRight size={17}/></button></main>}

    {page==='how'&&<main className="page-wrap"><SectionTitle eyebrow="HOW TO APPLY" title="Your application, step by step"/><div className="mt-9 space-y-5">{[['Create an account','Register with your name, email and contact number.'],['Choose an opportunity','Review the programme details, eligibility and fees.'],['Complete the application','Provide your personal and business information and requested documents.'],['Review any payment request','Check the amount and recipient before authorising an M-Pesa payment.'],['Track your application','Use your dashboard to follow application and payment status.']].map(([t,d],i)=><div className="flex gap-5 rounded-2xl border border-green-100 bg-white p-5" key={t}><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-700 font-black text-white">{i+1}</span><div><h3 className="font-extrabold">{t}</h3><p className="mt-1 text-sm leading-6 text-slate-600">{d}</p></div></div>)}</div></main>}

    {page==='register'&&<AuthPanel title="Create Your Account" subtitle="Register to apply for opportunities and track your progress." logo="/nyota-logo.png"><label className="form-label">Full Name</label><div className="input-wrap"><UserRound/><input value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})} placeholder="Enter your full name"/></div><label className="form-label">Phone Number</label><div className="input-wrap"><Smartphone/><input value={auth.phone} onChange={e=>setAuth({...auth,phone:e.target.value})} placeholder="07XXXXXXXX or 01XXXXXXXX"/></div><label className="form-label">Email Address</label><div className="input-wrap"><Mail/><input type="email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} placeholder="you@example.com"/></div><label className="form-label">Create Password</label><div className="input-wrap"><LockKeyhole/><input type={showPassword?'text':'password'} value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} placeholder="At least 8 characters"/><button type="button" onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff/>:<Eye/>}</button></div><AuthFeedback message={authMessage}/><button disabled={authBusy} onClick={register} className="btn-primary mt-6 w-full">{authBusy?'Creating account…':'Register'}</button><p className="mt-5 text-center text-sm">Already have an account? <button className="font-bold text-blue-700 underline" onClick={()=>navigate('login')}>Login</button></p></AuthPanel>}

    {page==='login'&&<AuthPanel title="Welcome Back" subtitle="Login to your NYOTA Grants Ke account." logo="/nyota-logo.png"><label className="form-label">Email Address</label><div className="input-wrap"><Mail/><input type="email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} placeholder="Email address"/></div><label className="form-label">Password</label><div className="input-wrap"><LockKeyhole/><input type={showPassword?'text':'password'} value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} placeholder="Password"/><button type="button" onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff/>:<Eye/>}</button></div><AuthFeedback message={authMessage}/><button disabled={authBusy} onClick={login} className="btn-primary mt-6 w-full">{authBusy?'Logging in…':'Login'}</button><p className="mt-5 text-center text-sm">Don’t have an account? <button className="font-bold text-blue-700 underline" onClick={()=>navigate('register')}>Register</button></p></AuthPanel>}

    {page==='apply'&&<main className="page-wrap"><SectionTitle eyebrow="APPLICATION" title="Grant Application" description="Complete the details below. Fields marked with * are required."/><div className="mx-auto mt-8 max-w-4xl rounded-3xl border border-green-100 bg-white p-5 shadow-lg sm:p-8"><div className="mb-8 flex items-center justify-between">{['Personal Details','Business Details','Grant Information'].map((s,i)=><div className={`step-label ${applicationStep===i+1?'active':''}`} key={s}><span>{i+1}</span><small className="hidden sm:block">{s}</small></div>)}</div>{applicationStep===1&&<><h3 className="form-section-title">Personal Details</h3><label className="form-label">Full Name *</label><input className="form-control" value={applicant.name} onChange={e=>setApplicant({...applicant,name:e.target.value})} placeholder="Enter your full name"/><label className="form-label">Phone Number *</label><input className="form-control" value={applicant.phone} onChange={e=>setApplicant({...applicant,phone:e.target.value})} placeholder="07XXXXXXXX or 01XXXXXXXX"/><label className="form-label">Email Address</label><input className="form-control" type="email" value={applicant.email} onChange={e=>setApplicant({...applicant,email:e.target.value})} placeholder="Enter your email"/><label className="form-label">County *</label><select className="form-control" value={applicant.county} onChange={e=>setApplicant({...applicant,county:e.target.value})}><option value="">Select county</option>{KENYAN_COUNTIES.map(c=><option key={c}>{c}</option>)}</select></>}{applicationStep===2&&<><h3 className="form-section-title">Business Details</h3><label className="form-label">Business / Project Name</label><input className="form-control" value={applicant.business} onChange={e=>setApplicant({...applicant,business:e.target.value})} placeholder="Business or project name"/><label className="form-label">Tell us about your business</label><textarea className="form-control min-h-32" value={applicant.details} onChange={e=>setApplicant({...applicant,details:e.target.value})} placeholder="Describe your business or idea"/></>}{applicationStep===3&&<><h3 className="form-section-title">Grant Information</h3><label className="form-label">Type of Grant *</label><select className="form-control" value={grantId} onChange={e=>setGrantId(e.target.value)}>{grants.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select><div className="mt-5 rounded-2xl bg-green-50 p-5"><b className="text-green-900">{grant.name}</b><p className="mt-2 text-sm text-slate-600">{grant.description}</p><p className="mt-3 text-sm font-bold">Grant limit: {grant.grantLimit}</p></div><div className="notice mt-5"><AlertCircle/><p>Nyota Phase 3 disbursment is ongoing. complete the application and be part the Nyota beneficiaries.</p></div></>}
      <div className="mt-8 flex justify-between"><button disabled={applicationStep===1} onClick={()=>setApplicationStep(s=>s-1)} className="btn-outline">← Previous</button>{applicationStep<3?<button onClick={()=>{if(applicationStep===1&&(!applicant.name.trim()||!validPhone(applicant.phone)||!applicant.county)){setPaymentError('Enter your name, valid Kenyan phone number and county.');return}setPaymentError('');setApplicationStep(s=>s+1)}} className="btn-primary">Next <ArrowRight size={16}/></button>:<button onClick={submitApplication} className="btn-primary">Next <ArrowRight size={16}/></button>}</div><AuthFeedback message={paymentError}/></div></main>}

    {page==='fees'&&<main className="page-wrap"><SectionTitle eyebrow="PAYMENT DETAILS" title="Review your programme plan" description="Activate your account in order to proceed to disbursement Each payment request is made separately."/><div className="mx-auto mt-8 grid max-w-5xl gap-7 lg:grid-cols-[1fr_1.1fr]"><div className="space-y-5"><div className="rounded-3xl bg-gradient-to-br from-[#0A5D03] to-[#3E9B1F] p-7 text-white"><h3 className="text-2xl font-black">{grant.name}</h3><p className="mt-2 text-sm text-white/85">{grant.description}</p><div className="mt-6 border-t border-white/20 pt-5"><p className="text-xs uppercase tracking-widest text-white/75">Applicant</p><b className="mt-1 block text-lg">{applicant.name || 'Not provided'}</b><p className="text-sm">{applicant.phone}</p></div></div><div className="notice"><ShieldCheck/><div><b>Important payment disclosure</b><p>Activation Fee is required! Your Pochi La Biashara contribution will transferred into your personal Pochi la Biashara wallet on grant disbursment. Review the platform’s terms, recipient and refund policy before paying.</p></div></div></div><div className="rounded-3xl border border-green-100 bg-white p-6 shadow-xl"><h3 className="text-xl font-black text-[#0A5D03]">Payment summary</h3><label className="form-label">Programme</label><select className="form-control" value={grantId} onChange={e=>setGrantId(e.target.value)}>{grants.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select><label className="form-label">M-Pesa phone number</label><div className="input-wrap"><Smartphone/><input value={applicant.phone} onChange={e=>setApplicant({...applicant,phone:e.target.value})} placeholder="07XXXXXXXX or 01XXXXXXXX"/></div><div className="my-5 space-y-4 rounded-2xl bg-slate-50 p-5"><FeeLine label="Activation fee" amount={kes(grant.activationFee)}/><FeeLine label="Qualified Amount" amount={kes(amountValue(grant.grantLimit) )} bold/></div><p className="mb-4 text-xs leading-5 text-slate-500">The amounts shown are sample configuration values. Confirm the approved fee schedule before accepting live payments.</p><div className="grid gap-3 sm:grid-cols-2"><button disabled={!!busy || transactions.some(tx=>tx.payment_type==='activation_fee'&&tx.status==='completed'&&tx.application_id===applicationRecord?.id&&tx.grant_id===grant.id)} onClick={()=>startPayment('activation_fee')} className="btn-primary">{busy==='activation_fee'?'Sending…':transactions.some(tx=>tx.payment_type==='activation_fee'&&tx.status==='completed'&&tx.application_id===applicationRecord?.id&&tx.grant_id===grant.id)?'Activation paid':`Pay activation · ${kes(grant.activationFee)}`}</button><button disabled={!!busy || !transactions.some(tx=>tx.payment_type==='activation_fee'&&tx.status==='completed'&&tx.application_id===applicationRecord?.id&&tx.grant_id===grant.id) || transactions.some(tx=>tx.payment_type==='pochi_savings'&&tx.status==='completed'&&tx.application_id===applicationRecord?.id&&tx.grant_id===grant.id)} onClick={()=>startPayment('pochi_savings')} className="btn-secondary">{busy==='pochi_savings'?'Sending…':transactions.some(tx=>tx.payment_type==='pochi_savings'&&tx.status==='completed'&&tx.application_id===applicationRecord?.id&&tx.grant_id===grant.id)?'Contribution paid':`Pochi La Biashara`}</button></div><p className="mt-3 text-xs text-slate-500">The contribution payment becomes available only after activation is confirmed.</p><AuthFeedback message={paymentError}/></div></div></main>}

    {page==='payment'&&<main className="page-wrap"><div className="mx-auto max-w-2xl rounded-3xl border border-green-100 bg-white p-7 text-center shadow-xl sm:p-10"><img src="/nyota-logo.png" className="mx-auto h-24 w-24 object-contain"/><div className="mx-auto mt-4 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-700">{payment?.status==='completed'?<CheckCircle2 size={34}/>:payment?.status==='failed'?<CircleX size={34}/>:<Clock3 size={34}/>}</div><h1 className="mt-5 text-3xl font-black text-[#0A5D03]">{payment?.status==='completed'?'Payment Confirmed':payment?.status==='failed'?'Payment Not Completed':'Complete Your M-Pesa Payment'}</h1><p className="mt-3 leading-7 text-slate-600">{paymentMessage || 'Check your phone for the M-Pesa prompt and enter your PIN to authorise the payment.'}</p>{payment&&<div className="my-7 rounded-2xl bg-slate-50 p-5 text-left"><FeeLine label="Payment type" amount={moneyType(payment.type)} text/><FeeLine label="Amount" amount={kes(payment.amount)} bold/><FeeLine label="Programme" amount={payment.grantName} text/><FeeLine label="Reference" amount={payment.reference} text/></div>}{payment?.status==='pending'&&<div className="mb-6 flex items-center justify-center gap-2 text-sm font-semibold text-amber-700"><RefreshCw size={16} className="animate-spin"/> Automatically checking payment status</div>}{payment?.status==='completed'&&<div className="mb-6 rounded-xl bg-green-50 p-4 text-sm font-bold text-green-800"><CircleCheck className="mr-2 inline"/> Payment Confirmed.</div>}<div className="flex flex-wrap justify-center gap-3"><button disabled={busy==='verify'} onClick={checkPaymentAgain} className="btn-outline">{busy==='verify'?'Checking…':'Check payment again'}</button><button onClick={()=>navigate('dashboard')} className="btn-primary">Continue to dashboard</button></div><p className="mt-6 text-xs leading-5 text-slate-500">A payment is marked successful only after the server verifies the transaction. Do not pay again while the status is pending.</p></div></main>}

    {page==='dashboard'&&<main className="page-wrap"><SectionTitle eyebrow="APPLICANT AREA" title={`Welcome${user?.user_metadata?.full_name?`, ${user.user_metadata.full_name}`:''}`} description="Your application progress and verified payment history."/><div className="mt-7 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600">{dashboardLoading?'Refreshing your records…':applicationRecord?`Application reference: ${applicationRecord.id}`:'No submitted application found.'}</p><button onClick={()=>loadApplicantData(user?.id)} disabled={dashboardLoading} className="btn-outline"><RefreshCw size={15} className="mr-2 inline"/>Refresh records</button></div>{applicationRecord?<><ProgressTracker application={applicationRecord} transactions={transactions}/><div className="mt-6 grid gap-5 lg:grid-cols-2"><div className="feature-card"><LayoutDashboard className="text-green-700"/><h3 className="mt-3 font-extrabold">Application overview</h3><p className="mt-2 text-sm text-slate-600">{grant.name} · {applicationRecord.county}</p><p className="mt-2 text-xs text-slate-500">Submitted {new Date(applicationRecord.created_at).toLocaleString('en-KE')}</p><button onClick={()=>navigate('apply')} className="btn-outline mt-5">View application</button></div><div className="feature-card"><ClipboardList className="text-green-700"/><h3 className="mt-3 font-extrabold">Payment history</h3>{transactions.length?transactions.map(tx=><div key={tx.id} className="mt-3 flex items-start justify-between gap-3 border-b border-slate-100 pb-3 text-sm"><div><b>{moneyType(tx.payment_type)}</b><p className="text-xs text-slate-500">{tx.client_reference}</p><p className="text-xs text-slate-500">{new Date(tx.created_at).toLocaleString('en-KE')}</p></div><span className={tx.status==='completed'?'font-bold text-green-700':'font-semibold text-amber-700'}>{tx.status}</span></div>):<p className="mt-3 text-sm text-slate-600">No payment records yet.</p>}<button onClick={()=>navigate('fees')} className="btn-primary mt-5">View payment options</button></div></div></>:<div className="feature-card mt-7"><h3 className="font-extrabold">Start your application</h3><p className="mt-2 text-sm text-slate-600">Your application will be saved to your account so you can return to it later.</p><button onClick={()=>navigate('apply')} className="btn-primary mt-5">New application</button></div>}<div className="notice mt-7"><AlertCircle/><p>Payment confirmation is based on the server-verified status. Application approval and disbursement are separate decisions and are not guaranteed by making a payment.</p></div></main>}

    {page==='faqs'&&<main className="page-wrap"><SectionTitle eyebrow="HELP CENTRE" title="Frequently asked questions"/><div className="mt-8 space-y-3">{FAQS.map(([q,a])=><details key={q} className="rounded-2xl border border-green-100 bg-white p-5"><summary className="flex cursor-pointer list-none items-center justify-between font-bold">{q}<CircleHelp className="ml-3 shrink-0 text-green-700"/></summary><p className="mt-4 text-sm leading-7 text-slate-600">{a}</p></details>)}</div></main>}
    {page==='contact'&&<main className="page-wrap"><SectionTitle eyebrow="CONTACT" title="Get in touch" description="For help with your account, application or a payment reference, contact the platform support team."/><div className="mt-8 rounded-3xl border border-green-100 bg-white p-7"><p className="text-sm leading-7 text-slate-600">Add your verified support email address and phone number here before publishing. Do not publish placeholder contact details.</p></div></main>}

    <footer className="mt-16 bg-[#082f0d] py-10 text-green-50"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 px-5"><div className="flex items-center gap-3"><img src="/nyota-logo.png" className="h-12 w-12 rounded-full bg-white object-contain"/><div><b className="block">NYOTA GRANTS Ke</b><small className="text-xs text-green-100/70">Independent private platform</small></div></div><p className="max-w-xl text-xs leading-5 text-green-100/75">NYOTA GRANTS Ke is independently operated. It does not represent or guarantee approval by any government agency or funding institution. All programme terms and fees must be reviewed before payment.</p><small className="text-xs text-green-100/70">© {new Date().getFullYear()} NYOTA GRANTS Ke</small></div></footer>
  </div>;
}

const KENYAN_COUNTIES=['Baringo','Bomet','Bungoma','Busia','Elgeyo-Marakwet','Embu','Garissa','Homa Bay','Isiolo','Kajiado','Kakamega','Kericho','Kiambu','Kilifi','Kirinyaga','Kisii','Kisumu','Kitui','Kwale','Laikipia','Lamu','Machakos','Makueni','Mandera','Marsabit','Meru','Migori','Mombasa','Murang’a','Nairobi','Nakuru','Nandi','Narok','Nyamira','Nyandarua','Nyeri','Samburu','Siaya','Taita-Taveta','Tana River','Tharaka-Nithi','Trans Nzoia','Turkana','Uasin Gishu','Vihiga','Wajir','West Pokot'];
const FAQS=[['Is NYOTA GRANTS Ke a government portal?','No. NYOTA GRANTS Ke is an independently operated private platform. It is not presented as an official government portal.'],['Does paying a fee guarantee approval?','No. A payment does not guarantee application approval, selection or receipt of funding.'],['How will I know if my M-Pesa payment succeeded?','The platform checks the transaction status and marks it completed only after a successful provider response. An STK prompt being sent is not proof of payment.'],['Does the Pochi contribution go to my personal wallet?','No. Under the current same-merchant setup, the payment is collected into the platform merchant account. It is not transferred into an applicant’s personal Pochi la Biashara wallet.'],['What if my payment remains pending?','Keep your reference and use Check payment again. Do not repeat the payment while the original transaction is still pending.']];
function SectionTitle({eyebrow,title,description}){return <div><p className="text-xs font-black tracking-[.2em] text-[#3E9B1F]">{eyebrow}</p><h1 className="mt-3 text-3xl font-black tracking-tight text-[#0A5D03] sm:text-4xl">{title}</h1>{description&&<p className="mt-3 max-w-2xl leading-7 text-slate-600">{description}</p>}</div>}
function FeeLine({label,amount,bold,text}){return <div className={`flex items-start justify-between gap-4 ${bold?'font-black text-[#0A5D03]':'text-sm text-slate-600'}`}><span>{label}</span><span className="max-w-[65%] break-words text-right">{amount}</span></div>}
function InfoCard({title,items}){return <div className="rounded-2xl border border-green-100 bg-white p-6"><h3 className="text-lg font-extrabold text-green-900">{title}</h3><ul className="mt-4 space-y-3">{items.map(x=><li key={x} className="flex gap-2 text-sm leading-6 text-slate-600"><CheckCircle2 className="mt-1 shrink-0 text-green-700" size={17}/>{x}</li>)}</ul></div>}
function AuthPanel({title,subtitle,logo,children}){return <main className="auth-bg flex min-h-[78vh] items-center justify-center px-4 py-12"><div className="w-full max-w-md rounded-3xl border border-green-100 bg-white/95 p-7 shadow-2xl sm:p-9"><img src={logo} className="mx-auto h-24 w-24 object-contain"/><h1 className="mt-4 text-center text-2xl font-black">{title}</h1><p className="mt-2 text-center text-sm text-slate-600">{subtitle}</p><div className="mt-7">{children}</div></div></main>}
function AuthFeedback({message}){return message?<p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-900">{message}</p>:null}

function ProgressTracker({application, transactions}) {
  const activationPaid = transactions.some(tx => tx.payment_type === 'activation_fee' && tx.status === 'completed' && tx.application_id === application.id && tx.grant_id === application.grant_id);
  const pochiPaid = transactions.some(tx => tx.payment_type === 'pochi_savings' && tx.status === 'completed' && tx.application_id === application.id && tx.grant_id === application.grant_id);
  const approved = ['disbursement_scheduled','disbursed'].includes(application.application_status);
  const disbursed = application.application_status === 'disbursed' && Boolean(application.disbursed_at);
  const steps = [
    { label: 'Application started', done: true },
    { label: 'Account activation', done: activationPaid },
    { label: 'Pochi savings', done: pochiPaid },
    { label: 'Money on the way', done: approved },
    { label: 'Disbursed', done: disbursed }
  ];
  const scheduled = application.scheduled_disbursement_at ? new Date(application.scheduled_disbursement_at) : null;
  const remaining = scheduled ? Math.max(0, Math.ceil((scheduled.getTime() - Date.now()) / 86400000)) : null;
  return <section className="mt-7 rounded-3xl border border-green-100 bg-white p-5 shadow-sm sm:p-7"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black tracking-widest text-green-700">APPLICATION PROGRESS</p><h2 className="mt-1 text-xl font-black text-[#0A5D03]">Your journey</h2></div><span className="rounded-full bg-green-50 px-3 py-1 text-xs font-bold text-green-800">{application.application_status.replaceAll('_',' ')}</span></div><div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-5">{steps.map((step,index)=><div key={step.label} className="relative"><div className={`flex items-center gap-3 rounded-xl border p-3 sm:min-h-28 sm:flex-col sm:items-start ${step.done?'border-green-200 bg-green-50':'border-slate-200 bg-slate-50'}`}><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black ${step.done?'bg-green-700 text-white':'bg-slate-200 text-slate-600'}`}>{step.done?<CheckCircle2 size={18}/>:index+1}</span><span className="text-sm font-bold">{step.label}</span></div></div>)}</div>{scheduled&&approved&&<div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><b>{remaining===0?'Scheduled date reached':`${remaining} day${remaining===1?'':'s'} until scheduled disbursement`}</b><p className="mt-1">Scheduled for {scheduled.toLocaleString('en-KE')}. This is a schedule, not confirmation that funds have been sent.</p></div>}{disbursed&&<p className="mt-4 text-sm font-bold text-green-700">Disbursement recorded {new Date(application.disbursed_at).toLocaleString('en-KE')}. Reference: {application.payout_reference || 'Not supplied'}.</p>}</section>;
}
