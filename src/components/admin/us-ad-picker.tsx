"use client";
import { useEffect, useState } from 'react';
import type { SoulmateAdAccount } from '@/lib/us-main-campaigns';
import type { UsAd, UsFunnel } from '@/lib/us-ad-destinations';

type Ad = UsAd & { assignedToOther: boolean };
type Selection = Pick<SoulmateAdAccount, 'campaignIds' | 'adIds' | 'excludedAdIds'>;
export function UsAdPicker({ account, funnel, onChange }: {
  account: SoulmateAdAccount; funnel: UsFunnel; onChange: (selection: Selection) => void;
}) {
  const [ads, setAds] = useState<Ad[]>([]), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [search, setSearch] = useState(''), [status, setStatus] = useState('all');
  const [reload, setReload] = useState(0), [checkedAt, setCheckedAt] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setAds([]); setError(''); setCheckedAt(null); setLoading(false);
    const id = account.accountId.trim().replace(/^act_/i, '');
    if (!/^\d{3,30}$/.test(id)) return () => abort.abort();
    setLoading(true);
    fetch(`/api/admin/${funnel.replace('_', '-')}/ad-accounts/ads`, {
      method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('admin_session_token') || ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: id, accessToken: account.accessToken, refresh: reload > 0 }), signal: abort.signal,
    }).then(async res => {
      const data = await res.json(); if (!res.ok) throw new Error(data.error);
      if (!abort.signal.aborted) { setAds(data.ads); setCheckedAt(data.checkedAt); }
    }).catch(e => { if (!abort.signal.aborted) setError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [account.accountId, account.accessToken, funnel, reload]);
  const selected = account.adIds ?? ads.filter(ad => account.campaignIds?.includes(ad.campaignId)).map(ad => ad.id);
  function choose(ad: Ad, checked: boolean) {
    const adIds = checked ? [...new Set([...selected, ad.id])] : selected.filter(id => id !== ad.id);
    const campaignIds = [...new Set(ads.filter(a => adIds.includes(a.id)).map(a => a.campaignId))];
    // Retain parents of unavailable saved ads until they are explicitly removed.
    if (!campaignIds.length || adIds.some(id => !ads.some(a => a.id === id))) campaignIds.push(...(account.campaignIds || []));
    const excluded = new Set(account.excludedAdIds || []);
    if (checked) excluded.delete(ad.id); else excluded.add(ad.id);
    onChange({ adIds, campaignIds: [...new Set(campaignIds)], excludedAdIds: [...excluded] });
  }
  const visible = ads.filter(ad =>
    `${ad.name} ${ad.id} ${ad.campaignName} ${ad.campaignId} ${ad.adsetName} ${ad.adsetId}`.toLowerCase().includes(search.toLowerCase()) &&
    (status === 'all' || (status === 'active' ? ad.status === 'ACTIVE' : status === 'paused' ? ad.status.includes('PAUSED') : !ad.destination && !selected.includes(ad.id) && !ad.assignedToOther)));
  const campaigns = [...new Set(visible.map(ad => ad.campaignId))];
  return <div className="mt-4 rounded-lg border border-primary/20 bg-primary/5 p-3">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-medium">Ads for this US funnel · {selected.length} selected</h3><button type="button" disabled={loading} onClick={() => setReload(n => n + 1)} className="text-xs text-primary disabled:opacity-40">Reload ads</button></div>
    <p className="mt-2 text-xs text-white/60">New ads with a clear destination are added every 30 minutes for active accounts. Unclear ads need manual selection. Unchecked ads stay excluded. Ads already assigned to the other US funnel cannot be selected here.</p>
    {account.adIds === undefined && <p className="mt-2 text-xs text-amber-200">This account uses a legacy whole-campaign selection. Changing an ad switches it to individual-ad reporting.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
    <div className="my-3 flex flex-wrap gap-2"><input aria-label="Search ads" placeholder="Search campaign, ad set, ad name or ID" value={search} onChange={e => setSearch(e.target.value)} className="h-9 min-w-48 flex-1 rounded-lg border border-white/10 bg-white/5 px-3 text-sm" /><select aria-label="Filter ads" value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-white/10 bg-[#151d2e] px-2 text-sm"><option value="all">All statuses</option><option value="active">Active</option><option value="paused">Paused (including parent)</option><option value="unclear">Needs manual selection</option></select></div>
    {loading ? <p className="py-4 text-sm text-white/50">Loading ads…</p> : <div className="max-h-[28rem] overflow-y-auto">
      {campaigns.map(id => <details key={id} open className="mb-2 rounded-lg border border-white/10 p-2"><summary className="cursor-pointer text-sm font-medium">{visible.find(a => a.campaignId === id)?.campaignName}<span className="ml-2 text-xs text-white/40">{id}</span></summary>
        {[...new Set(visible.filter(a => a.campaignId === id).map(a => a.adsetId))].map(adset => <div key={adset} className="ml-3 mt-3"><p className="text-xs text-white/65">{visible.find(a => a.adsetId === adset)?.adsetName} · {adset}</p>
          {visible.filter(a => a.campaignId === id && a.adsetId === adset).map(ad => <label key={ad.id} className="mt-1 flex items-start gap-3 rounded p-2 hover:bg-white/5">
            <input type="checkbox" aria-label={`Select ${ad.name} (${ad.id})`} checked={selected.includes(ad.id)} disabled={ad.assignedToOther} onChange={e => choose(ad, e.target.checked)} className="mt-1 accent-primary disabled:opacity-40" />
            <span className="min-w-0 text-sm"><span className="break-words">{ad.name}</span><span className="block text-xs text-white/40">{ad.id} · {ad.status} · {ad.assignedToOther ? 'Assigned to other US funnel' : ad.destination === 'us_main' ? 'Normal US destination' : ad.destination === 'us_soulmate' ? 'US Soulmate destination' : ad.reason}</span>{ad.urls.map(url => <span key={url} className="block break-all text-xs text-white/40">{url}</span>)}</span>
          </label>)}
        </div>)}
      </details>)}
      {!visible.length && <p className="py-3 text-sm text-white/50">No matching ads.</p>}
    </div>}
    {!loading && !error && account.adIds?.filter(id => !ads.some(a => a.id === id)).map(id => <div key={id} className="mt-2 flex justify-between gap-3 text-xs text-amber-200"><span>{id} · saved ad unavailable in Meta; retained</span><button type="button" onClick={() => onChange({ adIds: account.adIds!.filter(x => x !== id), campaignIds: account.campaignIds, excludedAdIds: [...new Set([...(account.excludedAdIds || []), id])] })}>Remove</button></div>)}
    <p className="mt-3 text-xs text-white/40">Saving updates Tracking and Profit Sheet. Historical spend is recalculated in the background.{checkedAt && ` Inventory checked ${new Date(checkedAt).toLocaleString()}.`}</p>
  </div>;
}
