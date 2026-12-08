/** RDS-05 side rail: which item is current, and how the current item is marked. */
export interface RailItemInput {
  href: string;
  label: string;
  /** Match only this exact path (for a section's root, such as `/admin`). */
  exact?: boolean;
}

export interface RailItem extends RailItemInput {
  active: boolean;
  /** Set on the active link only: a screen reader hears "current page", not just a colour. */
  ariaCurrent: "page" | undefined;
}

function isActive(item: RailItemInput, pathname: string): boolean {
  const path = pathname.split(/[?#]/)[0] ?? "";
  if (path === item.href) return true;
  return !item.exact && path.startsWith(`${item.href}/`);
}

/**
 * At most one item is active: the longest matching href wins, so `/admin/posts` marks "Posts"
 * and not "Overview" (`/admin`).
 */
export function buildRailItems(items: readonly RailItemInput[], pathname: string): RailItem[] {
  const matching = items.filter((item) => isActive(item, pathname));
  const best = matching.reduce<RailItemInput | undefined>(
    (acc, item) => (!acc || item.href.length > acc.href.length ? item : acc),
    undefined,
  );
  return items.map((item) => {
    const active = item === best;
    return { ...item, active, ariaCurrent: active ? "page" : undefined };
  });
}
