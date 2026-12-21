import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("privacy");
export default function Page() { return <PolicyDocument policy="privacy" />; }
