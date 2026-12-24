export function hasOutletAccess(
  user: { outlets: { id: string }[] },
  outletId: string,
) {
  return user.outlets.some((outlet) => outlet.id === outletId);
}
