import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("delivery");
export default function Page() { return <PolicyDocument policy="delivery" />; }
