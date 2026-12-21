import { PolicyDocument, policyMetadata } from "../legal/policy-document";

export const metadata = policyMetadata("contact");
export default function Page() { return <PolicyDocument policy="contact" />; }
