export const GATEWAY_TEST_ID = 'in-bundle-gateway-v1';
export const GATEWAY_PAYWALL = '/onboarding/bundle-pricing';
export type GatewayAssignment = { id: string; variant: 'A' | 'B' };
export function gatewayTags(assignment: GatewayAssignment | null): Record<string, string> {
  return assignment ? { experiment_id: GATEWAY_TEST_ID, experiment_variant: assignment.variant } : {};
}
