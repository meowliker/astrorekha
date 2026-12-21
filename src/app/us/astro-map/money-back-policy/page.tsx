import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("refunds");
export default function Page() { return <PolicyDocument policy="refunds" />; }
