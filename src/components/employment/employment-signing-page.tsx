"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";

type SigningData = {
  status: string;
  employee_name?: string;
  employee_email?: string;
  expires_at?: string;
  contract_number?: string;
  agreement_title?: string;
  company_action?: "sign" | "approve";
  company_signer_name?: string;
  company_signed_at?: string;
  final_pdf_download_url?: string;
  final_pdf_download_expires_at?: string;
  agreement?: { contract_number?: string; title?: string; contract_date?: string; starts_on?: string; ends_on?: string | null; salary_amount?: string | number | null; currency_code?: string };
};

const consentText = "I agree to sign this employment agreement electronically using the secure link sent to my email address.";

function formatDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-ET", { dateStyle: "medium", timeZone: "Africa/Addis_Ababa" }).format(new Date(value));
}

export function EmploymentSigningPage() {
  const tokenRef = useRef("");
  const [data, setData] = useState<SigningData | null>(null);
  const [pdfUrl, setPdfUrl] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    const rawToken = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!rawToken) { void Promise.resolve().then(() => { if (active) setError("This secure signing link is missing. Open the complete link from your email or ask Betanor to resend it."); }); return () => { active = false; }; }
    tokenRef.current = rawToken;
    void (async () => {
      try {
        const response = await fetch("/api/employment-signing", { headers: { Authorization: `Bearer ${rawToken}` }, cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "This secure link could not be checked.");
        if (!active) return;
        setData(result as SigningData);
        if (result.status === "pending") {
          const pdf = await fetch("/api/employment-signing/document", { headers: { Authorization: `Bearer ${rawToken}` }, cache: "no-store" });
          if (!pdf.ok) {
            const detail = await pdf.json().catch(() => ({}));
            throw new Error(detail.error || "The agreement PDF could not be opened.");
          }
          const url = URL.createObjectURL(await pdf.blob());
          if (active) setPdfUrl(url); else URL.revokeObjectURL(url);
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "The agreement could not be loaded.");
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = tokenRef.current;
    if (!token || !consent || !name.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/employment-signing", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "accept", name: name.trim(), consent: true }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Your acceptance could not be recorded.");
      setDone(true);
      setData((current) => current ? { ...current, status: "employee_signed" } : current);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your acceptance could not be recorded.");
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (data?.status !== "employee_signed") return;
    let active = true;
    let checking = false;
    const checkForCompanyExecution = async () => {
      if (checking || !tokenRef.current) return;
      checking = true;
      try {
        const response = await fetch("/api/employment-signing", {
          headers: { Authorization: `Bearer ${tokenRef.current}` },
          cache: "no-store",
        });
        if (!response.ok) return;
        const result = await response.json().catch(() => null) as SigningData | null;
        if (active && result && ["completed", "expired", "revoked", "invalid"].includes(result.status)) {
          setDone(false);
          setData(result);
        }
      } catch {
        // Keep the accepted session open and retry automatically when connected.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void checkForCompanyExecution(), 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [data?.status]);

  const agreement = data?.agreement;
  const status = data?.status;

  return <main className="min-h-dvh bg-slate-50 px-3 py-5 text-[var(--betanor-text)] sm:px-6 sm:py-8">
    <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-[var(--betanor-border)] bg-white shadow-sm">
      <header className="flex flex-col gap-4 bg-[var(--betanor-navy)] px-5 py-5 text-white sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-4"><Image src="/betanor-logo-v1.png" alt="Betanor" width={64} height={64} className="h-14 w-14 rounded-lg bg-white object-contain p-1" priority /><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-100">Betanor General Trading P.L.C.</p><h1 className="mt-1 text-xl font-semibold sm:text-2xl">Employment agreement</h1><p className="mt-1 text-xs text-blue-100">Always Welcome, Always Ready.</p></div></div>
        <div className="rounded-lg border border-white/20 px-3 py-2 text-sm">Secure email signing link</div>
      </header>
      <div className="space-y-5 p-4 sm:p-7">
        {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div> : null}
        {!data && !error ? <p className="py-10 text-center text-sm text-[var(--betanor-muted)]">Checking your secure agreement link…</p> : null}
        {status === "expired" || status === "revoked" || status === "invalid" ? <section className="rounded-xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold text-amber-950">This private agreement link is no longer active</h2><p className="mt-2 text-sm text-amber-900">Each link is limited to one employee agreement. Contact Betanor HR for a current signing or download link.</p></section> : null}
        {status === "completed" ? <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5"><h2 className="font-semibold text-emerald-950">Your agreement is signed and ready</h2><p className="mt-2 text-sm text-emerald-900">Betanor has completed its execution step for {data?.contract_number || "your agreement"}. Download your signed copy below. This page and link provide access to this agreement only.</p>{data?.final_pdf_download_url ? <a href={data.final_pdf_download_url} className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--betanor-button-bg)] px-4 text-sm font-semibold text-[var(--betanor-button-text)]">Download signed agreement PDF</a> : <p className="mt-3 text-sm text-amber-900">The secure download link has expired. Contact Betanor HR for a new copy.</p>}</section> : null}
        {status === "employee_signed" || done ? <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5"><h2 className="font-semibold text-emerald-950">Your acceptance is recorded</h2><p className="mt-2 text-sm text-emerald-900">This link is only for {data?.contract_number || "your employment agreement"}. Betanor’s authorized signatory or approver must finish the company step. Keep this page open or reopen the same email link; it will update automatically and let you download the final signed PDF without logging in.</p><p className="mt-3 text-xs text-emerald-800">Checking for the finalized agreement automatically…</p></section> : null}
        {status === "pending" && agreement ? <>
          <section className="grid gap-3 rounded-xl border border-[var(--betanor-border)] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-xs text-[var(--betanor-muted)]">Agreement reference</p><p className="mt-1 break-words text-sm font-semibold">{agreement.contract_number || "Employment agreement"}</p></div>
            <div><p className="text-xs text-[var(--betanor-muted)]">Employee</p><p className="mt-1 text-sm font-semibold">{data?.employee_name}</p></div>
            <div><p className="text-xs text-[var(--betanor-muted)]">Start date</p><p className="mt-1 text-sm font-semibold">{formatDate(agreement.starts_on)}</p></div>
            <div><p className="text-xs text-[var(--betanor-muted)]">Signing link expires</p><p className="mt-1 text-sm font-semibold">{formatDate(data?.expires_at)}</p></div>
            <div className="sm:col-span-2 lg:col-span-4"><p className="text-xs text-[var(--betanor-muted)]">Document</p><p className="mt-1 text-sm font-semibold">{agreement.title}</p></div>
          </section>
          {pdfUrl ? <section><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold text-[var(--betanor-navy)]">Review the complete Betanor agreement</h2><a href={pdfUrl} download={`${agreement.contract_number || "employment-agreement"}.pdf`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">Download PDF</a></div><iframe title="Betanor employment agreement PDF" src={pdfUrl} className="h-[58dvh] min-h-96 w-full rounded-xl border border-[var(--betanor-border)] bg-slate-100 sm:h-[68dvh]" /></section> : <div className="rounded-lg bg-slate-50 p-4 text-sm text-[var(--betanor-muted)]">Loading the branded agreement PDF…</div>}
          <form onSubmit={accept} className="space-y-4 rounded-xl border border-[var(--betanor-border)] bg-white p-4 sm:p-5">
            <div><h2 className="font-semibold text-[var(--betanor-navy)]">Confirm your acceptance</h2><p className="mt-1 text-sm leading-6 text-[var(--betanor-muted)]">Enter your name as shown in the agreement and confirm you agree to sign it electronically. This records acceptance from the secure email link; it is not a certified digital signature.</p></div>
            <label className="block"><span className="mb-1.5 block text-xs font-semibold text-[var(--betanor-muted)]">Full name *</span><input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={160} className="min-h-11 w-full rounded-lg border border-[var(--betanor-field-border)] px-3 text-sm outline-none focus:border-[var(--betanor-blue)] focus:ring-2 focus:ring-blue-100" placeholder={data?.employee_name} /></label>
            <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm leading-6"><input className="mt-1 h-4 w-4 shrink-0 accent-[var(--betanor-navy)]" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required /><span>{consentText}</span></label>
            <div className="flex flex-col-reverse gap-3 border-t border-[var(--betanor-border)] pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-[var(--betanor-muted)]">Submitting records your name, email address, acceptance time, and the reviewed document’s integrity hash.</p><button type="submit" disabled={busy || !pdfUrl || !consent || !name.trim()} className="min-h-10 shrink-0 rounded-lg bg-[var(--betanor-button-bg)] px-4 text-sm font-semibold text-[var(--betanor-button-text)] disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Recording acceptance…" : "Agree and sign"}</button></div>
          </form>
        </> : null}
      </div>
      <footer className="border-t border-[var(--betanor-border)] bg-slate-50 px-5 py-4 text-center text-xs text-[var(--betanor-muted)]">Betanor General Trading P.L.C. · Ethiopia · Always Welcome, Always Ready.</footer>
    </div>
  </main>;
}
