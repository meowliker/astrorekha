"use client";
import AcquisitionView from "@/components/admin/AcquisitionView";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {LogOut,Shield} from "lucide-react";
import {DashboardLayoutEditor} from "@/components/admin/DashboardLayoutEditor";

function AdminDashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [systemSummary, setSystemSummary] = useState<{ issues: number; checkedAt: string | null } | null>(null);

  useEffect(() => {
    // Check for admin session token
    const token = localStorage.getItem("admin_session_token");
    const expiry = localStorage.getItem("admin_session_expiry");

    if (!token || !expiry || new Date(expiry) < new Date()) {
      // No valid session, redirect to login
      localStorage.removeItem("admin_session_token");
      localStorage.removeItem("admin_session_expiry");
      router.push("/admin/login");
      return;
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    if (loading) return;
    let active = true;
    const update = async () => {
      const token = localStorage.getItem("admin_session_token");
      if (!token) return;
      try {
        const response = await fetch("/api/admin/monitoring", { headers: { "x-admin-session": token }, cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setSystemSummary({ issues: data.incidents?.length || 0, checkedAt: data.runs?.[0]?.started_at || null });
      } catch { /* The status page displays the detailed error. */ }
    };
    void update();
    const timer = window.setInterval(update, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [loading]);

  const handleLogout = async () => {
    await fetch("/api/admin/logout",{method:"POST",headers:{"x-admin-session":localStorage.getItem("admin_session_token")||""}});
    localStorage.removeItem("admin_session_token");
    localStorage.removeItem("admin_session_expiry");
    router.push("/admin/login");
  };

  if(loading)return <main className="min-h-screen bg-[#0A0E1A] p-8 text-white/50">Loading dashboard…</main>;
  return <main className="min-h-screen bg-[#0A0E1A] px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><span className="rounded-xl bg-primary/15 p-3"><Shield className="h-6 w-6 text-primary"/></span><div><h1 className="text-2xl font-bold text-white">Admin Dashboard</h1><p className="text-sm text-white/50">Manage your application</p></div></div><button onClick={handleLogout} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/70 hover:bg-white/10"><LogOut size={16}/>Logout</button></header>
    <DashboardLayoutEditor systemStatus={systemSummary?<span className={`mt-3 block text-xs ${!systemSummary.checkedAt||systemSummary.issues?'text-amber-300':'text-emerald-300'}`}>{!systemSummary.checkedAt?'No checks yet':systemSummary.issues?`${systemSummary.issues} open ${systemSummary.issues===1?'issue':'issues'}`:'No open issues'}{systemSummary.checkedAt&&<span className="ml-2 text-white/40">· {new Date(systemSummary.checkedAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'})} IST</span>}</span>:undefined}/>
    <p className="mt-10 text-center text-xs text-white/30">AstroRekha Admin Panel · Secure Access</p>
  </div></main>;
}
export default function AdminWithSource(){return <AcquisitionView standalone><AdminDashboardPage/></AcquisitionView>;}
