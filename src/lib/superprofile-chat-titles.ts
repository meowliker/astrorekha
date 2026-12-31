export const SUPERPROFILE_REKHA_CHAT = {
  pageId: "6b17dcf709e2bb000785c96e",
  itemId: "6b17dcf709e2bb000785c971",
  legacyPageTitle: "AstroRekha: Unlimited Elysia Chat - 20 Minutes",
  legacyItemTitle: "Unlimited Elysia Chat - 20 Minutes",
  pageTitle: "AstroRekha: Unlimited Rekha Chat - 20 Minutes",
  itemTitle: "Unlimited Rekha Chat - 20 Minutes",
} as const;

export function isSuperProfileRekhaChat(
  pageId: string | undefined,
  pageTitle: string | undefined,
  itemTitles: readonly (string | undefined)[],
) {
  return pageId === SUPERPROFILE_REKHA_CHAT.pageId
    && pageTitle === SUPERPROFILE_REKHA_CHAT.pageTitle
    && itemTitles.length === 1
    && itemTitles[0] === SUPERPROFILE_REKHA_CHAT.itemTitle;
}
