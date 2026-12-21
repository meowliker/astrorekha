import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("cookies");
export default function Page() { return <PolicyDocument policy="cookies" />; }
