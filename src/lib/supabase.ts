import { createClient } from "@supabase/supabase-js";
import { customerRecordTables } from "./customer-record-tables";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Keep Supabase's result and query types for existing screens. Private account
// tables are accessed with the application's signed session on the same origin.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch(input, init) {
      if (typeof window === "undefined") return fetch(input, init);
      const original = new URL(input instanceof Request ? input.url : input);
      const table = /^\/rest\/v1\/([a-z_]+)$/.exec(original.pathname)?.[1];
      if (!table || !customerRecordTables.has(table)) return fetch(input, init);
      const headers = new Headers(init?.headers);
      headers.delete("apikey");
      headers.delete("Authorization");
      return fetch(`/api/account/records/${table}${original.search}`, {
        ...init, headers, credentials: "same-origin", cache: "no-store",
      });
    },
  },
});
