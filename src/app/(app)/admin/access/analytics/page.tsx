"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  channels,
  funnels,
  protocols,
  roles,
  type Member,
  type Profile,
  type Role,
} from "@/lib/team-analytics/policy";
const url = "/api/admin/access/analytics";
const empty: Profile = {
  name: "",
  email: "",
  role: "developer",
  funnels: [],
  channels: [],
  protocols: ["rest", "mcp"],
};
const names: Record<string, string> = {
  astrorekha: "India · AstroRekha",
  soulmate: "India · Soulmate",
  "us-main": "US · AstroRekha",
  "us-soulmate": "US · Soulmate",
  "us-astro-map": "US · Astro Map",
  meta: "Meta",
  google: "Google",
  other: "Other",
  rest: "REST",
  mcp: "MCP",
  developer: "Developer",
  media_buyer: "Media Buyer",
  analyst: "Analyst",
  administrator: "Administrator",
};
const button =
  "rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-40";
const field =
  "mt-2 w-full rounded-lg bg-zinc-950 border border-white/20 px-3 py-2.5 text-white";
const panel =
  "bg-white/[.035] border border-white/10 rounded-2xl p-5 space-y-4";
export default function AnalyticsAccess() {
  const [members, setMembers] = useState<Member[]>([]),
    [draft, setDraft] = useState<Profile | null>(null),
    [editing, setEditing] = useState<Member | null>(null),
    [secret, setSecret] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        setMembers(data.members);
      })
      .catch(() =>
        setError("Could not load permissions. Sign in as an administrator."),
      )
      .finally(() => setBusy(false));
  }, []);
  function edit(m?: Member) {
    setSecret("");
    setDraft(m || empty);
    setEditing(m || null);
    setError("");
    window.scrollTo(0, 0);
  }
  async function save(action: string, member?: Member | null) {
    if (busy) return;
    if (
      (action === "rotate" || action === "revoke") &&
      !window.confirm(
        (action === "rotate" ? "Replace the key for " : "Revoke access for ") +
          member?.name +
          "? The existing key will stop working immediately.",
      )
    )
      return;
    setBusy(true);
    setError("");
    setSecret("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          id: member?.id,
          revision: member?.revision,
          action,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setMembers((old) => [
        data.member,
        ...old.filter((m) => m.id !== data.member.id),
      ]);
      setSecret(data.secret || "");
      setDraft(null);
      setEditing(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to save. Reload to check access.",
      );
    } finally {
      setBusy(false);
      window.scrollTo(0, 0);
    }
  }
  function choices(
    key: "funnels" | "channels" | "protocols",
    title: string,
    all: readonly string[],
  ) {
    if (!draft) return null;
    const selected: readonly string[] = draft[key];
    return (
      <fieldset>
        <legend className="mb-2 text-sm text-zinc-300">{title}</legend>
        <div className="flex flex-wrap gap-2">
          {all.map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={selected.includes(x)}
              className={
                button +
                " aria-pressed:bg-rose-600 aria-pressed:border-rose-500"
              }
              onClick={() =>
                setDraft({
                  ...draft,
                  [key]: selected.includes(x)
                    ? selected.filter((y) => y !== x)
                    : [...selected, x],
                })
              }
            >
              {names[x]}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <main className="max-w-5xl mx-auto px-5 py-9 space-y-6 text-white">
      <Link className="text-sm text-zinc-400" href="/admin/access">
        ← Workspace access
      </Link>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold">Analytics access</h1>
          <p className="mt-2 text-zinc-400 text-sm">
            Read-only reports for individual team members. Keys cannot sign in
            to admin.
          </p>
        </div>
        {!draft && !secret && (
          <button
            className={button + " bg-rose-600"}
            disabled={busy}
            onClick={() => edit()}
          >
            + Add member
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-rose-300">
          {error}
        </p>
      )}
      {secret && (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Save this key now</h2>
          <p>
            It appears once. Share it privately with the intended member through
            a password manager.
          </p>
          <code className="block break-all bg-black p-3 rounded-lg">
            {secret}
          </code>
          <button
            className={button}
            onClick={() =>
              navigator.clipboard
                .writeText(secret)
                .catch(() => setError("Select and copy the key manually."))
            }
          >
            Copy key
          </button>{" "}
          <button className={button} onClick={() => setSecret("")}>
            Done
          </button>
        </section>
      )}
      {draft && (
        <form
          className={panel}
          onSubmit={(e) => {
            e.preventDefault();
            save(editing ? "edit" : "create", editing);
          }}
        >
          <h2 className="font-semibold text-lg">
            {editing ? "Edit permissions" : "New member"}
          </h2>
          <div className="grid gap-4 md:grid-cols-3 text-sm">
            <label>
              Name
              <input
                required
                maxLength={80}
                className={field}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Email
              <input
                required
                type="email"
                className={field}
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </label>
            <label>
              Role
              <select
                className={field}
                value={draft.role}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    role: e.target.value as Role,
                    channels: [],
                    funnels: [],
                  })
                }
              >
                {Object.keys(roles).map((x) => (
                  <option key={x} value={x}>
                    {names[x]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-sm text-rose-200">{roles[draft.role]}</p>
          {draft.role !== "administrator" && (
            <>
              {choices("funnels", "Funnels", funnels)}
              {choices("channels", "Traffic sources", channels)}
            </>
          )}
          {choices("protocols", "Interfaces", protocols)}
          <p className="text-xs text-zinc-400">
            The email identifies the key owner. No email will be sent.{" "}
            {editing
              ? "The existing key will retain access under the new permissions."
              : ""}
          </p>
          <button disabled={busy} className={button + " bg-rose-600"}>
            {editing ? "Save permissions" : "Generate key"}
          </button>{" "}
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => setDraft(null)}
          >
            Cancel
          </button>
        </form>
      )}
      <section className={panel}>
        <h2 className="font-semibold">Team members</h2>
        {!members.length && (
          <p className="text-sm text-zinc-400">
            {busy ? "Loading…" : "No keys issued."}
          </p>
        )}
        {members.map((m) => (
          <article
            key={m.id}
            className="border-t border-white/10 pt-4 space-y-2 break-words"
          >
            <div className="flex flex-wrap gap-2 items-baseline">
              <strong>{m.name}</strong>
              <span className="text-zinc-400 text-sm">{m.email}</span>
              <span className="text-sm text-rose-200">{names[m.role]}</span>
              {m.revoked_at && <strong>Revoked</strong>}
            </div>
            <p className="text-sm">
              {[m.funnels, m.channels, m.protocols]
                .map((a) => a.map((x) => names[x]).join(", "))
                .join("  /  ")}
            </p>
            <div className="flex flex-wrap gap-2 items-center">
              <p className="text-xs text-zinc-400 mr-auto">
                {m.requests} requests · Last used{" "}
                {m.last_used_at
                  ? new Date(m.last_used_at).toLocaleString()
                  : "never"}
              </p>
              {!m.revoked_at && !draft && !secret && (
                <>
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => edit(m)}
                  >
                    Edit
                  </button>
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => save("rotate", m)}
                  >
                    Rotate key
                  </button>
                  <button
                    className={button + " text-rose-300"}
                    disabled={busy}
                    onClick={() => save("revoke", m)}
                  >
                    Revoke
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </section>
      <details className={panel + " text-sm text-zinc-300"}>
        <summary className="font-semibold text-white cursor-pointer">
          Connect a reporting tool
        </summary>
        <p>
          Send the key in the Authorization header as Bearer followed by a space
          and the key. Never put it in a URL or chat. Each member can make 60
          requests per minute across both interfaces.
        </p>
        <p>
          REST · GET{" "}
          <code className="break-all">
            https://astrorekha.com/api/v1/analytics
          </code>{" "}
          lists allowed reports. Append funnel, start and end for up to 31 days.
        </p>
        <p>
          MCP · Streamable HTTP with a custom Authorization header. Call
          analytics_access first, then analytics_report. Clients requiring
          interactive OAuth need an adapter.
        </p>
        <pre className="overflow-auto p-3 bg-black rounded-lg">
          {
            '[mcp_servers.astrorekha]\nurl = "https://astrorekha.com/api/v1/mcp"\nbearer_token_env_var = "ASTROREKHA_ANALYTICS_KEY"'
          }
        </pre>
        <p>
          Use group=utm for tags or group=ad for IDs. Use report=campaigns with
          source=meta or google for ad performance. Use report=profit for saved
          consolidated days. Meta profit includes other traffic and requires
          both permissions. For Google Ads, use source=google with report=conversions,
          balances, topups or billing. Check the observation date for posted funds.
          Use funnel=us-astro-map with report=astro_map for packages and delivery
          or report=profit for its separate profit sheet.
        </p>
        <p>
          India tracking days start at midnight IST and US tracking days at
          11:30 AM IST. US consolidated profit follows New York calendar days.
          Divide minor amounts by 100. Follow nextOffset and count totals once.
        </p>
      </details>
    </main>
  );
}
