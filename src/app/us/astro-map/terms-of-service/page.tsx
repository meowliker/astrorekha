import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("terms");
export default function Page() { return <PolicyDocument policy="terms" />; }
