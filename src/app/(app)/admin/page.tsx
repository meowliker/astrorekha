"use client";
import AcquisitionView from "@/components/admin/AcquisitionView";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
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
    <DashboardLayoutEditor onLogout={handleLogout} systemStatus={systemSummary?<span className={`mt-3 block text-xs ${!systemSummary.checkedAt||systemSummary.issues?'text-amber-300':'text-emerald-300'}`}>{!systemSummary.checkedAt?'No checks yet':systemSummary.issues?`${systemSummary.issues} open ${systemSummary.issues===1?'issue':'issues'}`:'No open issues'}{systemSummary.checkedAt&&<span className="ml-2 text-white/40">· {new Date(systemSummary.checkedAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'})} IST</span>}</span>:undefined}/>
    <p className="mt-10 text-center text-xs text-white/30">AstroRekha Admin Panel · Secure Access</p>
  </div></main>;
}
export default function AdminWithSource(){return <AcquisitionView standalone><AdminDashboardPage/></AcquisitionView>;}
