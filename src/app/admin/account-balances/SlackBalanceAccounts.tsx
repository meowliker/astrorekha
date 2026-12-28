'use client';

import { useEffect, useState } from 'react';
import { Bell, Plus, Trash2 } from 'lucide-react';
import type { SlackBalanceAccount } from '@/lib/slack-balance-accounts';

type Account = SlackBalanceAccount & { remaining?: number; currency?: string; detail?: string };
type View = { accounts: Account[]; paused: boolean; checkedAt: string; preview: boolean };
const endpoint = '/api/admin/account-balances/slack';
async function request(method: string, body?: object) {
  const response = await fetch(endpoint, {
    method, cache: 'no-store', headers: { 'Content-Type': 'application/json', 'x-admin-session': localStorage.getItem('admin_session_token') || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to load Slack balance alerts.');
  return data;
}

export default function SlackBalanceAccounts({ refresh }: { refresh: number }) {
  const [view, setView] = useState<View>();
  const [input, setInput] = useState('');
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    request('GET').then(data => { if (active) setView(data); })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, revision]);

  async function change(method: 'POST' | 'PATCH' | 'DELETE', accountId: string, enabled?: boolean) {
    setSaving(true);
    setError('');
    try {
      await request(method, { accountId, enabled });
      if (method === 'POST') setInput('');
      setRevision(v => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update Slack alerts.');
    } finally { setSaving(false); }
  }

  const disabled = loading || saving || !view || view.preview;
  return <section id="slack-alerts" aria-labelledby="slack-title" className="mb-7 scroll-mt-6 rounded-2xl border border-white/10 bg-[#151C2D] px-5">
    <div className="flex flex-wrap items-center justify-between gap-4 py-5">
      <div>
        <h2 id="slack-title" className="flex items-center gap-2 text-lg font-semibold"><Bell size={18} className="text-emerald-300" />Slack balance alerts</h2>
        <p className="mt-1 text-sm text-white/70">6 PM and midnight IST · Remaining Meta spending limits</p>
        <p className="mt-1 text-xs text-white/55">Additional accounts appear only in Slack summaries. Profit sheets stay separate.</p>
      </div>
      <form className="flex w-full flex-wrap gap-2 sm:w-auto" onSubmit={e => { e.preventDefault(); if (!disabled) void change('POST', input); }}>
        <input aria-label="Meta ad account ID" placeholder="Meta ad account ID" inputMode="numeric" required maxLength={28}
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0A0E1A] px-3 py-2 text-sm focus:border-emerald-300 sm:w-52"
          value={input} disabled={disabled} onChange={e => setInput(e.target.value)} />
        <button disabled={disabled || !input.trim()} className="inline-flex items-center gap-1 rounded-lg bg-emerald-300 px-3 py-2 text-sm font-semibold text-slate-950 transition-opacity disabled:opacity-50">
          <Plus size={16} />{saving && input ? 'Checking…' : 'Add account'}
        </button>
      </form>
    </div>
    {view?.paused && <p role="status" className="pb-3 text-sm text-amber-200">Monitoring is paused. Enabled accounts below still receive scheduled Slack balance updates.</p>}
    {error && <p role="alert" className="pb-3 text-sm text-red-200">{error} <button className="underline" onClick={() => setRevision(v => v + 1)}>Reload list</button></p>}
    {loading && <p role="status" className="pb-3 text-sm text-white/60">Checking additional accounts…</p>}
    {view?.accounts.map(a => <div key={a.accountId} className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 py-4">
      <div className="min-w-0 flex-1 basis-52"><h3 className="break-words text-sm font-medium">{a.accountName}</h3><p className="mt-1 text-xs text-white/55">{a.accountId}</p></div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {!a.enabled ? <span className="text-white/60">Paused</span> : a.remaining === undefined ?
          <span className="max-w-xs text-xs text-amber-200">{a.detail}</span> :
          <div className="text-right"><div className="font-semibold tabular-nums text-emerald-300">{new Intl.NumberFormat('en-IN', { style: 'currency', currency: a.currency }).format(a.remaining)}</div>
            <p className="text-xs text-white/55">{new Date(view.checkedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })} IST</p></div>}
        <button className="rounded-lg border border-white/15 px-3 py-2 hover:bg-white/10 disabled:opacity-50" disabled={disabled} onClick={() => change('PATCH', a.accountId, !a.enabled)}>{a.enabled ? 'Pause' : 'Resume'}</button>
        <button className="p-2 text-white/60 hover:text-rose-300" title="Remove from Slack summaries" aria-label={`Remove ${a.accountName}`} disabled={disabled}
          onClick={() => { if (window.confirm(`Remove ${a.accountName} from Slack summaries?`)) void change('DELETE', a.accountId); }}><Trash2 size={17} /></button>
      </div>
    </div>)}
  </section>;
}
