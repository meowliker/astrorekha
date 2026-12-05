import { withAdminAccess } from '@/lib/admin-access';
import { usAdCatalogHandler } from '@/lib/us-ad-catalog-route';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export const POST = withAdminAccess(usAdCatalogHandler('us_soulmate'));
