import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("billing");
export default function Page() { return <PolicyDocument policy="billing" />; }
